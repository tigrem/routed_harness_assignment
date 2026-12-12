#!/usr/bin/env python3
"""Validate the Best decision traces against the fields the brief requires.

For every routing_decision record that was executed by an engine (not the
initial CLI pin) check that it carries: the engine's inputs and output, the
policy rule that fired, the stay and switch estimates, and the reported usage.
Also check that each trace file ends with a receipt carrying the task outcome.

Usage:
  python3 scripts/check_traces.py [--traces traces]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

REQUIRED_POLICY = ("chosenModel", "ruleFired", "stayCostEst", "switchCostEst", "estPrefixTokens")


def check_file(path: Path) -> list[str]:
    problems = []
    records = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            record = json.loads(line)
        except json.JSONDecodeError as exc:
            problems.append(f"line {number}: invalid JSON ({exc})")
            continue
        records.append(record)

        if record.get("event") != "routing_decision":
            continue
        if record.get("engine") == "initial_pin":
            continue
        label = f"decision {record.get('decisionIndex')}"
        if not record.get("engineInputs"):
            problems.append(f"{label}: missing engineInputs")
        if not record.get("engineOutput"):
            problems.append(f"{label}: missing engineOutput")
        policy = record.get("policyDecision") or {}
        for key in REQUIRED_POLICY:
            if policy.get(key) is None:
                problems.append(f"{label}: missing policyDecision.{key}")
        if record.get("executed") and not record.get("reportedUsage"):
            problems.append(f"{label}: executed without reportedUsage")

    receipts = [r for r in records if r.get("event") == "task_receipt"]
    if not receipts:
        problems.append("no task_receipt record")
    elif receipts[-1].get("taskOutcome") is None:
        problems.append("task_receipt has no taskOutcome (run finalize_traces.py)")
    if not any(r.get("event") == "task_outcome" for r in records):
        problems.append("no task_outcome record")
    return problems


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--traces", default="traces")
    args = parser.parse_args()

    files = sorted(Path(args.traces).glob("*.jsonl"))
    if not files:
        print(f"no JSONL traces in {args.traces}", file=sys.stderr)
        return 1

    failed = 0
    for path in files:
        problems = check_file(path)
        if problems:
            failed += 1
            print(f"FAIL {path}")
            for problem in problems:
                print(f"  - {problem}")
        else:
            print(f"ok   {path}")
    print(f"\n{len(files) - failed}/{len(files)} trace files valid")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
