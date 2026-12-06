#!/bin/sh
# Solo lectura. gcloud usa la identidad activa. No imprime eventos de usuario.
set -eu
: "${GCP_PROJECT:?Define GCP_PROJECT}"
: "${GCP_REGION:?Define GCP_REGION}"
: "${CLOUD_RUN_SERVICE:?Define CLOUD_RUN_SERVICE}"
case "$GCP_PROJECT:$GCP_REGION:$CLOUD_RUN_SERVICE" in *[!a-z0-9:-]*) echo 'Identificador de proyecto, región o servicio inválido.' >&2; exit 1;; esac
repo=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
# Preservar el fallo de gcloud en shells POSIX que carecen de pipefail.
target=$(mktemp)
chmod 600 "$target"
trap 'rm -f "$target"' EXIT
filter="resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"$CLOUD_RUN_SERVICE\" AND resource.labels.location=\"$GCP_REGION\" AND (jsonPayload.event=\"route\" OR jsonPayload.event=\"route_error\")"
gcloud logging read "$filter" --project="$GCP_PROJECT" --freshness=1h --order=desc --limit=2000 --format=json > "$target"
node "$repo/scripts/observabilidad.mjs" "$target"
