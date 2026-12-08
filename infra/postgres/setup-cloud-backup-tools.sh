#!/usr/bin/env bash
set -euo pipefail
umask 077
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$control/cloud-backup-images.env"
scratch=$(mktemp -d "${RUNNER_TEMP:?}/tapora-age.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
curl -fsSL --max-time 60 --proto '=https' \
  https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz \
  -o "$scratch/age.tar.gz"
printf '%s  %s\n' 63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd "$scratch/age.tar.gz" |
  sha256sum --check --status
mkdir -p "$RUNNER_TEMP/tapora-bin"
tar -xzf "$scratch/age.tar.gz" -C "$RUNNER_TEMP/tapora-bin" --strip-components=1 age/age age/age-keygen
echo "$RUNNER_TEMP/tapora-bin" >> "${GITHUB_PATH:?}"
docker pull "$POSTGRES_IMAGE"
docker pull "$GOTRUE_IMAGE"
