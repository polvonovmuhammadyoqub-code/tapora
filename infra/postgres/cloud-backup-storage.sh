#!/usr/bin/env bash
# Loaded by the backup runner after its raw command output is suppressed.
b2_request() {
  # Keep credentials out of curl's argument list and disable user curl configuration.
  local authorization=$1
  shift
  printf 'header = "Authorization: %s"\n' "$authorization" |
    curl -q --config - --silent --show-error --fail --proto '=https' \
      --connect-timeout 12 --max-time 300 "$@"
}

check_backup_storage() {
  [[ "$BACKUP_BUCKET" =~ ^[A-Za-z0-9-]{6,50}$ && "$BACKUP_BUCKET_ID" =~ ^[a-f0-9]{24,64}$ ]]
  : "${B2_KEY_ID:?}" "${B2_APPLICATION_KEY:?}"
  local basic authorization account buckets
  basic=$(printf '%s:%s' "$B2_KEY_ID" "$B2_APPLICATION_KEY" | base64 -w0)
  unset B2_KEY_ID B2_APPLICATION_KEY
  authorization=$(b2_request "Basic $basic" 'https://api.backblazeb2.com/b2api/v4/b2_authorize_account')
  # Require a single bucket and exactly the backup prefix. An elevated key fails closed.
  jq -e --arg id "$BACKUP_BUCKET_ID" --arg name "$BACKUP_BUCKET" '
    .apiInfo.storageApi.allowed |
    .buckets == [{id:$id,name:$name}] and .namePrefix == "tapora/retail/" and
    (.capabilities | sort) == (["listBuckets","listFiles","readBucketEncryption","readBucketRetentions",
      "readFiles","readFileRetentions","writeFiles"] | sort)
  ' <<< "$authorization" >/dev/null
  b2_api=$(jq -er '.apiInfo.storageApi.apiUrl | select(test("^https://api[0-9]+\\.backblazeb2\\.com$"))' <<< "$authorization")
  b2_download=$(jq -er '.apiInfo.storageApi.downloadUrl | select(test("^https://f[0-9]+\\.backblazeb2\\.com$"))' <<< "$authorization")
  b2_token=$(jq -er '.authorizationToken | select(test("^[A-Za-z0-9._+=/-]+$"))' <<< "$authorization")
  account=$(jq -er '.accountId | select(test("^[a-f0-9]+$"))' <<< "$authorization")
  buckets=$(b2_request "$b2_token" --json "$(jq -cn --arg a "$account" --arg b "$BACKUP_BUCKET_ID" \
    '{accountId:$a,bucketId:$b}')" "$b2_api/b2api/v4/b2_list_buckets")
  jq -e --arg id "$BACKUP_BUCKET_ID" --arg name "$BACKUP_BUCKET" '
    .buckets | length == 1 and (.[0] |
      .bucketId == $id and .bucketName == $name and .bucketType == "allPrivate" and
      .defaultServerSideEncryption.value == {mode:"SSE-B2",algorithm:"AES256"} and
      (.fileLockConfiguration | .isClientAuthorizedToRead == true and (.value |
        .isFileLockEnabled == true and (.defaultRetention |
          .mode == "compliance" and (.period |
            (.unit == "days" and .duration >= 7) or (.unit == "years" and .duration >= 1))))))
  ' <<< "$buckets" >/dev/null
}

store_backup_object() {
  local file=$1 key=$2 destination=$3 sha1 sha256 upload url token version details min_retention size
  sha1=$(sha1sum "$file")
  sha1=${sha1%% *}
  sha256=$(sha256sum "$file")
  sha256=${sha256%% *}
  size=$(stat -c '%s' "$file")
  # The B2 Native single-file endpoint accepts at most 5 GB.
  (( size > 0 && size <= 5000000000 ))
  upload=$(b2_request "$b2_token" --get --data-urlencode "bucketId=$BACKUP_BUCKET_ID" \
    "$b2_api/b2api/v4/b2_get_upload_url")
  url=$(jq -er --arg id "$BACKUP_BUCKET_ID" 'select(.bucketId == $id) | .uploadUrl |
    select(test("^https://[a-z0-9-]+\\.backblaze(b2)?\\.com/b2api/v[0-9]+/b2_upload_file([/?][A-Za-z0-9_./=&%-]+)?$"))' <<< "$upload")
  token=$(jq -er '.authorizationToken | select(test("^[A-Za-z0-9._+=/-]+$"))' <<< "$upload")
  upload=$(b2_request "$token" --request POST --header "X-Bz-File-Name: $key" \
    --header "X-Bz-Content-Sha1: $sha1" --header "X-Bz-Info-sha256: $sha256" \
    --header 'Content-Type: application/octet-stream' --data-binary "@$file" "$url")
  version=$(jq -er '.fileId | select(test("^[A-Za-z0-9._+=/-]+$"))' <<< "$upload")
  details=$(b2_request "$b2_token" --get --data-urlencode "fileId=$version" \
    "$b2_api/b2api/v4/b2_get_file_info")
  min_retention=$(( ($(date +%s) + 7 * 86400 - 300) * 1000 ))
  jq -e --arg id "$version" --arg bucket "$BACKUP_BUCKET_ID" --arg key "$key" \
    --arg sha1 "$sha1" --arg sha256 "$sha256" --argjson size "$size" --argjson minimum "$min_retention" '
    .fileId == $id and .bucketId == $bucket and .fileName == $key and .contentLength == $size and
    .contentSha1 == $sha1 and .fileInfo.sha256 == $sha256 and
    .serverSideEncryption == {mode:"SSE-B2",algorithm:"AES256"} and
    (.fileRetention | .isClientAuthorizedToRead == true and
      (.value | .mode == "compliance" and (.retainUntilTimestamp | type == "number" and . >= $minimum)))
  ' <<< "$details" >/dev/null
  b2_request "$b2_token" --get --data-urlencode "fileId=$version" --output "$destination" \
    --max-filesize "$size" "$b2_download/b2api/v4/b2_download_file_by_id"
  cmp -s "$file" "$destination"
  printf '%s' "$version"
}
