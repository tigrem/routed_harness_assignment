#!/usr/bin/env python3
"""Copy real Best-run traces into traces/ and attach the verifier outcome.

The plugin writes one JSONL record per routing decision plus a task_receipt.
Harbor's verifier runs after the agent, so the reward is attached here from
<trials>/verifier/reward.txt (or result.json): the task_receipt record gets
taskOutcome, and a final task_outcome record is appended. Every other routing
record is copied unchanged from the run directory.

Usage:
  python3 scripts/finalize_traces.py [--runs runs/Best] [--out traces]
"""
from __future__ import annotations

import argparse
import glob
import json
import re
from pathlib import Path


def sanitize(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", value)


def reward_for(trial: Path):
    reward_file = trial / "verifier" / "reward.txt"
    if reward_file.is_file():
        try:
            return float(reward_file.read_text().strip()), str(reward_file)
        except ValueError:
            pass
    result_file = trial / "result.json"
    if result_file.is_file():
        try:
            result = json.loads(result_file.read_text())
            value = ((result.get("verifier_result") or {}).get("rewards") or {}).get(
                "reward"
            )
            if isinstance(value, (int, float)):
                return float(value), str(result_file)
        except Exception:
            pass
    return None, None


def trace_sources(trial: Path):
    candidates = [
        trial / "agent" / "traces",
        trial / "artifacts" / "logs" / "artifacts" / "traces",
    ]
    for directory in candidates:
        files = sorted(directory.glob("*.jsonl")) if directory.is_dir() else []
        if files:
            return files
    return []


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", default="runs/Best")
    parser.add_argument("--out", default="traces")
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest = []

    for trial in sorted(Path(p) for p in glob.glob(f"{args.runs}/*/*")):
        if not (trial / "agent").is_dir():
            continue
        config = None
        try:
            config = json.loads((trial / "config.json").read_text())
        except Exception:
            pass
        task = (
            ((config or {}).get("task") or {}).get("name", trial.name).split("/")[-1]
        )
        reward, reward_source = reward_for(trial)
        sources = trace_sources(trial)
        if not sources:
            manifest.append(
                {
                    "task": task,
                    "trial": str(trial),
                    "trace": None,
                    "reason": "no trace files found",
                }
            )
            continue

        for index, source in enumerate(sources):
            suffix = "" if index == 0 else f"-{index + 1}"
            name = f"best-{sanitize(trial.parent.name)}-{sanitize(task)}{suffix}.jsonl"
            target = out_dir / name

            lines = []
            session_id = None
            for line in source.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                try:
                    record = json.loads(line)
                except json.JSONDecodeError:
                    continue
                session_id = session_id or record.get("sessionId")
                if reward is not None and record.get("event") == "task_receipt":
                    # The receipt is written before Harbor's verifier runs, so
                    # its taskOutcome is filled in here from the verifier output.
                    record["taskOutcome"] = reward
                    record["taskOutcomeSource"] = reward_source
                lines.append(record)

            if reward is not None:
                lines.append(
                    {
                        "event": "task_outcome",
                        "sessionId": session_id,
                        "taskOutcome": reward,
                        "task": task,
                        "rewardSource": reward_source,
                        "note": "appended by scripts/finalize_traces.py from Harbor's verifier output",
                    }
                )

            with target.open("w", encoding="utf-8") as stream:
                for record in lines:
                    stream.write(json.dumps(record) + "\n")

            manifest.append(
                {
                    "task": task,
                    "job": trial.parent.name,
                    "trial": trial.name,
                    "reward": reward,
                    "trace": str(target),
                    "source": str(source),
                    "decisions": sum(
                        1 for r in lines if r.get("event") == "routing_decision"
                    ),
                }
            )

    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Wrote {len(manifest)} trace entr{'y' if len(manifest) == 1 else 'ies'} to {out_dir}")
    for entry in manifest:
        print(" ", entry.get("task"), entry.get("reward"), entry.get("trace"))


if __name__ == "__main__":
    main()
