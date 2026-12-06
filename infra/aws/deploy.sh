#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
export AWS_REGION="${NEXO_AWS_REGION:-us-east-2}" AWS_PAGER=''
export AWS_DEFAULT_REGION="$AWS_REGION"
stack=nexo-router-lab
account=$(aws sts get-caller-identity --query Account --output text)
bucket="nexo-router-artifacts-$account-$AWS_REGION"
key="lambda/$(sha256sum lambda.zip | cut -d ' ' -f 1).zip"
hash=$(cat bridge.sha256)
[[ "$hash" =~ ^[0-9a-f]{64}$ ]]

aws cloudformation validate-template --template-body file://stack.yml >/dev/null
if ! aws s3api head-bucket --bucket "$bucket" --expected-bucket-owner "$account" 2>/dev/null; then
  location=()
  if [[ "$AWS_REGION" != us-east-1 ]]; then
    location=(--create-bucket-configuration "LocationConstraint=$AWS_REGION")
  fi
  aws s3api create-bucket --bucket "$bucket" "${location[@]}" >/dev/null
fi
aws s3api put-public-access-block --bucket "$bucket" --expected-bucket-owner "$account" \
  --public-access-block-configuration 'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true'
aws s3api put-bucket-lifecycle-configuration --bucket "$bucket" --expected-bucket-owner "$account" \
  --lifecycle-configuration '{"Rules":[{"ID":"ExpireDeploymentArchives","Status":"Enabled","Filter":{"Prefix":"lambda/"},"Expiration":{"Days":1}}]}'
aws s3api put-object --bucket "$bucket" --expected-bucket-owner "$account" --key "$key" --body lambda.zip >/dev/null
aws cloudformation deploy --stack-name "$stack" --template-file stack.yml --capabilities CAPABILITY_IAM \
  --parameter-overrides CodeBucket="$bucket" CodeKey="$key" BridgeSha256="$hash" \
    LambdaTraceMode="${NEXO_LAMBDA_TRACE_MODE:-PassThrough}" --no-fail-on-empty-changeset
aws cloudformation describe-stacks --stack-name "$stack" --query 'Stacks[0].{Status:StackStatus,Outputs:Outputs}' --output json
