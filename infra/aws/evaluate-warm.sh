#!/usr/bin/env bash
set -euo pipefail
dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
output=$(realpath -m -- "${1:?Indica la ruta de evidencia JSON}")
mode="${2:---live}"
[[ "$mode" == --live || "$mode" == --classify-only ]] || {
  printf 'Usa --live o --classify-only.\n' >&2
  exit 2
}
[[ ! -e "$output" ]] || {
  printf 'El archivo de evidencia ya existe.\n' >&2
  exit 2
}
region=${NEXO_AWS_REGION:-us-east-2}
function=nexo-router-lab
alias="eval-$(date -u +%Y%m%d%H%M%S)"
export AWS_PAGER='' AWS_MAX_ATTEMPTS=1
version=$(aws lambda publish-version --region "$region" --function-name "$function" --query Version --output text)
aws lambda create-alias --region "$region" --function-name "$function" --name "$alias" --function-version "$version" >/dev/null
cleanup() {
  aws lambda delete-provisioned-concurrency-config --region "$region" --function-name "$function" --qualifier "$alias" >/dev/null 2>&1 || true
  aws lambda delete-alias --region "$region" --function-name "$function" --name "$alias" >/dev/null
}
trap cleanup EXIT
aws lambda put-provisioned-concurrency-config --region "$region" --function-name "$function" --qualifier "$alias" --provisioned-concurrent-executions 1 >/dev/null
for attempt in $(seq 1 40); do
  status=$(aws lambda get-provisioned-concurrency-config --region "$region" --function-name "$function" --qualifier "$alias" --query Status --output text)
  case "$status" in
    READY) break ;;
    FAILED) exit 1 ;;
    *) sleep 10 ;;
  esac
done
[[ "$status" == READY ]]
if [[ "$mode" == --classify-only ]]; then
  # La verificación de capacidad mantiene la inferencia de Bedrock en cero.
  config=$(aws lambda get-provisioned-concurrency-config --region "$region" --function-name "$function" --qualifier "$alias")
  rows=$(timeout 2m node "$dir/evaluate.mjs" --region "$region" --function "$function" --alias "$alias" --classify-only)
  (set -o noclobber; jq -n --arg alias "$alias" --arg region "$region" --arg version "$version" \
    --argjson capacity "$config" --argjson classifications "$rows" \
    '{region:$region,alias:$alias,version:$version,provisionedConcurrency:$capacity,classifications:$classifications}' > "$output")
else
  timeout 40m node "$dir/evaluate.mjs" --region "$region" --function "$function" --alias "$alias" --live --output "$output"
fi
