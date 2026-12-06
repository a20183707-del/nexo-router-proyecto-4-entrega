#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

: "${GCP_PROJECT_ID:?Defina GCP_PROJECT_ID}"
: "${GCP_REGION:?Defina GCP_REGION}"
: "${RUNTIME_SERVICE_ACCOUNT:?Defina RUNTIME_SERVICE_ACCOUNT}"
: "${IMAGE:?Defina la imagen con digest sha256 de Artifact Registry}"
: "${ROUTER_LIVE_CATALOG:?Defina los tres modelos vigentes y sus precios}"
region_vertex=${VERTEX_LOCATION:-global}
service=${CLOUD_RUN_SERVICE:-nexo-router}
min=${MIN_INSTANCES:-1}
max=${MAX_INSTANCES:-3}
concurrency=${INSTANCE_CONCURRENCY:-32}
[[ $IMAGE =~ @sha256:[a-f0-9]{64}$ ]] || { echo 'La imagen requiere un digest SHA-256.' >&2; exit 2; }
[[ $min =~ ^[0-9]+$ && $max =~ ^[0-9]+$ && $concurrency =~ ^[0-9]+$ ]] || exit 2
(( max >= 1 && min <= max && concurrency >= 1 && concurrency <= 1000 )) || exit 2

config=$(mktemp)
trap 'rm -f "$config"' EXIT
node --input-type=module - "$config" "$region_vertex" <<'NODE'
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { handleApi } from './server/api.mjs';
const env = {
  VERTEX_PROJECT_ID: process.env.GCP_PROJECT_ID,
  VERTEX_LOCATION: process.argv[3],
  ROUTER_LIVE_CATALOG: process.env.ROUTER_LIVE_CATALOG,
};
const status = await handleApi(new Request('https://router.invalid/api/status'), env);
assert.equal((await status.json()).liveAvailable, true, 'Revise catálogo, tarifas ascendentes, proyecto y ubicación');
writeFileSync(process.argv[2], JSON.stringify(env), { mode: 0o600 });
NODE

if [[ ${1:-} == --check ]]; then
  echo "Configuración válida para $service en $GCP_REGION."
  exit 0
fi
[[ $# == 0 ]] || { echo 'Uso: deploy-cloud-run.sh [--check]' >&2; exit 2; }
gcloud run deploy "$service" --project "$GCP_PROJECT_ID" --region "$GCP_REGION" \
  --image "$IMAGE" --service-account "$RUNTIME_SERVICE_ACCOUNT" \
  --min "$min" --max "$max" --concurrency "$concurrency" \
  --cpu 1 --memory 512Mi --cpu-boost --timeout 45 --port 8080 \
  --no-allow-unauthenticated --invoker-iam-check --env-vars-file="$config" --quiet
