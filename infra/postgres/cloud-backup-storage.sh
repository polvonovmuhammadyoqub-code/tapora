#!/usr/bin/env bash
# Loaded by the isolated runner. Keep all provider responses out of CI output.
backup_aws() {
  AWS_RETRY_MODE=standard AWS_MAX_ATTEMPTS=3 timeout --kill-after=5s 600s \
    aws --no-cli-pager --cli-connect-timeout 10 --cli-read-timeout 90 s3api "$@"
}

check_backup_storage() {
  [[ "$BACKUP_BUCKET" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ &&
     "$BACKUP_BUCKET_OWNER" =~ ^[0-9]{12}$ ]]
  backup_aws get-public-access-block --bucket "$BACKUP_BUCKET" --expected-bucket-owner "$BACKUP_BUCKET_OWNER" --output json |
    jq -e '.PublicAccessBlockConfiguration | .BlockPublicAcls and .IgnorePublicAcls and .BlockPublicPolicy and .RestrictPublicBuckets' >/dev/null
  backup_aws get-bucket-versioning --bucket "$BACKUP_BUCKET" --expected-bucket-owner "$BACKUP_BUCKET_OWNER" --output json |
    jq -e '.Status == "Enabled"' >/dev/null
  backup_aws get-bucket-policy-status --bucket "$BACKUP_BUCKET" --expected-bucket-owner "$BACKUP_BUCKET_OWNER" --output json |
    jq -e '.PolicyStatus.IsPublic == false' >/dev/null
}

store_backup_object() {
  local file=$1 key=$2 destination=$3 checksum version
  checksum=$(openssl dgst -sha256 -binary "$file" | openssl base64 -A)
  version=$(backup_aws put-object --bucket "$BACKUP_BUCKET" --expected-bucket-owner "$BACKUP_BUCKET_OWNER" \
    --key "$key" --body "$file" --checksum-sha256 "$checksum" --server-side-encryption AES256 \
    --if-none-match '*' --query VersionId --output text)
  [[ -n "$version" && "$version" != None && "$version" != null && ! "$version" =~ [[:space:]] ]]
  backup_aws get-object --bucket "$BACKUP_BUCKET" --expected-bucket-owner "$BACKUP_BUCKET_OWNER" \
    --key "$key" --version-id "$version" --checksum-mode ENABLED "$destination" >/dev/null
  cmp -s "$file" "$destination"
  printf '%s' "$version"
}
