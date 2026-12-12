from pathlib import Path
import shlex
from harbor.agents.installed.pi import Pi
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext


class RoutedPiAgent(Pi):
    @staticmethod
    def name() -> str:
        return "routed-pi"

    async def run(
        self,
        instruction: str,
        environment: BaseEnvironment,
        context: AgentContext,
    ) -> None:
        repo_dir = Path(__file__).resolve().parent
        remote_root = "/tmp/harbor-router"
        remote_plugin = f"{remote_root}/plugin"
        remote_policy = f"{remote_root}/policy"
        remote_traces = "/logs/artifacts/traces"

        await self.exec_as_agent(
            environment,
            command=(
                f"mkdir -p {shlex.quote(remote_plugin)} "
                f"{shlex.quote(remote_policy)} "
                f"{shlex.quote(remote_traces)} "
                f"$HOME/.pi/agent/extensions && "
                f"ln -sfn {shlex.quote(remote_plugin)} $HOME/.pi/agent/extensions/router"
            ),
        )

        for fname in ("index.mjs", "engines.mjs", "router-core.mjs"):
            local_file = repo_dir / "plugin" / fname
            await self._upload_config_text(
                environment,
                content=local_file.read_text(encoding="utf-8"),
                remote_path=f"{remote_plugin}/{fname}",
                filename=fname,
            )

        policy_file = repo_dir / "policy" / "policy.json"
        await self._upload_config_text(
            environment,
            content=policy_file.read_text(encoding="utf-8"),
            remote_path=f"{remote_policy}/policy.json",
            filename="policy.json",
        )

        # Export ROUTER_REPO_ROOT and ROUTER_TRACE_DIR via environment file / shell profile
        await self.exec_as_agent(
            environment,
            command=(
                f"printf 'export ROUTER_REPO_ROOT=%s\\nexport ROUTER_TRACE_DIR=%s\\n' "
                f"{shlex.quote(remote_root)} {shlex.quote(remote_traces)} >> $HOME/.profile"
            ),
        )

        await super().run(instruction, environment, context)