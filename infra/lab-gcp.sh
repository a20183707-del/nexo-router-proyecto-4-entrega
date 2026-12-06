#!/usr/bin/env bash
# Isolated, one-shot, private educational trial from the source ZIP or checkout.
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")/.."

action=${1:-plan}
if [[ $# -gt 1 ]]; then echo 'Indique una sola acción.' >&2; exit 2; fi
case "$action" in
  plan|--plan|-h|--help)
    cat <<'PLAN'
Nexo Router · Plan de laboratorio GCP (sin acceso a red)
1. configure: habilitar cuatro API del proyecto elegido; crear repositorio e identidad exclusivos.
2. build: probar y construir en Docker local, publicar una imagen por digest.
3. deploy: comprobar tres IDs con countTokens y desplegar Cloud Run privado con mínimo 0, máximo 1.
4. accept: mantener mínimo 1 durante una sola prueba (6 generaciones × USD 0,05 = USD 0,30 de inferencia estimada), devolver mínimo a 0.
5. cleanup: liberar exclusivamente servicio, imagen, repositorio y cuenta del laboratorio con identidad comprobada.
El presupuesto autorizado es USD 5 para el ensayo completo. El límite del router cubre solo inferencia; Cloud Run, registro, registros de ejecución y red se concilian aparte. Sin cron ni tareas recurrentes.
PLAN
    exit 0 ;;
  configure|build|deploy|accept|measure-scaling|cool|cool-if-present|evidence|collect-logs|verify-clean|cleanup) ;;
  *) echo 'Acción desconocida. Use plan, configure, build, deploy, accept, cool, evidence o cleanup.' >&2; exit 2 ;;
esac
: "${GCP_PROJECT_ID:?Seleccione explícitamente el proyecto GCP}"
: "${GCP_REGION:?Seleccione la región de Cloud Run}"
: "${NEXO_LAB_BUDGET_USD:?Defina NEXO_LAB_BUDGET_USD=5 para este ensayo}"
[[ $GCP_PROJECT_ID =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ && $GCP_REGION =~ ^[a-z]+-[a-z]+[0-9]+$ ]] || { echo 'Proyecto o región inválidos.' >&2; exit 2; }
[[ $NEXO_LAB_BUDGET_USD =~ ^5(\.0{1,2})?$ ]] || { echo 'El alcance de este laboratorio requiere un presupuesto total de USD 5.' >&2; exit 2; }
for exe in gcloud jq flock node; do command -v "$exe" >/dev/null || { echo "Se requiere $exe." >&2; exit 2; }; done
state="${XDG_STATE_HOME:-$HOME/.local/state}/nexo-router-lab/$GCP_PROJECT_ID/$GCP_REGION"
if [[ $action != configure && ! -f $state/owner ]]; then echo 'Falta el control local de propiedad. No se modificó GCP.' >&2; exit 2; fi
mkdir -p "$state"
exec 9>"$state/lock"
flock -n 9 || { echo 'Ya hay otra operación del laboratorio en curso.' >&2; exit 2; }
if [[ ! -f $state/owner ]]; then node -e "console.log(require('node:crypto').randomBytes(12).toString('hex'))" > "$state/owner"; fi
owner=$(<"$state/owner")
[[ $owner =~ ^[a-f0-9]{24}$ ]] || { echo 'El registro local de propiedad es inválido.' >&2; exit 2; }
name="nexo-lab-${owner:0:12}"
sa="$name@$GCP_PROJECT_ID.iam.gserviceaccount.com"
display="Nexo Router lab $owner"
registry="$GCP_REGION-docker.pkg.dev/$GCP_PROJECT_ID/$name"
vertex="${VERTEX_LOCATION:-global}"
cloud=(gcloud --quiet --project="$GCP_PROJECT_ID")
fail() { echo "$*" >&2; exit 1; }
# List failures propagate: a denied read must never look like an available name.
inspect() {
  local resource=$1 rows
  case "$resource" in
    repo) rows=$("${cloud[@]}" artifacts repositories list --location="$GCP_REGION" --format=json) || return 1
      jq -r --arg n "$name" --arg o "$owner" '[.[]|select((.name|split("/")|last)==$n)] | if length==0 then "absent" elif length==1 and .[0].labels.nexo_owner==$o then "owned" else "foreign" end' <<<"$rows";;
    sa) rows=$("${cloud[@]}" iam service-accounts list --format=json) || return 1
      jq -r --arg a "$sa" --arg d "$display" '[.[]|select(.email==$a)] | if length==0 then "absent" elif length==1 and .[0].displayName==$d then "owned" else "foreign" end' <<<"$rows";;
    service) rows=$("${cloud[@]}" run services list --region="$GCP_REGION" --format=json) || return 1
      jq -r --arg n "$name" --arg o "$owner" '[.[]|select(((.metadata.name // .name)|split("/")|last)==$n)] | if length==0 then "absent" elif length==1 and ((.[0].metadata.labels // .[0].labels).nexo_owner)==$o then "owned" else "foreign" end' <<<"$rows";;
  esac
}
require_owned() { local found; found=$(inspect "$1") || fail "No se pudo consultar $1."; [[ $found == owned ]] || fail "Se esperaba $1 propio, estado: $found."; }
allow_create() { local found; found=$(inspect "$1") || fail "No se pudo consultar $1."; [[ $found == owned || $found == absent ]] || fail "Estado de propiedad no válido en $1 ($found)."; echo "$found"; }
scale_zero() { "${cloud[@]}" run services update "$name" --min=0 --region="$GCP_REGION" >/dev/null; }
restore_profile() {
  require_owned service
  "${cloud[@]}" run services update "$name" --region="$GCP_REGION" --min=0 --max=1 --max-instances=1 --concurrency=3 --env-vars-file="$state/runtime.json" >/dev/null || return 1
  describe > "$state/service-restored.tmp" || return 1
  jq -e '((.metadata.annotations["run.googleapis.com/minScale"] // "0")|tonumber)==0 and
    (.metadata.annotations["run.googleapis.com/maxScale"]|tonumber)==1 and
    (.spec.template.metadata.annotations["autoscaling.knative.dev/maxScale"]|tonumber)==1' "$state/service-restored.tmp" >/dev/null || return 1
  mv "$state/service-restored.tmp" "$state/service-restored.json"
}
describe() { "${cloud[@]}" run services describe "$name" --region="$GCP_REGION" --format=json; }
catalog_file() { [[ -n ${ROUTER_CATALOG_FILE:-} && -r $ROUTER_CATALOG_FILE ]] || fail 'Indique ROUTER_CATALOG_FILE (JSON con tarifas verificadas).'; }

case "$action" in
configure)
  "${cloud[@]}" services enable run.googleapis.com artifactregistry.googleapis.com aiplatform.googleapis.com iam.googleapis.com
  repo_state=$(allow_create repo); sa_state=$(allow_create sa); allow_create service >/dev/null
  if [[ $repo_state == absent ]]; then "${cloud[@]}" artifacts repositories create "$name" --location="$GCP_REGION" --repository-format=docker --labels="nexo_owner=$owner" >/dev/null; fi
  if [[ $sa_state == absent ]]; then "${cloud[@]}" iam service-accounts create "$name" --display-name="$display" >/dev/null; fi
  require_owned sa
  "${cloud[@]}" projects add-iam-policy-binding "$GCP_PROJECT_ID" --member="serviceAccount:$sa" --role=roles/aiplatform.user --condition=None >/dev/null
  echo "Laboratorio $name preparado en $GCP_PROJECT_ID/$GCP_REGION. Estado: $state";;
build)
  command -v docker >/dev/null || fail 'Se requiere Docker local en Cloud Shell.'
  require_owned repo
  if [[ -s $state/image ]]; then echo "Imagen ya registrada: $(cat "$state/image")"; exit 0; fi
  export DOCKER_CONFIG="$state/docker-config"; mkdir -p "$DOCKER_CONFIG"
  "${cloud[@]}" auth configure-docker "$GCP_REGION-docker.pkg.dev"
  image_tag="$registry/router:$owner"
  BUILDX_NO_DEFAULT_ATTESTATIONS=1 docker build --platform linux/amd64 -t "$image_tag" .
  printf '%s\n' "$image_tag" > "$state/push-intent"
  docker push "$image_tag"
  digest=$(docker inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image_tag" | awk -v p="$registry/router@sha256:" 'index($0,p)==1 {print;exit}')
  [[ $digest == "$registry/router@sha256:"* && ${digest##*@sha256:} =~ ^[a-f0-9]{64}$ ]] || fail 'La imagen publicada no devolvió un digest propio.'
  echo "$digest" > "$state/image";;
deploy)
  require_owned repo; require_owned sa
  present=$(allow_create service)
  catalog_file
  [[ -s $state/image ]] || fail 'Construya la imagen.'
  image=$(<"$state/image")
  [[ $image == "$registry/router@sha256:"* && ${image##*@sha256:} =~ ^[a-f0-9]{64}$ ]] || fail 'Referencia de imagen ajena al laboratorio.'
  node infra/lab-catalog.mjs preflight "$ROUTER_CATALOG_FILE" "$GCP_PROJECT_ID" "$vertex" > "$state/preflight.tmp"
  mv "$state/preflight.tmp" "$state/preflight.json"
  jq -n --arg p "$GCP_PROJECT_ID" --arg l "$vertex" --arg catalog "$(jq -c . "$ROUTER_CATALOG_FILE")" \
    '{VERTEX_PROJECT_ID:$p,VERTEX_LOCATION:$l,ROUTER_LIVE_CATALOG:$catalog}' > "$state/runtime.json"
  "${cloud[@]}" run deploy "$name" --region="$GCP_REGION" --service-account="$sa" --image="$image" \
    --labels="nexo_owner=$owner" --min=0 --max=1 --max-instances=1 --cpu=1 --memory=512Mi --concurrency=3 --timeout=45s \
    --port=8080 --cpu-boost --no-allow-unauthenticated --invoker-iam-check --env-vars-file="$state/runtime.json" >/dev/null
  require_owned service; describe > "$state/service.json";;
cool-if-present)
  present=$(allow_create service)
  if [[ $present == owned ]]; then
    if [[ -f $state/scaling-attempt && ! -s $state/service-restored.json ]]; then restore_profile; fi
    scale_zero
    describe > "$state/service-cool.json"
  fi;;
verify-clean)
  r=$(inspect repo); i=$(inspect sa); c=$(inspect service)
  policy=$("${cloud[@]}" projects get-iam-policy "$GCP_PROJECT_ID" --format=json)
  binding=$(jq --arg m "serviceAccount:$sa" 'any(.bindings[]?; .role=="roles/aiplatform.user" and .condition==null and ((.members // [])|index($m))!=null)' <<<"$policy")
  jq -n --arg repo "$r" --arg sa "$i" --arg service "$c" --argjson binding "$binding"     '{repository:$repo,serviceAccount:$sa,cloudRun:$service,vertexIamBindingPresent:$binding,verified:($repo=="absent" and $sa=="absent" and $service=="absent" and ($binding|not))}' > "$state/cleanup-verification.json"
  jq -e .verified "$state/cleanup-verification.json" >/dev/null;;
cool)
  require_owned service; scale_zero; echo 'Mínimo de instancias en cero.';;
accept)
  require_owned service
  [[ -f $state/preflight.json && -f $state/service.json ]] || fail 'Se requiere preflight y despliegue propios.'
  [[ ! -f $state/accept-attempt ]] || fail 'Esta prueba ya tuvo un intento. Revise la evidencia antes de asumir un nuevo gasto.'
  url=$(describe | jq -er '.status.url')
  [[ $url =~ ^https://[a-zA-Z0-9.-]+\.run\.app$ ]] || fail 'Origen Cloud Run inesperado.'
  if [[ -z ${ROUTER_ID_TOKEN:-} ]]; then ROUTER_ID_TOKEN=$(gcloud auth print-identity-token); fi
  export ROUTER_ID_TOKEN
  status=$(curl --silent --show-error --max-time 15 --output /dev/null --write-out '%{http_code}' "$url/api/status")
  [[ $status == 401 || $status == 403 ]] || fail "El servicio no confirmó el rechazo de acceso anónimo (HTTP $status)."
  date -u +%FT%TZ > "$state/accept-attempt"
  reset_warm() {
    local previous=$?
    trap - EXIT INT TERM HUP
    if ! scale_zero; then echo "Falló el retorno a cero: ejecute bash infra/lab-gcp.sh cool." >&2; exit 1; fi
    describe > "$state/service-cool.json" || echo "No se pudo guardar la descripción posterior de la revisión." >&2
    exit "$previous"
  }
  trap reset_warm EXIT
  trap 'exit 130' INT TERM HUP
  "${cloud[@]}" run services update "$name" --min=1 --region="$GCP_REGION" >/dev/null
  describe > "$state/service-warm.json"
  NEXO_ACCEPTANCE_PROGRESS="$state/acceptance-progress.json" timeout 150s node scripts/acceptance-live.mjs --execute --url "$url" --max-usd 0.30 > "$state/acceptance.json"
  echo "Evidencia de aceptación: $state/acceptance.json";;
measure-scaling)
  require_owned service
  [[ -s $state/scaling-opt-in && -s $state/runtime.json && -s $state/acceptance.json ]] || fail 'Se necesita opt-in, configuración propia y aceptación previa.'
  jq -e '.state=="passed" and .inferenceCallsAttempted==6' "$state/acceptance.json" >/dev/null || fail 'Se requiere la aceptación de las seis generaciones antes de cambiar de revisión.'
  [[ ! -e $state/scaling-attempt ]] || fail 'No se repite la carga de escalado de esta sesión.'
  date -u +%FT%TZ > "$state/scaling-attempt"
  jq -n --arg time "$(<"$state/scaling-attempt")" --arg project "$GCP_PROJECT_ID" --arg region "$GCP_REGION" --arg service "$name"     '{schema:"nexo-cloud-run-scaling-1",state:"unavailable",startedAt:$time,project:$project,region:$region,service:$service,modelCalls:0}' > "$state/scaling.json"
  reset_profile() {
    local before=$?
    trap - EXIT INT TERM HUP
    if ! restore_profile; then echo 'No se verificó la restauración. Use --recover.' >&2; exit 1; fi
    exit "$before"
  }
  trap reset_profile EXIT
  trap 'exit 130' INT TERM HUP
  "${cloud[@]}" services enable monitoring.googleapis.com
  if [[ -z ${ROUTER_ID_TOKEN:-} ]]; then ROUTER_ID_TOKEN=$(gcloud auth print-identity-token); fi
  GCP_READ_ACCESS_TOKEN=$(gcloud auth print-access-token)
  export ROUTER_ID_TOKEN GCP_READ_ACCESS_TOKEN
  "${cloud[@]}" run services update "$name" --region="$GCP_REGION" --min=0 --max=2 --max-instances=2     --concurrency=1 --set-env-vars=NEXO_SCALING_PROBE=1 >/dev/null
  describe > "$state/service-scaling.json"
  code=0
  timeout 320s node scripts/measure-scaling.mjs --execute --bounded-probe --project "$GCP_PROJECT_ID" --region "$GCP_REGION" --service "$name"     --requests 300 --concurrency 8 --seconds 90 --wait-seconds 150 > "$state/scaling.tmp" || code=$?
  if jq -e --arg p "$GCP_PROJECT_ID" --arg s "$name" --arg r "$GCP_REGION" '.project==$p and .service==$s and .region==$r and .modelCalls==0'     "$state/scaling.tmp" >/dev/null; then mv "$state/scaling.tmp" "$state/scaling.json"; else code=1; fi
  exit "$code";;
evidence)
  require_owned service
  [[ -s $state/acceptance.json ]] || fail 'Falta una aceptación con resultados.'
  ids=$(jq -er '[.rounds[]?.rows[]?.requestId | select(test("^[a-f0-9-]{36}$"))]|unique|if length>0 then map("jsonPayload.requestId=\""+.+"\"")|join(" OR ") else error("sin IDs válidos") end' "$state/acceptance.json")
  filter="resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"$name\" AND resource.labels.location=\"$GCP_REGION\" AND ($ids)"
  "${cloud[@]}" logging read "$filter" --freshness=1d --limit=30 --format=json | jq '[.[] | {timestamp,revision:.resource.labels.revision_name,requestId:.jsonPayload.requestId,tier:.jsonPayload.tier,model:.jsonPayload.model,latencyMs:.jsonPayload.latencyMs,costUsd:.jsonPayload.costUsd}]' > "$state/logs.tmp"
  mv "$state/logs.tmp" "$state/logs.json"; echo "Trazas recuperadas: $(jq length "$state/logs.json").";;
collect-logs)
  [[ -f $state/accept-attempt && -s $state/service.json ]] || fail 'Falta evidencia local de despliegue y comienzo de aceptación.'
  jq -e --arg n "$name" --arg o "$owner" '.metadata.name==$n and .metadata.labels.nexo_owner==$o' "$state/service.json" >/dev/null || fail 'La descripción desplegada no coincide con la propiedad del laboratorio.'
  start=$(<"$state/accept-attempt")
  [[ $start =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] || fail 'Fecha de inicio inválida.'
  filter="resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"$name\" AND resource.labels.location=\"$GCP_REGION\" AND timestamp>=\"$start\" AND jsonPayload.mode=\"live\" AND (jsonPayload.event=\"route\" OR jsonPayload.event=\"route_error\")"
  "${cloud[@]}" logging read "$filter" --limit=100 --order=asc --format=json | jq '[.[] | {timestamp,revision:.resource.labels.revision_name,requestId:.jsonPayload.requestId,event:.jsonPayload.event,mode:.jsonPayload.mode,provider:.jsonPayload.provider,tier:.jsonPayload.tier,classifier:.jsonPayload.classifier,model:(.jsonPayload.modelId // .jsonPayload.model),latencyMs:.jsonPayload.latencyMs,inputTokens:.jsonPayload.inputTokens,outputTokens:.jsonPayload.outputTokens,costUsd:.jsonPayload.costUsd,code:.jsonPayload.code}]' > "$state/observed-logs.tmp"
  mv "$state/observed-logs.tmp" "$state/observed-logs.json";;
cleanup)
  run_state=$(allow_create service); repo_state=$(allow_create repo); sa_state=$(allow_create sa)
  if [[ $run_state == owned ]]; then "${cloud[@]}" run services delete "$name" --region="$GCP_REGION" >/dev/null; fi
  if [[ $repo_state == owned ]]; then
    packages=$("${cloud[@]}" artifacts packages list --location="$GCP_REGION" --repository="$name" --format=json)
    jq -e 'all(.[]; (.name|split("/")|last)=="router")' <<<"$packages" >/dev/null || fail 'El repositorio contiene paquetes inesperados. Se conserva para revisión.'
    if [[ $(jq 'length' <<<"$packages") != 0 ]]; then
      ref=(--location="$GCP_REGION" --repository="$name" --package=router --format=json)
      tags=$("${cloud[@]}" artifacts tags list "${ref[@]}")
      versions=$("${cloud[@]}" artifacts versions list "${ref[@]}")
      jq -e --arg own "$owner" 'all(.[]; (.name|split("/")|last)==$own)' <<<"$tags" >/dev/null || fail 'El repositorio contiene etiquetas ajenas; se conserva.'
      if [[ -s $state/image ]]; then
        image=$(<"$state/image")
      elif [[ -s $state/push-intent && $(<"$state/push-intent") == "$registry/router:$owner" ]]; then
        recovered=$(jq -er 'if length==1 then .[0].version|split("/")|last else error("sin tag propio inequívoco") end' <<<"$tags")
        image="$registry/router@$recovered"
      else
        fail 'No se pudo identificar un digest publicado por este laboratorio.'
      fi
      [[ $image == "$registry/router@sha256:"* && ${image##*@sha256:} =~ ^[a-f0-9]{64}$ ]] || fail 'Digest inesperado.'
      jq -e --arg v "${image##*@}" 'length==1 and (.[0].name|split("/")|last)==$v' <<<"$versions" >/dev/null || fail 'Otros digests o un inventario incompleto. Se conserva el repositorio.'
      jq -e --arg v "${image##*@}" 'all(.[]; (.version|split("/")|last)==$v)' <<<"$tags" >/dev/null || fail 'El destino de una etiqueta cambió. Se conserva el repositorio.'
      printf '%s\n' "$image" > "$state/image"
    fi
    "${cloud[@]}" artifacts repositories delete "$name" --location="$GCP_REGION" >/dev/null
  fi
  if [[ $sa_state == owned ]]; then
    policy=$("${cloud[@]}" projects get-iam-policy "$GCP_PROJECT_ID" --format=json)
    if jq -e --arg m "serviceAccount:$sa" 'any(.bindings[]?; .role=="roles/aiplatform.user" and .condition==null and (.members|index($m))!=null)' <<<"$policy" >/dev/null; then
      "${cloud[@]}" projects remove-iam-policy-binding "$GCP_PROJECT_ID" --member="serviceAccount:$sa" --role=roles/aiplatform.user --condition=None >/dev/null
    fi
    "${cloud[@]}" iam service-accounts delete "$sa" >/dev/null
  fi
  echo "Limpieza finalizada. La evidencia local se conserva en $state.";;
esac
