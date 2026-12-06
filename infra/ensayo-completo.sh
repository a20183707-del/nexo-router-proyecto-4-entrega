#!/usr/bin/env bash
# Cloud Shell one-shot. The default path works offline without an account.
set -Eeuo pipefail
umask 077
mode=${1:---plan}
case $mode in
  --plan|--help|-h)
    [[ $# -le 1 ]] || { echo 'El plan no toma argumentos.' >&2; exit 2; }
    cat <<'PLAN'
Nexo Router V4 · plan local sin red
--execute --project ID --region REGION --budget-usd 5 [--catalog ARCHIVO] [--vertex-location global] [--output DIRECTORIO] [--measure-scaling]
--recover --project ID --region REGION [--output DIRECTORIO]
Se requiere un proyecto existente con facturación y una sesión autorizada de Cloud Shell.
La ejecución comprueba los tres modelos, construye, despliega un servicio privado y ejecuta a lo sumo seis generaciones.
Aceptación con mínimo 1 y máximo 1; mínimo 0 y retirada al finalizar.
--measure-scaling añade una revisión posterior sin Vertex, máximo 2, hasta 300 GET y lectura de Monitoring. Estimación máxima de inferencia USD 0,30.
USD 5 es un presupuesto operativo, sin corte de Google Cloud. Se archivan tokens, tarifas, logs y comprobación de limpieza.
--recover recopila evidencia y retira recursos propios sin ejecutar inferencias.
PLAN
    exit 0;;
  --execute|--recover) shift;;
  *) echo 'Acción inválida. Use --plan.' >&2; exit 2;;
esac
fail() { echo "$*" >&2; exit 2; }
scaling=0
project='' region='' budget='' catalog='' vertex=global output="${HOME:?}/nexo-evidencias"
while (($#)); do
  if [[ $1 == --measure-scaling ]]; then
    [[ $mode == --execute && $scaling == 0 ]] || fail 'El escalado sólo puede pedirse una vez con --execute.'
    scaling=1; shift; continue
  fi
  [[ $# -ge 2 && -n $2 && $2 != --* ]] || fail "Falta un valor: $1"
  case $1 in
    --project) project=$2;; --region) region=$2;; --budget-usd) budget=$2;;
    --catalog) catalog=$2;; --vertex-location) vertex=$2;; --output) output=$2;;
    *) fail "Opción desconocida: $1";;
  esac
  shift 2
done
[[ $project =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ && $region =~ ^[a-z]+-[a-z]+[0-9]+$ ]] || fail 'Especifique un ID de proyecto y una región válidos.'
[[ $vertex == global || $vertex =~ ^[a-z]+-[a-z]+[0-9]+$ ]] || fail 'Ubicación de Vertex inválida.'
if [[ $mode == --execute ]]; then
  [[ $budget =~ ^5(\.0{1,2})?$ ]] || fail 'Indique --budget-usd 5.'
fi
repo=$(cd "$(dirname "$0")/.." && pwd -P)
catalog=$(realpath -m -- "${catalog:-$repo/infra/catalogo-vertex-global.json}")
output=$(realpath -m -- "$output")
base=$(realpath -m -- "${XDG_STATE_HOME:-$HOME/.local/state}/nexo-v4/$project/$region")
[[ $output != "$repo" && $output != "$repo/"* && $base != "$repo/"* ]] || fail 'Ubique las evidencias y el estado fuera del proyecto fuente.'
for tool in node bash gcloud jq flock tar sha256sum timeout curl; do command -v "$tool" >/dev/null || fail "Se necesita $tool."; done
node -e 'if(Number(process.versions.node.split(".")[0])<22)process.exit(1)' || fail 'Se requiere Node 22 o posterior.'
if [[ $mode == --execute ]]; then
  command -v docker >/dev/null || fail 'Se requiere el cliente Docker de Cloud Shell.'
  [[ -r $catalog ]] || fail 'No se encontró el catálogo.'
  node "$repo/infra/lab-catalog.mjs" check "$catalog" "$project" "$vertex" >/dev/null
  [[ ! -f $base/iniciado ]] || fail 'Ya se inició esta sesión. Use --recover para recuperar evidencias y limpiar sin un segundo gasto.'
  docker info >/dev/null || fail 'El daemon Docker de Cloud Shell no está disponible.'
else
  [[ -e $base/iniciado ]] || fail 'No existe este ensayo local para recuperar.'
fi
if [[ $mode == --execute ]]; then
  gcloud auth print-access-token >/dev/null || fail 'Autentique la sesión de gcloud.'
fi
mkdir -p "$base" "$output"
exec 8>"$base/ejecucion.lock"
flock -n 8 || fail 'Ya hay un ensayo en curso para este proyecto y región.'
export GCP_PROJECT_ID="$project" GCP_REGION="$region" NEXO_LAB_BUDGET_USD=5 VERTEX_LOCATION="$vertex"
export XDG_STATE_HOME="$base/privado"
state="$XDG_STATE_HOME/nexo-router-lab/$project/$region"
helper="$repo/infra/paquete-ensayo.mjs"
if [[ $mode == --execute ]]; then
  [[ ! -e $base/iniciado ]] || fail 'Ya se consumió la autorización de este ensayo. Use --recover.'
  mkdir -p "$state"
  cp -- "$catalog" "$state/archive-catalog.json"
  if ((scaling)); then date -u +%FT%TZ > "$state/scaling-opt-in"; fi
  date -u +%FT%TZ > "$base/iniciado"
fi
export ROUTER_CATALOG_FILE="$state/archive-catalog.json"
step() {
  local phase=$1 code
  if bash "$repo/infra/lab-gcp.sh" "$phase"; then code=0; else code=$?; fi
  printf '%s\t%s\t%s\n' "$(date -u +%FT%TZ)" "$phase" "$code" >> "$base/pasos.tsv"
  return "$code"
}
finish() {
  local prior=$? had_error=0 verified=0 attempt archive staging
  trap - EXIT
  trap '' INT TERM HUP
  set +e
  if [[ -f $state/owner ]]; then
    step cool-if-present || had_error=1
    if [[ -e $state/accept-attempt ]]; then
      for attempt in 1 2 3 4; do
        step collect-logs
        node "$helper" coverage "$state" && break
        ((attempt==4)) || sleep 5
      done
    fi
    for attempt in 1 2 3; do
      step cleanup
      if step verify-clean; then verified=1; break; fi
      ((attempt==3)) || sleep 3
    done
  fi
  jq -n --arg time "$(date -u +%FT%TZ)" --argjson ok "$verified" '{checkedAt:$time,verified:($ok==1)}' > "$base/ultima-verificacion.json"
  staging=$(mktemp -d "$output/.nexo-evidencia.XXXXXXXX") || exit 1
  if node "$helper" package "$state" "$staging" "$project" "$region" "$base" &&
     (cd "$staging" && sha256sum -- * > SHA256SUMS); then
    archive=$(mktemp "$output/nexo-$project-$region-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX.tar.gz")
    if tar -czf "$archive" -C "$staging" .; then
      echo "Evidencia: $archive"; echo "Verificación: $(jq -r .state "$staging/resumen.json")"
      jq -e '.state=="verified"' "$staging/resumen.json" >/dev/null || had_error=1
      rm -r -- "$staging"
    else echo "No se pudo empaquetar. Archivos conservados en $staging" >&2; had_error=1; fi
  else echo "Archivos locales conservados en $base y $staging" >&2; had_error=1; fi
  if [[ $verified != 1 ]]; then
    echo "Limpieza sin verificar. Restaure la conexión y ejecute --recover --project $project --region $region" >&2
    had_error=1
  fi
  if ((prior!=0)); then exit "$prior"; fi
  exit "$had_error"
}
trap finish EXIT
trap 'exit 130' INT TERM HUP
if [[ $mode == --execute ]]; then
  step configure
  step build
  step deploy
  step accept
  if ((scaling)); then step measure-scaling; fi
fi
