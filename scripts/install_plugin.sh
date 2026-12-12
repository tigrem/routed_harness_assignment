#!/usr/bin/env bash
# Install the Copperline router into the pinned Pi version (1.10.0).
#
# Usage: bash scripts/install_plugin.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PI_VERSION="1.10.0"
PI_PACKAGE="@earendil-works/pi-coding-agent"

if ! command -v node >/dev/null 2>&1; then
  echo "node is required; install Node.js 22+ first" >&2
  exit 1
fi

installed="$(pi --version 2>/dev/null | tail -n 1 | tr -d '[:space:]' || true)"
if [ "$installed" != "$PI_VERSION" ]; then
  npm install -g --ignore-scripts "${PI_PACKAGE}@${PI_VERSION}"
fi

mkdir -p "$HOME/.pi/agent/extensions"
ln -sfn "$REPO_ROOT/plugin" "$HOME/.pi/agent/extensions/router"

python3 - "$HOME/.pi/agent/settings.json" <<'PY'
import json, pathlib, sys
path = pathlib.Path(sys.argv[1])
settings = {}
if path.exists():
    try:
        settings = json.loads(path.read_text())
    except Exception:
        settings = {}
settings["retry"] = {
    "enabled": True,
    "maxRetries": 3,
    "baseDelayMs": 2000,
    "maxAgentDelayMs": 60000,
    "provider": {"maxRetries": 0, "maxRetryDelayMs": 60000},
}
path.write_text(json.dumps(settings, indent=2) + "\n")
PY

pi --version
echo "Installed router at $HOME/.pi/agent/extensions/router"
