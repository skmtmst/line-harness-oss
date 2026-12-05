#!/usr/bin/env python3
"""Require a real passing V8 behavior guard run before staging apply.

Regardless of the current `V8_HEAVY_GUARD_MODE` repository variable, staging
`apply` (except config replay) must prove via GitHub API that a full V8
behavior guard job actually ran and passed (`status == 'completed'`,
`conclusion == 'success'`, and required full-run steps succeeded):

1. Check `.github/workflows/v8-post-merge-guard.yml` on the target commit SHA
   for the `V8 behavior guard (post-merge)` job ONLY. Failures in
   `V8 screen guard post-merge (...)` are report-only and do NOT block deploy.
   If the post-merge behavior guard job is in progress, failed, cancelled, or
   otherwise unsuccessful (excluding `skipped`), stop immediately.
2. Only when the post-merge behavior guard job did not run or was `skipped`
   (for example under the default `full` mode), verify via GitHub API that the
   merged PR for the target commit actually ran and passed the full
   `V8 behavior guard` job in `.github/workflows/required-pr-gate.yml`
   (including its full-suite steps, so `skipped` or `targeted` PR runs never
   satisfy this check even if `V8_HEAVY_GUARD_MODE` was changed later).
3. If the target commit itself touched no UI-guarded paths (e.g. docs/.github/
   worker-only PR under default `full` mode), apply the same proof to the
   latest commit in history that modified any UI-guarded path.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

POST_MERGE_WORKFLOW = "v8-post-merge-guard.yml"
POST_MERGE_BEHAVIOR_JOB = "V8 behavior guard (post-merge)"
PR_GATE_WORKFLOW = "required-pr-gate.yml"
PR_GATE_BEHAVIOR_JOB = "V8 behavior guard"

REQUIRED_FULL_BEHAVIOR_STEPS: tuple[str, ...] = (
    "No permission copy flashes during navigation",
    "Behavior and mixed V8 browser fixtures",
    "List row rules",
)

UI_GUARD_PATHS: tuple[str, ...] = (
    "apps/web/",
    "packages/shared/",
    "scripts/visual-qa/",
    "pnpm-lock.yaml",
)


def _gh_api_json(path: str, *, allow_not_found: bool = False):
    result = subprocess.run(
        ["gh", "api", path],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        if allow_not_found and "HTTP 404" in result.stderr:
            return None
        raise subprocess.CalledProcessError(
            result.returncode,
            result.args,
            output=result.stdout,
            stderr=result.stderr,
        )
    return json.loads(result.stdout)


def fetch_workflow_runs(
    repo: str, workflow_file: str, sha: str, event: str | None = None
) -> list[dict]:
    query = f"head_sha={sha}&per_page=20"
    if event:
        query += f"&event={event}"
    payload = _gh_api_json(
        f"/repos/{repo}/actions/workflows/{workflow_file}/runs?{query}",
        allow_not_found=True,
    )
    if not isinstance(payload, dict):
        return []
    return payload.get("workflow_runs", [])


def fetch_run_jobs(repo: str, run_id: int) -> list[dict]:
    payload = _gh_api_json(f"/repos/{repo}/actions/runs/{int(run_id)}/jobs?per_page=100")
    return payload.get("jobs", [])


def fetch_commit_pulls(repo: str, sha: str) -> list[dict]:
    payload = _gh_api_json(f"/repos/{repo}/commits/{sha}/pulls")
    return payload if isinstance(payload, list) else []


def resolve_latest_ui_sha(root: str | Path | None, sha: str) -> str | None:
    if not root or not sha:
        return None
    result = subprocess.run(
        ["git", "-C", str(root), "log", "-n", "1", "--format=%H", sha, "--", *UI_GUARD_PATHS],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        return None
    resolved = result.stdout.strip()
    return resolved or None


def job_ran_and_passed_full_behavior(job: dict) -> bool:
    if job.get("status") != "completed" or job.get("conclusion") != "success":
        return False
    steps = job.get("steps")
    if not isinstance(steps, list) or not steps:
        return False
    by_name = {
        step.get("name"): step
        for step in steps
        if isinstance(step, dict) and step.get("name")
    }
    for required_step in REQUIRED_FULL_BEHAVIOR_STEPS:
        step = by_name.get(required_step)
        if not step:
            return False
        if step.get("status") != "completed" or step.get("conclusion") != "success":
            return False
    return True


def _job_url(job: dict, run: dict) -> str:
    return (
        job.get("html_url")
        or run.get("html_url")
        or f"run #{run.get('id')} / job #{job.get('id')}"
    )


def inspect_post_merge_behavior_job(
    *,
    repo: str,
    sha: str,
    runs_fetcher=fetch_workflow_runs,
    jobs_fetcher=fetch_run_jobs,
) -> tuple[str, str]:
    """Inspect ONLY the `V8 behavior guard (post-merge)` job for `sha`.

    Returns (state, detail) where state is one of:
      'passed', 'in_progress', 'failed', 'skipped', 'missing'.
    """
    runs = runs_fetcher(repo, POST_MERGE_WORKFLOW, sha, None)
    matching_runs = [run for run in runs if run.get("head_sha") == sha]
    if not matching_runs:
        return ("missing", "")

    behavior_jobs: list[tuple[dict, dict]] = []
    for run in matching_runs:
        run_id = run.get("id")
        if run_id is None:
            continue
        jobs = jobs_fetcher(repo, int(run_id))
        for job in jobs:
            if job.get("name") == POST_MERGE_BEHAVIOR_JOB:
                behavior_jobs.append((run, job))

    if not behavior_jobs:
        if any(run.get("status") != "completed" for run in matching_runs):
            url = matching_runs[0].get("html_url") or f"run #{matching_runs[0].get('id')}"
            return ("in_progress", url)
        return ("missing", "")

    for run, job in behavior_jobs:
        if job_ran_and_passed_full_behavior(job):
            return ("passed", _job_url(job, run))

    for run, job in behavior_jobs:
        if job.get("status") != "completed":
            return ("in_progress", _job_url(job, run))

    for run, job in behavior_jobs:
        conclusion = job.get("conclusion")
        if conclusion != "skipped":
            label = conclusion or "incomplete"
            if conclusion == "success":
                label = "required_steps_skipped"
            return ("failed", f"{label} ({_job_url(job, run)})")

    run, job = behavior_jobs[0]
    return ("skipped", _job_url(job, run))


def inspect_pr_full_behavior_job(
    *,
    repo: str,
    commit_sha: str,
    pulls_fetcher=fetch_commit_pulls,
    runs_fetcher=fetch_workflow_runs,
    jobs_fetcher=fetch_run_jobs,
) -> tuple[bool, str]:
    """Verify whether the merged PR that produced `commit_sha` passed a full PR behavior guard."""
    pulls = pulls_fetcher(repo, commit_sha)
    merged_prs = [
        pr
        for pr in pulls
        if pr.get("merged_at")
        and pr.get("base", {}).get("ref") == "codex/development"
        and pr.get("merge_commit_sha") == commit_sha
        and pr.get("head", {}).get("sha")
    ]
    if not merged_prs:
        return (False, "対象コミットに対応する codex/development 宛てマージ済み PR が確認できません。")

    for pr in merged_prs:
        pr_head_sha = pr["head"]["sha"]
        runs = runs_fetcher(repo, PR_GATE_WORKFLOW, pr_head_sha, "pull_request")
        for run in runs:
            if run.get("head_sha") != pr_head_sha or run.get("id") is None:
                continue
            jobs = jobs_fetcher(repo, int(run["id"]))
            for job in jobs:
                if job.get("name") == PR_GATE_BEHAVIOR_JOB and job_ran_and_passed_full_behavior(
                    job
                ):
                    return (True, f"PR #{pr.get('number')} ({_job_url(job, run)})")

    pr_numbers = ", ".join(f"#{pr.get('number')}" for pr in merged_prs)
    return (
        False,
        f"PR {pr_numbers} でフル実行の V8 behavior guard 合格が確認できません（skipped / targeted / 未合格）。",
    )


def _evaluate_commit(
    *,
    repo: str,
    sha: str,
    label: str,
    runs_fetcher,
    jobs_fetcher,
    pulls_fetcher,
) -> tuple[str, str]:
    """Return (verdict, message) where verdict is 'passed', 'blocked', or 'unproven'."""
    state, detail = inspect_post_merge_behavior_job(
        repo=repo,
        sha=sha,
        runs_fetcher=runs_fetcher,
        jobs_fetcher=jobs_fetcher,
    )
    if state == "passed":
        return (
            "passed",
            f"V8 behavior guard (post-merge) が{label} ({sha[:10]}) で合格済みです（V8 screen guard は報告扱い）: {detail}",
        )
    if state == "in_progress":
        return (
            "blocked",
            f"V8 behavior guard (post-merge) が{label} ({sha[:10]}) でまだ実行中です ({detail})。完了・合格後に検証配備してください。",
        )
    if state == "failed":
        return (
            "blocked",
            f"V8 behavior guard (post-merge) が{label} ({sha[:10]}) で不合格です ({detail})。修正して合格後に検証配備してください。",
        )

    pr_ok, pr_detail = inspect_pr_full_behavior_job(
        repo=repo,
        commit_sha=sha,
        pulls_fetcher=pulls_fetcher,
        runs_fetcher=runs_fetcher,
        jobs_fetcher=jobs_fetcher,
    )
    if pr_ok:
        return (
            "passed",
            f"{label} ({sha[:10]}) はマージ前 PR のフル V8 behavior guard で合格済みです: {pr_detail}",
        )

    status_label = "スキップ" if state == "skipped" else "未実行"
    return (
        "unproven",
        f"{label} ({sha[:10]}) の V8 behavior guard (post-merge) は{status_label}であり、{pr_detail}",
    )


def evaluate(
    *,
    delivery_mode: str,
    repo: str,
    sha: str,
    worker_config_replay: bool = False,
    pages_config_replay: bool = False,
    repo_root: str | Path | None = None,
    runs_fetcher=fetch_workflow_runs,
    jobs_fetcher=fetch_run_jobs,
    pulls_fetcher=fetch_commit_pulls,
    latest_ui_sha_resolver=resolve_latest_ui_sha,
) -> tuple[bool, str]:
    if worker_config_replay or pages_config_replay:
        return (
            True,
            "config replay のため、現在配備済み SHA の再適用として V8 behavior guard ゲートをスキップします。",
        )
    if delivery_mode != "apply":
        return (
            True,
            f"DELIVERY_MODE={delivery_mode}（dry-run）のため、V8 behavior guard ゲートは apply 時に適用されます。",
        )
    if not repo or not sha:
        return (
            False,
            "GH_REPO または GITHUB_SHA が未設定のため、V8 behavior guard の合格を確認できません。",
        )

    verdict, message = _evaluate_commit(
        repo=repo,
        sha=sha,
        label="対象コミット",
        runs_fetcher=runs_fetcher,
        jobs_fetcher=jobs_fetcher,
        pulls_fetcher=pulls_fetcher,
    )
    if verdict == "passed":
        return (True, message)
    if verdict == "blocked":
        return (False, message)

    latest_ui_sha = latest_ui_sha_resolver(repo_root, sha) if latest_ui_sha_resolver else None
    if latest_ui_sha and latest_ui_sha != sha:
        ui_verdict, ui_message = _evaluate_commit(
            repo=repo,
            sha=latest_ui_sha,
            label="直近の UI 変更コミット",
            runs_fetcher=runs_fetcher,
            jobs_fetcher=jobs_fetcher,
            pulls_fetcher=pulls_fetcher,
        )
        if ui_verdict == "passed":
            return (
                True,
                f"対象コミット ({sha[:10]}) 自体は UI 非変更であり、{ui_message}",
            )
        return (False, ui_message)

    return (False, message)


def main() -> int:
    ok, message = evaluate(
        delivery_mode=os.environ.get("DELIVERY_MODE", ""),
        repo=os.environ.get("GH_REPO", os.environ.get("GITHUB_REPOSITORY", "")),
        sha=os.environ.get("GITHUB_SHA", ""),
        worker_config_replay=os.environ.get("WORKER_CONFIG_REPLAY") == "true",
        pages_config_replay=os.environ.get("PAGES_CONFIG_REPLAY") == "true",
        repo_root=os.environ.get("GITHUB_WORKSPACE", "."),
    )
    if ok:
        print(message)
        return 0
    print(f"::error::{message}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
