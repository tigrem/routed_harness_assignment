#!/usr/bin/env python3
"""Summarise committed Harbor run files into the figures RESULTS.md reports.

Every number comes from a run file:
  - rewards:      <trial>/verifier/reward.txt or result.json
  - token usage:  <trial>/agent/pi.txt (message_end events) or the session JSONL
  - wall clock:   <trial>/result.json started_at/finished_at
  - switches and model mix: assistant message model ids in the same events

Cost is computed from reported tokens at the list prices in policy/policy.json.
Pi's own cost estimate is also reported for comparison.

Usage:
  python3 scripts/summarize_runs.py [--runs runs] [--json out.json]
"""
from __future__ import annotations

import argparse
import datetime as dt
import glob
import json
import os
import statistics
from pathlib import Path


def _load_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def _reward(trial: Path):
    reward_file = trial / "verifier" / "reward.txt"
    if reward_file.is_file():
        try:
            return float(reward_file.read_text().strip())
        except ValueError:
            return None
    result = _load_json(trial / "result.json") or {}
    rewards = (result.get("verifier_result") or {}).get("rewards") or {}
    value = rewards.get("reward")
    return float(value) if isinstance(value, (int, float)) else None


def _wall_seconds(trial: Path):
    result = _load_json(trial / "result.json") or {}
    start, end = result.get("started_at"), result.get("finished_at")
    if not start or not end:
        return None
    try:
        a = dt.datetime.fromisoformat(start.replace("Z", "+00:00"))
        b = dt.datetime.fromisoformat(end.replace("Z", "+00:00"))
        return round((b - a).total_seconds(), 3)
    except ValueError:
        return None


def _assistant_messages(trial: Path):
    """Yield assistant messages from pi.txt, falling back to the session log."""
    pi_txt = trial / "agent" / "pi.txt"
    if pi_txt.is_file():
        for line in pi_txt.read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                event = json.loads(line)
            except json.JSONDecodeError:
                continue
            if event.get("type") == "message_end":
                message = event.get("message") or {}
                if message.get("role") == "assistant":
                    yield message
        return

    for session in sorted(
        (trial / "agent" / "pi" / "sessions").glob("*.jsonl"),
        key=lambda p: p.stat().st_mtime_ns,
    ):
        for line in session.read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                event = json.loads(line)
            except json.JSONDecodeError:
                continue
            if event.get("type") == "message":
                message = event.get("message") or {}
                if message.get("role") == "assistant":
                    yield message


def _model_name(message: dict):
    provider, model = message.get("provider"), message.get("model")
    if provider and model:
        return f"{provider}/{model}"
    return model or "unknown"


def _price(policy: dict, model: str, key: str):
    table = policy.get(key) or {}
    if model in table:
        return float(table[model])
    input_price = (policy.get("model_prices_per_1k_input") or {}).get(model)
    if input_price is not None and key.endswith("output"):
        return float(input_price) * float(policy.get("output_price_multiplier", 5))
    default = (policy.get("model_prices_per_1k_input") or {}).get(
        policy.get("pinned_model_a")
    )
    return float(default or 0.001)


def summarise_trial(trial: Path, config: str, policy: dict):
    config_json = _load_json(trial / "config.json") or {}
    task = ((config_json.get("task") or {}).get("name") or trial.name).split("/")[-1]
    model_cli = (config_json.get("agent") or {}).get("model_name")

    calls = 0
    input_tokens = cache_read = cache_write = output_tokens = 0
    pi_cost = 0.0
    policy_cost = 0.0
    split = {"uncachedInputUsd": 0.0, "cachedInputUsd": 0.0, "cacheWriteUsd": 0.0, "outputUsd": 0.0}
    durations = []
    models = {}
    switches = 0
    previous_model = None
    errors = []

    for message in _assistant_messages(trial):
        usage = message.get("usage") or {}
        model = _model_name(message)
        calls += 1
        input_tokens += int(usage.get("input") or 0)
        cache_read += int(usage.get("cacheRead") or 0)
        cache_write += int(usage.get("cacheWrite") or 0)
        output_tokens += int(usage.get("output") or 0)
        cost = usage.get("cost") or {}
        if isinstance(cost.get("total"), (int, float)):
            pi_cost += float(cost["total"])
        if isinstance(message.get("durationMs"), (int, float)):
            durations.append(float(message["durationMs"]))

        input_rate = _price(policy, model, "model_prices_per_1k_input") / 1000
        output_rate = _price(policy, model, "model_prices_per_1k_output") / 1000
        uncached = int(usage.get("input") or 0) * input_rate
        cached = int(usage.get("cacheRead") or 0) * input_rate * float(
            policy.get("cache_read_multiplier", 0.1)
        )
        written = int(usage.get("cacheWrite") or 0) * input_rate * float(
            policy.get("cache_write_multiplier", 1.25)
        )
        output_cost = int(usage.get("output") or 0) * output_rate
        split["uncachedInputUsd"] += uncached
        split["cachedInputUsd"] += cached
        split["cacheWriteUsd"] += written
        split["outputUsd"] += output_cost
        policy_cost += uncached + cached + written + output_cost

        models[model] = models.get(model, 0) + 1
        if previous_model is not None and model != previous_model:
            switches += 1
        previous_model = model

        if message.get("errorMessage"):
            errors.append(str(message["errorMessage"])[:240])

    prompt_tokens = input_tokens + cache_read
    return {
        "config": config,
        "job": trial.parent.name,
        "trial": trial.name,
        "task": task,
        "modelCli": model_cli,
        "reward": _reward(trial),
        "passed": (_reward(trial) or 0) >= 1.0,
        "wallSec": _wall_seconds(trial),
        "calls": calls,
        "inputTokens": input_tokens,
        "cacheReadTokens": cache_read,
        "cacheWriteTokens": cache_write,
        "outputTokens": output_tokens,
        "cacheHitRate": round(cache_read / prompt_tokens, 4) if prompt_tokens else 0.0,
        "medianCallMs": round(statistics.median(durations), 1) if durations else None,
        "policyPricedUsd": round(policy_cost, 8),
        "piCostUsd": round(pi_cost, 8),
        "costSplit": {k: round(v, 8) for k, v in split.items()},
        "models": models,
        "switches": switches,
        "errors": errors,
        "exception": (_load_json(trial / "result.json") or {}).get("exception_info"),
    }


def aggregate(rows):
    passed = sum(1 for r in rows if r["passed"] and r["reward"] is not None)
    cost = sum(r["policyPricedUsd"] for r in rows)
    walls = [r["wallSec"] for r in rows if r["wallSec"] is not None]
    durations = [r["medianCallMs"] for r in rows if r["medianCallMs"] is not None]
    prompt = sum(r["inputTokens"] + r["cacheReadTokens"] for r in rows)
    cached = sum(r["cacheReadTokens"] for r in rows)
    split = {
        key: sum(r["costSplit"].get(key, 0.0) for r in rows)
        for key in ("uncachedInputUsd", "cachedInputUsd", "cacheWriteUsd", "outputUsd")
    }
    return {
        "tasks": len(rows),
        "passed": passed,
        "passRate": round(passed / len(rows), 4) if rows else None,
        "totalPolicyPricedUsd": round(cost, 8),
        "costPerPassedTaskUsd": round(cost / passed, 8) if passed else None,
        "costPerPassedSplitUsd": (
            {k: round(v / passed, 8) for k, v in split.items()} if passed else None
        ),
        "totalCostSplitUsd": {k: round(v, 8) for k, v in split.items()},
        "cacheHitRate": round(cached / prompt, 4) if prompt else 0.0,
        "medianOfMedianCallMs": round(statistics.median(durations), 1) if durations else None,
        "totalWallSec": round(sum(walls), 1) if walls else None,
        "meanWallSec": round(sum(walls) / len(walls), 1) if walls else None,
        "totalSwitches": sum(r["switches"] for r in rows),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", default="runs")
    parser.add_argument("--json", default=None)
    args = parser.parse_args()

    policy = _load_json(Path("policy/policy.json")) or {}
    configs = ["A", "B", "Best"]
    all_rows = []
    for config in configs:
        for trial in sorted(glob.glob(os.path.join(args.runs, config, "*", "*"))):
            trial_path = Path(trial)
            if not (trial_path / "agent").is_dir() or not (trial_path / "result.json").is_file():
                continue
            all_rows.append(summarise_trial(trial_path, config, policy))

    result = {
        "configs": {c: aggregate([r for r in all_rows if r["config"] == c]) for c in configs},
        "rows": all_rows,
    }

    print("| Config | Task | Passed | Input | Cached | Output | Policy cost USD | Cache hit | Median call ms | Wall s | Switches |")
    print("|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|")
    for row in all_rows:
        print(
            f"| {row['config']} | {row['task']} | {row['reward']} | {row['inputTokens']:,} | "
            f"{row['cacheReadTokens']:,} | {row['outputTokens']:,} | {row['policyPricedUsd']:.6f} | "
            f"{row['cacheHitRate']:.2%} | {row['medianCallMs'] or 'n/a'} | "
            f"{row['wallSec'] or 'n/a'} | {row['switches']} |"
        )

    print("\n| Config | Tasks | Passed | Pass rate | Cost/pass USD | Cache hit | Median call ms | Mean wall s | Switches |")
    print("|---|---:|---:|---:|---:|---:|---:|---:|---:|")
    for config in configs:
        agg = result["configs"][config]
        print(
            f"| {config} | {agg['tasks']} | {agg['passed']} | {agg['passRate']} | "
            f"{agg['costPerPassedTaskUsd'] if agg['costPerPassedTaskUsd'] is not None else 'n/a'} | "
            f"{agg['cacheHitRate']:.2%} | {agg['medianOfMedianCallMs'] or 'n/a'} | "
            f"{agg['meanWallSec'] or 'n/a'} | {agg['totalSwitches']} |"
        )

    print("\n| Config | Cost/pass: uncached in | cached in | cache write | output |")
    print("|---|---:|---:|---:|---:|")
    for config in configs:
        agg = result["configs"][config]
        split = agg["costPerPassedSplitUsd"]
        if split is None:
            print(f"| {config} | n/a | n/a | n/a | n/a |")
        else:
            print(
                f"| {config} | {split['uncachedInputUsd']:.6f} | {split['cachedInputUsd']:.6f} | "
                f"{split['cacheWriteUsd']:.6f} | {split['outputUsd']:.6f} |"
            )

    if args.json:
        Path(args.json).write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        print(f"\nWrote {args.json}")


if __name__ == "__main__":
    main()
