#!/usr/bin/env bash
# Fixed-snapshot reproduction, independent of the normal CI scanner's current database.
set -euo pipefail
if [[ $# != 3 ]]; then
  echo "Uso: bash scripts/escanear-oci.sh DIRECTORIO_OCI CACHE_EXTERNA INFORME_NUEVO.json" >&2
  exit 2
fi
layout=$(realpath -- "$1")
cache=$(realpath -m -- "$2")
report=$(realpath -m -- "$3")
[[ -f "$layout/oci-layout" && -f "$layout/index.json" && ! -e "$report" ]] || {
  echo 'Se necesita un OCI Image Layout y un archivo nuevo para el informe.' >&2
  exit 2
}
mkdir -p -- "$cache" "$(dirname -- "$report")"
work=$(mktemp -d -- "$cache/scan.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
get_verified() {
  local url=$1 file=$2 checksum=$3
  if [[ ! -f "$file" ]]; then
    curl -fsSL --retry 2 --max-time 240 --output "$work/download" "$url"
    echo "$checksum  $work/download" | sha256sum -c - >&2
    mv -- "$work/download" "$file"
  fi
  echo "$checksum  $file" | sha256sum -c - >&2
}
version=0.76.2
archive="trivy_${version}_Linux-64bit.tar.gz"
get_verified "https://github.com/aquasecurity/trivy/releases/download/v$version/$archive" "$cache/$archive" bc0fc726e017b8927a62b2d3531d7a84ee01769daf5c99ed866dced54089fdbf
db_digest=ab70cdcfc1865b9c643b75a60b173fa8e5474e1237fec666184c3a7dc5b88204
get_verified "https://mirror.gcr.io/v2/aquasec/trivy-db/blobs/sha256:$db_digest" "$cache/trivy-db-$db_digest.tgz" "$db_digest"
mkdir -p "$work/cache/db"
tar -xzf "$cache/$archive" -C "$work" trivy
tar -xzf "$cache/trivy-db-$db_digest.tgz" -C "$work/cache/db" metadata.json trivy.db
"$work/trivy" image --input "$layout" --scanners vuln --pkg-types os,library \
  --cache-dir "$work/cache" --offline-scan --skip-db-update --skip-java-db-update \
  --skip-check-update --disable-telemetry --no-progress --format json --output "$work/report.json"
mv -- "$work/report.json" "$report"
jq -r '[.Results[].Vulnerabilities[]?] | group_by(.Severity) | map({severity:.[0].Severity,count:length})' "$report"
