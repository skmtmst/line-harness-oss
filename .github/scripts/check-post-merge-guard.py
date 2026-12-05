#!/usr/bin/env python3
"""Require a real passing V8 behavior guard run on the target SHA before staging apply.

Behavior by `V8_HEAVY_GUARD_MODE`:
- Unset or `full` (default): keeps the exact existing staging deploy behavior without
  blocking (PRs already run the full `V8 behavior guard` in `required-pr-gate.yml`).
- `post-merge` (and `affected`): staging `apply` (except config replay) MUST prove via
  GitHub API that `.github/workflows/v8-post-merge-guard.yml` ran on the EXACT target
  commit SHA and that the latest attempt (considering `run_started_at`/`created_at`,
  run `id`, and `run_attempt`) of the `V8 behavior guard (post-merge)` job ONLY has:
  - jobs fetched from `/actions/runs/{run_id}/attempts/{run_attempt}/jobs`
  - job `run_attempt` strictly equal to the latest run's `run_attempt` (fail closed if
    missing, invalid, or mismatched with an older attempt's job)
  - `status == 'completed'`
  - `conclusion == 'success'`
  - all required full-suite behavior steps `completed` + `success`
  Never substitutes a passing run from another SHA (such as a pre-merge PR head SHA or
  an earlier UI commit SHA) or a job from a different attempt of the same run. Missing,
  `skipped`, `in_progress`/`queued`, attempt-mismatched, or failed latest attempts block
  staging apply. Failures in `V8 screen guard post-merge (...)` remain report-only and
  do NOT block deploy.
- Any other value: fail closed.
"""
from __future__ import annotations

from datetime import datetime, timezone
import inspect
import json
import os
import subprocess
import sys

POST_MERGE_WORKFLOW = "v8-post-merge-guard.yml"
POST_MERGE_BEHAVIOR_JOB = "V8 behavior guard (post-merge)"
VALID_MODES: tuple[str, ...] = ("full", "affected", "post-merge")

REQUIRED_FULL_BEHAVIOR_STEPS: tuple[str, ...] = (
    "No permission copy flashes during navigation",
    "Behavior and mixed V8 browser fixtures",
    "List row rules",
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
    query = f"head_sha={sha}&per_page=100"
    if event:
        query += f"&event={event}"
    payload = _gh_api_json(
        f"/repos/{repo}/actions/workflows/{workflow_file}/runs?{query}",
        allow_not_found=True,
    )
    if not isinstance(payload, dict):
        return []
    return payload.get("workflow_runs", [])


def _parse_positive_int(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value >= 1 else None
    if isinstance(value, str) and value.strip().isdigit():
        parsed = int(value.strip())
        return parsed if parsed >= 1 else None
    return None


def _format_attempt_label(value: object) -> str:
    parsed = _parse_positive_int(value)
    return f"#{parsed}" if parsed is not None else "#unknown"


def fetch_run_jobs(
    repo: str, run_id: int, run_attempt: int | None = None
) -> list[dict]:
    parsed_run_id = _parse_positive_int(run_id)
    if parsed_run_id is None:
        raise ValueError(f"Invalid run_id: {run_id!r}")
    if run_attempt is not None:
        parsed_attempt = _parse_positive_int(run_attempt)
        if parsed_attempt is None:
            raise ValueError(f"Invalid run_attempt: {run_attempt!r}")
        path = (
            f"/repos/{repo}/actions/runs/{parsed_run_id}/attempts/"
            f"{parsed_attempt}/jobs?per_page=100"
        )
    else:
        path = f"/repos/{repo}/actions/runs/{parsed_run_id}/jobs?filter=latest&per_page=100"
    payload = _gh_api_json(path)
    if not isinstance(payload, dict):
        return []
    return payload.get("jobs", [])


def _call_jobs_fetcher(
    jobs_fetcher, repo: str, run_id: int, run_attempt: int
) -> list[dict]:
    try:
        sig = inspect.signature(jobs_fetcher)
        params = list(sig.parameters.values())
    except (TypeError, ValueError):
        return jobs_fetcher(repo, run_id, run_attempt)

    if any(
        p.name == "run_attempt"
        and p.kind
        in (
            inspect.Parameter.POSITIONAL_OR_KEYWORD,
            inspect.Parameter.KEYWORD_ONLY,
        )
        for p in params
    ):
        return jobs_fetcher(repo, run_id, run_attempt=run_attempt)

    required_positional = [
        p
        for p in params
        if p.kind
        in (
            inspect.Parameter.POSITIONAL_ONLY,
            inspect.Parameter.POSITIONAL_OR_KEYWORD,
        )
        and p.default is inspect.Parameter.empty
    ]
    if len(required_positional) >= 3:
        return jobs_fetcher(repo, run_id, run_attempt)

    return jobs_fetcher(repo, run_id)


def _parse_timestamp(value: object) -> float:
    if not isinstance(value, str) or not value.strip():
        return 0.0
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return 0.0
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.timestamp()


def _run_sort_key(run: dict) -> tuple[float, int, int]:
    """Order workflow runs on the same SHA from oldest attempt to newest attempt."""
    ts = _parse_timestamp(run.get("run_started_at")) or _parse_timestamp(run.get("created_at"))
    return (
        ts,
        _parse_positive_int(run.get("id")) or 0,
        _parse_positive_int(run.get("run_attempt")) or 0,
    )


def _job_sort_key(job: dict) -> tuple[int, float, int]:
    """Order job attempts within a run from oldest attempt to newest attempt."""
    ts = _parse_timestamp(job.get("started_at")) or _parse_timestamp(job.get("created_at"))
    return (
        _parse_positive_int(job.get("run_attempt")) or 0,
        ts,
        _parse_positive_int(job.get("id")) or 0,
    )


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


def _attempt_detail(run: dict, job: dict | None = None) -> str:
    run_id = run.get("id")
    attempt = (
        _parse_positive_int(job.get("run_attempt")) if job else None
    ) or _parse_positive_int(run.get("run_attempt"))
    attempt_label = f"#{attempt}" if attempt is not None else "#unknown"
    url = (
        (job.get("html_url") if job else None)
        or run.get("html_url")
        or (f"run #{run_id}" if run_id is not None else "run #unknown")
    )
    if run_id is not None:
        return f"run #{run_id} attempt {attempt_label} ({url})"
    return f"attempt {attempt_label} ({url})"


def inspect_post_merge_behavior_job(
    *,
    repo: str,
    sha: str,
    runs_fetcher=fetch_workflow_runs,
    jobs_fetcher=fetch_run_jobs,
) -> tuple[str, str]:
    """Inspect ONLY the latest attempt of `V8 behavior guard (post-merge)` on `sha`.

    Returns (state, detail) where state is one of:
      'passed', 'in_progress', 'failed', 'skipped', 'missing'.
    """
    runs = runs_fetcher(repo, POST_MERGE_WORKFLOW, sha, None)
    matching_runs = [
        run for run in runs if isinstance(run, dict) and run.get("head_sha") == sha
    ]
    if not matching_runs:
        return ("missing", "")

    latest_run = max(matching_runs, key=_run_sort_key)
    expected_attempt = _parse_positive_int(latest_run.get("run_attempt"))
    if expected_attempt is None:
        return ("failed", f"invalid_run_attempt / {_attempt_detail(latest_run)}")

    latest_run_id = _parse_positive_int(latest_run.get("id"))
    if latest_run_id is None:
        if latest_run.get("status") != "completed":
            return ("in_progress", _attempt_detail(latest_run))
        return ("missing", _attempt_detail(latest_run))

    jobs = _call_jobs_fetcher(jobs_fetcher, repo, latest_run_id, expected_attempt)
    behavior_jobs = [
        job
        for job in jobs
        if isinstance(job, dict)
        and job.get("name") == POST_MERGE_BEHAVIOR_JOB
        and (
            job.get("run_id") is None
            or _parse_positive_int(job.get("run_id")) == latest_run_id
        )
    ]
    matching_attempt_jobs = [
        job
        for job in behavior_jobs
        if _parse_positive_int(job.get("run_attempt")) == expected_attempt
    ]
    if not matching_attempt_jobs:
        detail = _attempt_detail(latest_run)
        if behavior_jobs:
            observed = sorted(
                {_format_attempt_label(job.get("run_attempt")) for job in behavior_jobs}
            )
            detail = (
                f"{detail} / attempt_mismatch "
                f"(expected #{expected_attempt}, found {', '.join(observed)})"
            )
        if latest_run.get("status") != "completed":
            return ("in_progress", detail)
        return ("missing", detail)

    latest_job = max(matching_attempt_jobs, key=_job_sort_key)
    detail = _attempt_detail(latest_run, latest_job)

    if latest_job.get("status") != "completed":
        return ("in_progress", detail)

    conclusion = latest_job.get("conclusion")
    if conclusion == "skipped":
        return ("skipped", detail)

    if job_ran_and_passed_full_behavior(latest_job):
        return ("passed", detail)

    label = conclusion or "incomplete"
    if conclusion == "success":
        label = "required_steps_skipped"
    return ("failed", f"{label} / {detail}")


def evaluate(
    *,
    mode_raw: str | None = None,
    delivery_mode: str,
    repo: str,
    sha: str,
    worker_config_replay: bool = False,
    pages_config_replay: bool = False,
    runs_fetcher=fetch_workflow_runs,
    jobs_fetcher=fetch_run_jobs,
) -> tuple[bool, str]:
    mode = (mode_raw or "").strip() or "full"
    if mode not in VALID_MODES:
        return (
            False,
            f"V8_HEAVY_GUARD_MODE={mode!r} は無効です（full / affected / post-merge のいずれかを指定してください）。",
        )
    if mode == "full":
        return (
            True,
            "V8_HEAVY_GUARD_MODE=full（既定）のため、post-merge 専用の配備前関門は適用せず従来どおり配備を進めます（PR 必須検査で全件検証済み）。",
        )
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

    state, detail = inspect_post_merge_behavior_job(
        repo=repo,
        sha=sha,
        runs_fetcher=runs_fetcher,
        jobs_fetcher=jobs_fetcher,
    )
    if state == "passed":
        return (
            True,
            f"V8 behavior guard (post-merge) が対象コミット ({sha[:10]}) の最新試行で合格済みです（V8 screen guard は報告扱い）: {detail}",
        )
    if state == "in_progress":
        return (
            False,
            f"V8 behavior guard (post-merge) が対象コミット ({sha[:10]}) の最新試行でまだ実行中です ({detail})。完了・合格後に検証配備してください。",
        )
    if state == "failed":
        return (
            False,
            f"V8 behavior guard (post-merge) が対象コミット ({sha[:10]}) の最新試行で不合格です ({detail})。修正して合格後に検証配備してください。",
        )
    if state == "skipped":
        return (
            False,
            f"対象コミット ({sha[:10]}) の最新試行で V8 behavior guard (post-merge) がスキップされています ({detail})。対象 SHA で実実行・合格してから検証配備してください。",
        )
    suffix = f" ({detail})" if detail else ""
    return (
        False,
        f"対象コミット ({sha[:10]}) の V8 behavior guard (post-merge) の実行記録がありません{suffix}。対象 SHA で実実行・合格してから検証配備してください。",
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
