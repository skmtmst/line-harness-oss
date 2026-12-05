#!/usr/bin/env python3
"""Require a passing V8 post-merge guard run before staging apply in Plan A (`post-merge`).

When `V8_HEAVY_GUARD_MODE` is unset, `full`, or `affected`, heavy V8 checks already ran
on the PR itself, so this gate exits 0 immediately without calling GitHub.
When `V8_HEAVY_GUARD_MODE=post-merge`, staging `apply` requires a completed `success`
run of `.github/workflows/v8-post-merge-guard.yml` on the exact commit SHA being deployed.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys

WORKFLOW_FILE = "v8-post-merge-guard.yml"
VALID_MODES = ("full", "affected", "post-merge")


def fetch_runs(repo: str, sha: str) -> list[dict]:
    path = f"/repos/{repo}/actions/workflows/{WORKFLOW_FILE}/runs?head_sha={sha}&per_page=20"
    result = subprocess.run(
        ["gh", "api", path],
        capture_output=True,
        text=True,
        check=True,
    )
    payload = json.loads(result.stdout)
    return payload.get("workflow_runs", [])


def evaluate(
    *,
    mode_raw: str | None,
    delivery_mode: str,
    repo: str,
    sha: str,
    worker_config_replay: bool = False,
    pages_config_replay: bool = False,
    runs_fetcher=fetch_runs,
) -> tuple[bool, str]:
    mode = (mode_raw or "").strip() or "full"
    if mode not in VALID_MODES:
        return (
            False,
            f"V8_HEAVY_GUARD_MODE={mode!r} は無効です（full / affected / post-merge のいずれかを指定してください）。",
        )
    if mode != "post-merge":
        return (
            True,
            f"V8_HEAVY_GUARD_MODE={mode} のため、本線後見張りゲートは不要です（PR 必須検査で検証済み）。",
        )
    if worker_config_replay or pages_config_replay:
        return (
            True,
            "config replay のため、現在配備済み SHA の再適用として本線後見張りゲートをスキップします。",
        )
    if delivery_mode != "apply":
        return (
            True,
            f"DELIVERY_MODE={delivery_mode}（dry-run）のため、本線後見張りゲートは apply 時に適用されます。",
        )
    if not repo or not sha:
        return (
            False,
            "GH_REPO または GITHUB_SHA が未設定のため、V8 post-merge guard の合格を確認できません。",
        )

    runs = runs_fetcher(repo, sha)
    matching = [run for run in runs if run.get("head_sha") == sha]
    passed = [
        run
        for run in matching
        if run.get("status") == "completed" and run.get("conclusion") == "success"
    ]
    if passed:
        url = passed[0].get("html_url") or f"run #{passed[0].get('id')}"
        return (
            True,
            f"V8 post-merge guard が対象コミット ({sha[:10]}) で合格済みです: {url}",
        )

    in_progress = [run for run in matching if run.get("status") != "completed"]
    if in_progress:
        url = in_progress[0].get("html_url") or f"run #{in_progress[0].get('id')}"
        return (
            False,
            f"V8 post-merge guard が対象コミット ({sha[:10]}) でまだ実行中です ({url})。完了・合格後に検証配備してください。",
        )

    failed = [
        run
        for run in matching
        if run.get("status") == "completed" and run.get("conclusion") != "success"
    ]
    if failed:
        url = failed[0].get("html_url") or f"run #{failed[0].get('id')}"
        conclusion = failed[0].get("conclusion")
        return (
            False,
            f"V8 post-merge guard が対象コミット ({sha[:10]}) で不合格 ({conclusion}) です ({url})。修正して合格後に検証配備してください。",
        )

    return (
        False,
        f"対象コミット ({sha[:10]}) に対する V8 post-merge guard の実行記録がありません。先に本線後見張りの完了・合格を確認してください。",
    )


def main() -> int:
    ok, message = evaluate(
        mode_raw=os.environ.get("V8_HEAVY_GUARD_MODE", ""),
        delivery_mode=os.environ.get("DELIVERY_MODE", ""),
        repo=os.environ.get("GH_REPO", os.environ.get("GITHUB_REPOSITORY", "")),
        sha=os.environ.get("GITHUB_SHA", ""),
        worker_config_replay=os.environ.get("WORKER_CONFIG_REPLAY") == "true",
        pages_config_replay=os.environ.get("PAGES_CONFIG_REPLAY") == "true",
    )
    if ok:
        print(message)
        return 0
    print(f"::error::{message}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
