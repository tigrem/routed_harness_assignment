from __future__ import annotations

import asyncio
import base64
import json
import os
import random
import re
import shlex
from pathlib import Path

from harbor.agents.installed.pi import Pi
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext

PINNED_PI_VERSION = "1.10.0"
ROUTER_PLUGIN_FILES = (
    "index.mjs",
    "engines.mjs",
    "router-core.mjs",
    "retry.mjs",
    "package.json",
)
TRACE_MARKER = "___ROUTER_TRACE_FILE___"

# Explicit, conservative retry settings. Pi retries transient 5xx failures at
# the agent level; provider-level retries stay off so Pi classifies quota and
# usage-limit errors itself instead of sleeping for hours.
PI_SETTINGS = {
    "retry": {
        "enabled": True,
        "maxRetries": 3,
        "baseDelayMs": 2000,
        "maxAgentDelayMs": 60000,
        "provider": {
            "maxRetries": 0,
            "maxRetryDelayMs": 60000,
        },
    }
}

QUOTA_PATTERN = re.compile(
    r"per\s+day|per\s+month|daily|monthly|insufficient_quota|"
    r"exceeded\s+your\s+current\s+quota|billing|resource_exhausted",
    re.IGNORECASE,
)


def _duration_ms(text: str) -> int | None:
    match = re.search(r"retry in\s+([0-9hms.]+)", text, re.IGNORECASE)
    if not match:
        match = re.search(r'"retryDelay"\s*:\s*"([^"]+)"', text)
    if not match:
        return None
    value = match.group(1).strip()
    parsed = re.fullmatch(
        r"(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?",
        value,
        re.IGNORECASE,
    )
    if not parsed or not any(parsed.groups()):
        return None
    hours, minutes, seconds = (float(part or 0) for part in parsed.groups())
    return int((hours * 3600 + minutes * 60 + seconds) * 1000)


def _status_from_text(text: str) -> int | None:
    for pattern in (r'"code"\s*:\s*(\d{3})', r"\bHTTP\s+(\d{3})\b"):
        match = re.search(pattern, text)
        if match:
            return int(match.group(1))
    return None


class RoutedPiAgent(Pi):
    """Pi adapter that installs the Copperline router extension and pins Pi."""

    def __init__(self, *args, **kwargs):
        kwargs.setdefault("version", PINNED_PI_VERSION)
        super().__init__(*args, **kwargs)
        if not self._version:
            self._version = PINNED_PI_VERSION

    @staticmethod
    def name() -> str:
        return "routed-pi"

    async def _write_pi_settings(self, environment: BaseEnvironment) -> None:
        content = json.dumps(PI_SETTINGS, indent=2) + "\n"
        for remote_dir in ("$HOME/.pi/agent", "/tmp/harbor-pi-agent"):
            await self.exec_as_agent(
                environment,
                command=(
                    f"mkdir -p {remote_dir} {remote_dir}/extensions && "
                    f"chmod 700 {remote_dir}"
                ),
            )
            await self._upload_config_text(
                environment,
                content=content,
                remote_path=f"{remote_dir}/settings.json",
                filename="settings.json",
            )

    async def _install_router_extension(
        self,
        environment: BaseEnvironment,
        remote_plugin: str,
        remote_policy: str,
    ) -> None:
        await self.exec_as_agent(
            environment,
            command=(
                f"mkdir -p {shlex.quote(remote_plugin)} "
                f"{shlex.quote(remote_policy)} "
                f"$HOME/.pi/agent/extensions "
                f"/tmp/harbor-pi-agent/extensions && "
                f"ln -sfn {shlex.quote(remote_plugin)} "
                f"$HOME/.pi/agent/extensions/router && "
                f"ln -sfn {shlex.quote(remote_plugin)} "
                f"/tmp/harbor-pi-agent/extensions/router"
            ),
        )

        for fname in ROUTER_PLUGIN_FILES:
            local_file = Path(__file__).resolve().parent / "plugin" / fname
            await self._upload_config_text(
                environment,
                content=local_file.read_text(encoding="utf-8"),
                remote_path=f"{remote_plugin}/{fname}",
                filename=fname,
            )

        policy_file = Path(__file__).resolve().parent / "policy" / "policy.json"
        await self._upload_config_text(
            environment,
            content=policy_file.read_text(encoding="utf-8"),
            remote_path=f"{remote_policy}/policy.json",
            filename="policy.json",
        )

        diagnostic = {
            "piVersion": self._version or PINNED_PI_VERSION,
            "pluginDir": remote_plugin,
            "policyPath": f"{remote_policy}/policy.json",
            "pluginFiles": list(ROUTER_PLUGIN_FILES),
            "traceDirs": [
                "/logs/artifacts/traces",
                f"{remote_plugin.rsplit('/', 1)[0]}/traces",
                "/tmp/router-traces",
            ],
            "settings": PI_SETTINGS,
        }
        await self._upload_config_text(
            environment,
            content=json.dumps(diagnostic, indent=2) + "\n",
            remote_path=f"{remote_plugin.rsplit('/', 1)[0]}/router_install.json",
            filename="router_install.json",
        )

    async def _collect_traces(self, environment: BaseEnvironment) -> int:
        """Copy router JSONL traces out of the sandbox into the agent log dir."""
        directories = [
            "/logs/artifacts/traces",
            "/tmp/harbor-router/traces",
            "/tmp/router-traces",
        ]
        command = (
            'for d in '
            + " ".join(shlex.quote(d) for d in directories)
            + '; do [ -d "$d" ] || continue; '
            'for f in "$d"/*.jsonl; do [ -f "$f" ] || continue; '
            f"printf '%s%s\\n' {shlex.quote(TRACE_MARKER)} \"$f\"; "
            "base64 \"$f\" | tr -d '\\n'; printf '\\n'; done; done"
        )
        try:
            result = await self.exec_as_agent(environment, command=command, timeout_sec=60)
        except Exception as exc:
            self.logger.warning("router trace collection failed: %s", exc)
            return 0

        text = getattr(result, "stdout", "") or ""
        lines = text.splitlines()
        out_dir = self.logs_dir / "traces"
        count = 0
        index = 0
        while index < len(lines):
            line = lines[index]
            if line.startswith(TRACE_MARKER):
                remote_path = line[len(TRACE_MARKER) :].strip()
                payload = lines[index + 1] if index + 1 < len(lines) else ""
                try:
                    data = base64.b64decode(payload)
                except Exception:
                    data = b""
                if data:
                    out_dir.mkdir(parents=True, exist_ok=True)
                    basename = os.path.basename(remote_path) or f"trace-{count}.jsonl"
                    (out_dir / basename).write_bytes(data)
                    count += 1
                index += 2
                continue
            index += 1

        summary = {
            "traces_collected": count,
            "searched": directories,
            "local_dir": str(out_dir),
        }
        try:
            self.logs_dir.mkdir(parents=True, exist_ok=True)
            (self.logs_dir / "router_traces.json").write_text(
                json.dumps(summary, indent=2) + "\n", encoding="utf-8"
            )
        except OSError:
            pass
        if count == 0:
            self.logger.warning("router produced no JSONL traces in %s", directories)
        return count

    async def _classify_terminal_failure(
        self, environment: BaseEnvironment
    ) -> dict | None:
        log_path = f"{self.environment_logs_dir}/pi.txt"
        try:
            result = await self.exec_as_agent(
                environment,
                command=f"cat {shlex.quote(log_path)} 2>/dev/null || true",
                timeout_sec=30,
            )
        except Exception:
            result = None
        text = getattr(result, "stdout", "") or ""
        if not text:
            return None

        last_error = ""
        last_usage: dict = {}
        saw_edit = False
        assistant_turns = 0

        for line in text.splitlines():
            try:
                event = json.loads(line)
            except json.JSONDecodeError:
                continue
            if event.get("type") != "message_end":
                continue
            message = event.get("message") or {}
            if message.get("role") != "assistant":
                continue
            assistant_turns += 1
            for block in message.get("content") or []:
                if (
                    isinstance(block, dict)
                    and block.get("type") == "toolCall"
                    and block.get("name") in {"edit", "write"}
                ):
                    saw_edit = True
            if message.get("usage"):
                last_usage = message["usage"]
            if message.get("stopReason") == "error" or message.get("errorMessage"):
                last_error = str(message.get("errorMessage") or "")

        status = _status_from_text(last_error)
        retry_after_ms = _duration_ms(last_error)
        quota = bool(QUOTA_PATTERN.search(last_error))
        usage_total = sum(
            int(last_usage.get(key) or 0)
            for key in ("input", "output", "cacheRead", "cacheWrite")
        )

        classification = "ok"
        safe_to_rerun = False
        if status == 429 and (quota or (retry_after_ms or 0) > 5 * 60 * 1000):
            classification = "quota_exhausted"
        elif status == 429:
            classification = "rate_limited"
        elif status == 503 and usage_total == 0 and not saw_edit:
            classification = "transient_503_zero_tokens"
            safe_to_rerun = True
        elif status == 503:
            classification = "transient_503_partial"
        elif status is not None and status >= 500:
            classification = "provider_server_error"

        diagnostic = {
            "classification": classification,
            "status": status,
            "retryAfterMs": retry_after_ms,
            "quotaExhausted": quota,
            "assistantTurns": assistant_turns,
            "usage": last_usage,
            "sawEdit": saw_edit,
            "safeToRerun": safe_to_rerun,
            "piLogPath": log_path,
        }

        try:
            self.logs_dir.mkdir(parents=True, exist_ok=True)
            (self.logs_dir / "router_retry.json").write_text(
                json.dumps(diagnostic, indent=2) + "\n", encoding="utf-8"
            )
        except OSError:
            pass

        try:
            await self._upload_config_text(
                environment,
                content=json.dumps(diagnostic, indent=2) + "\n",
                remote_path=f"{self.environment_logs_dir}/router_retry.json",
                filename="router_retry.json",
            )
        except Exception:
            pass

        return diagnostic

    async def run(
        self,
        instruction: str,
        environment: BaseEnvironment,
        context: AgentContext,
    ) -> None:
        remote_root = "/tmp/harbor-router"
        remote_plugin = f"{remote_root}/plugin"
        remote_policy = f"{remote_root}/policy"

        await self._install_router_extension(environment, remote_plugin, remote_policy)
        await self._write_pi_settings(environment)

        # Default is zero: a whole-task rerun can duplicate spend and work.
        # Set ROUTER_ZERO_TOKEN_503_RERUNS=1 only for a clean zero-token 503.
        try:
            max_reruns = max(
                0, min(2, int(os.environ.get("ROUTER_ZERO_TOKEN_503_RERUNS", "0")))
            )
        except ValueError:
            max_reruns = 0

        for attempt in range(max_reruns + 1):
            await super().run(instruction, environment, context)
            diagnostic = await self._classify_terminal_failure(environment)
            await self._collect_traces(environment)
            if (
                not diagnostic
                or not diagnostic.get("safeToRerun")
                or attempt >= max_reruns
            ):
                break

            # Preserve the failed attempt's log before Pi overwrites it.
            await self.exec_as_agent(
                environment,
                command=(
                    f"cp {shlex.quote(f'{self.environment_logs_dir}/pi.txt')} "
                    f"{shlex.quote(f'{self.environment_logs_dir}/pi.attempt{attempt + 1}.txt')} "
                    "2>/dev/null || true"
                ),
            )
            await asyncio.sleep(5 * (2**attempt) + random.uniform(0, 2))
