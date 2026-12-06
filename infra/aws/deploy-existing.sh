#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
export AWS_REGION="${AWS_REGION:-us-east-2}" AWS_PAGER=''
export AWS_DEFAULT_REGION="$AWS_REGION"
stack=nexo-router-lab
account=$(aws sts get-caller-identity --query Account --output text)
bucket="nexo-router-artifacts-$account-$AWS_REGION"
key="lambda/$(sha256sum lambda.zip | cut -d ' ' -f 1).zip"
state=$(aws cloudformation describe-stacks --stack-name "$stack" --query 'Stacks[0]' --output json)
jq -e --arg bucket "$bucket" '(.RoleARN == null) and any(.Parameters[]; .ParameterKey == "CodeBucket" and .ParameterValue == $bucket)' <<< "$state" >/dev/null
previous=$(jq -er '.Parameters[] | select(.ParameterKey == "CodeKey") | .ParameterValue' <<< "$state")
if [[ "$previous" != "$key" ]]; then
  aws s3api put-object --bucket "$bucket" --expected-bucket-owner "$account" --key "$key" --body lambda.zip >/dev/null
  aws cloudformation update-stack --stack-name "$stack" --use-previous-template --capabilities CAPABILITY_IAM \
    --parameters ParameterKey=CodeBucket,UsePreviousValue=true "ParameterKey=CodeKey,ParameterValue=$key" \
      ParameterKey=BridgeSha256,UsePreviousValue=true ParameterKey=LambdaTraceMode,UsePreviousValue=true >/dev/null
  aws cloudformation wait stack-update-complete --stack-name "$stack"
fi
aws cloudformation describe-stacks --stack-name "$stack" \
  --query 'Stacks[0].{Status:StackStatus,Code:Parameters[?ParameterKey==`CodeKey`].ParameterValue|[0]}' --output json
