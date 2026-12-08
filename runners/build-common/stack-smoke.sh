#!/usr/bin/env bash
# Evidence of a destination stack: offline build of its empty scaffold in the
# sandbox posture and start with its runtime image (see stack-smoke.py).
# Usage: stack-smoke.sh <export-dir> <stack-id> [dbms]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
exec python3 "$here/stack-smoke.py" "$@"
