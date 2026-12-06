#!/usr/bin/env bash
set -euo pipefail

pooler=aws-1-eu-central-1.pooler.supabase.com
ca="${RUNNER_TEMP:?}/tapora-supabase-root.pem"
response="${RUNNER_TEMP}/tapora-supabase-root-download.pem"
trap 'rm -f -- "$response"' EXIT
curl --fail --silent --show-error --proto '=https' --max-time 20   https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt -o "$response"

# The provider pin is the digest of the DER certificate. OpenSSL canonicalizes PEM
# and writes only that verified certificate to the trust file.
openssl x509 -in "$response" -outform PEM -out "$ca"
expected=807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa
actual=$(openssl x509 -in "$ca" -outform DER | sha256sum | cut -d ' ' -f 1)
if [[ "$actual" != "$expected" ]]; then
  echo 'Supabase root certificate fingerprint mismatch.'
  exit 1
fi
openssl verify -check_ss_sig -CAfile "$ca" -no-CApath -no-CAstore "$ca"
if ! timeout 25s openssl s_client -starttls postgres -connect "$pooler:5432" -servername "$pooler"   -verify_hostname "$pooler" -verify_return_error -CAfile "$ca" -no-CApath -no-CAstore   -brief </dev/null >"$RUNNER_TEMP/tapora-openssl.log" 2>&1; then
  grep -Ei 'verify error|Verification error|connect:errno|refused|timed out' "$RUNNER_TEMP/tapora-openssl.log" || true
  echo 'Pooler TLS chain or hostname verification failed.'
  exit 1
fi
grep -q 'Verification: OK' "$RUNNER_TEMP/tapora-openssl.log"
echo "CA_PATH=$ca" >> "${GITHUB_ENV:?}"
echo 'Verified Supabase Root 2021 CA, pooler certificate chain and hostname.'
