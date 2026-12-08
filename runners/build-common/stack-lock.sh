#!/usr/bin/env bash
# Regenerates the versioned lockfiles of the npm modules of a stack
# (runners/build-<stack>/locks/<module>/package-lock.json) from the manifest
# the core exported (`make stack-export`). A deliberate action, run when the
# manifest changes: the result is reviewed and versioned, and the build image
# is built from it (`npm ci`, never `npm install`).
#
# It runs in a throwaway container of the same Node image the build image
# starts from (the digest of its Dockerfile.build), with network, resolving
# only (`--package-lock-only`, no install script); the current lockfile is the
# starting point, so versions that still satisfy the manifest are kept.
# Usage: stack-lock.sh <export-dir> <stack-id>
set -euo pipefail
export_dir="$1"; stack="$2"
here="$(cd "$(dirname "$0")" && pwd)"
runners="$(dirname "$here")"
dockerfile="$runners/build-$stack/Dockerfile.build"
image="$(awk '$1 == "FROM" && $2 ~ /^node:/ { print $2; exit }' "$dockerfile")"
[[ "$image" == *@sha256:* ]] || { echo "no Node image pinned by digest in $dockerfile" >&2; exit 1; }
manifest="$export_dir/$stack/build-context/manifest"
work="$(mktemp -d "${TMPDIR:-/tmp}/cak-stack-lock-XXXXXX")"
trap 'rm -rf "$work"' EXIT
for json in "$manifest"/*/package.json; do
  module="$(basename "$(dirname "$json")")"
  locks="$runners/build-$stack/locks/$module"
  mkdir -p "$work/$module" "$locks"
  cp "$json" "$work/$module/package.json"
  [[ -f "$locks/package-lock.json" ]] && cp "$locks/package-lock.json" "$work/$module/package-lock.json"
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e NPM_CONFIG_UPDATE_NOTIFIER=false \
    -v "$work/$module:/lock" -w /lock "$image" \
    npm install --package-lock-only --ignore-scripts --no-audit --no-fund
  cp "$work/$module/package-lock.json" "$locks/package-lock.json"
  echo "$stack/$module: $locks/package-lock.json"
done
echo "Review the diff of runners/build-$stack/locks and rebuild the image (make stack-build-image-$stack)."
