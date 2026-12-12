#!/usr/bin/env bash
# Run one configuration (A, B or Best) through Harbor on every HELDOUT.md id.
#
# Usage:
#   bash scripts/run_config.sh A
#   bash scripts/run_config.sh B
#   bash scripts/run_config.sh Best
#
# Optional second argument: output directory (default runs/<config>).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONFIG="${1:?usage: run_config.sh A|B|Best [out-dir]}"
OUT_DIR="${2:-$REPO_ROOT/runs/$CONFIG}"

if [ -z "${GEMINI_API_KEY:-}" ]; then
  echo "GEMINI_API_KEY is not set; export it or 'source /root/.gemini_env'" >&2
  exit 1
fi

readarray -t TASKS < <(python3 - "$REPO_ROOT/HELDOUT.md" <<'PY'
import re, sys
text = open(sys.argv[1], encoding="utf-8").read()
ids = re.findall(r"^\s*\d+\.\s*`([^`]+)`", text, re.M)
for task_id in ids:
    print(task_id)
PY
)

case "$CONFIG" in
  A)
    AGENT="pi"
    MODEL="$(python3 -c "import json;print(json.load(open('$REPO_ROOT/policy/policy.json'))['pinned_model_a'])")"
    ;;
  B)
    AGENT="pi"
    MODEL="$(python3 -c "import json;print(json.load(open('$REPO_ROOT/policy/policy.json'))['pinned_model_b'])")"
    ;;
  Best)
    AGENT="custom_routed_pi:RoutedPiAgent"
    MODEL="$(python3 -c "import json;print(json.load(open('$REPO_ROOT/policy/policy.json'))['fast_model'])")"
    ;;
  *)
    echo "unknown configuration: $CONFIG (use A, B or Best)" >&2
    exit 2
    ;;
esac

mkdir -p "$OUT_DIR"
export PYTHONPATH="$REPO_ROOT${PYTHONPATH:+:$PYTHONPATH}"
CONCURRENCY="${CONCURRENCY:-1}"

for task_id in "${TASKS[@]}"; do
  echo "== $CONFIG $task_id -> $OUT_DIR"
  harbor run \
    -t "swe-rebench/$task_id" \
    -a "$AGENT" \
    -m "$MODEL" \
    --api-key-name GEMINI_API_KEY \
    -k 1 \
    -n "$CONCURRENCY" \
    --artifact /logs/artifacts \
    --job-name "${CONFIG}_${task_id}" \
    -o "$OUT_DIR"
done
