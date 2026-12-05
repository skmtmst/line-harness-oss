#!/usr/bin/env python3
"""Tests for CI fast/heavy split, Plan A (post-merge), Plan B (affected),
high-risk overrides, and target-SHA-only V8 behavior guard staging gate.
"""
from __future__ import annotations

import importlib.util
import json
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml

ROOT = Path(__file__).resolve().parents[2]


def load_module(name: str, rel_path: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


selector = load_module("select_affected_v8_guards", ".github/scripts/select-affected-v8-guards.py")
post_merge_gate = load_module("check_post_merge_guard", ".github/scripts/check-post-merge-guard.py")


def full_behavior_steps(conclusion: str = "success") -> list[dict]:
    return [
        {"name": step_name, "status": "completed", "conclusion": conclusion}
        for step_name in post_merge_gate.REQUIRED_FULL_BEHAVIOR_STEPS
    ]


def make_run(
    run_id: int,
    sha: str,
    *,
    status: str = "completed",
    conclusion: str | None = "success",
    run_attempt: int = 1,
    created_at: str = "2026-12-05T05:00:00Z",
    run_started_at: str | None = None,
) -> dict:
    return {
        "id": run_id,
        "head_sha": sha,
        "status": status,
        "conclusion": conclusion,
        "run_attempt": run_attempt,
        "created_at": created_at,
        "run_started_at": run_started_at or created_at,
        "html_url": f"https://example.invalid/runs/{run_id}/attempts/{run_attempt}",
    }


def make_behavior_job(
    job_id: int,
    *,
    status: str = "completed",
    conclusion: str | None = "success",
    run_attempt: int = 1,
    steps: list[dict] | None = None,
    started_at: str = "2026-12-05T05:00:10Z",
) -> dict:
    if steps is None:
        steps = full_behavior_steps("success") if conclusion == "success" and status == "completed" else []
    return {
        "id": job_id,
        "name": post_merge_gate.POST_MERGE_BEHAVIOR_JOB,
        "status": status,
        "conclusion": conclusion,
        "run_attempt": run_attempt,
        "started_at": started_at,
        "html_url": f"https://example.invalid/jobs/{job_id}",
        "steps": steps,
    }


class SelectorTest(unittest.TestCase):
    def test_default_mode_is_full_and_keeps_current_behavior(self):
        for raw_mode in ("", None, "full"):
            res = selector.decide(["apps/web/src/v8/friends/list.tsx"], raw_mode, ROOT)
            self.assertEqual(res["requested_mode"], "full")
            self.assertEqual(res["effective_mode"], "full")
            self.assertEqual(res["behavior_guard_run"], "full")
            self.assertEqual(res["screen_guard_run"], "full")

    def test_invalid_mode_raises(self):
        with self.assertRaises(ValueError):
            selector.decide(["apps/web/src/v8/friends/list.tsx"], "invalid-mode", ROOT)

    def test_high_risk_paths_force_full_in_both_plan_a_and_plan_b(self):
        high_risk_samples = [
            (["apps/worker/src/routes/friends.ts", "apps/web/src/v8/friends/list.tsx"], "worker"),
            (["packages/db/migrations/999_test.sql", "apps/web/src/v8/friends/list.tsx"], "db"),
            ([".github/workflows/required-pr-gate.yml", "apps/web/src/v8/friends/list.tsx"], "github"),
            (["apps/web/src/v8/login/screen.tsx"], "auth-permission"),
            (["apps/web/src/v8/settings/staff/screen.tsx"], "auth-permission"),
            (["apps/web/src/v8/no-permission/screen.tsx"], "auth-permission"),
            (["apps/web/src/v8/ops/dashboard/screen.tsx"], "auth-permission"),
            (["apps/web/src/v8/booking-payments/screen.tsx"], "billing-money"),
            (["apps/web/src/v8/coupons/list.tsx"], "billing-money"),
            (["apps/web/src/v8/affiliates/offers.tsx"], "billing-money"),
            (["apps/web/src/v8/mileage/screen.tsx"], "billing-money"),
            (["apps/web/src/app/hq/billing/page.tsx"], "billing-money"),
        ]
        for mode in ("affected", "post-merge"):
            for files, expected_reason in high_risk_samples:
                res = selector.decide(files, mode, ROOT)
                self.assertTrue(res["high_risk"], f"{mode}: {files}")
                self.assertIn(expected_reason, res["high_risk_reasons"], f"{mode}: {files}")
                self.assertEqual(res["effective_mode"], "full", f"{mode}: {files}")
                self.assertEqual(res["behavior_guard_run"], "full", f"{mode}: {files}")
                self.assertEqual(res["screen_guard_run"], "full", f"{mode}: {files}")

    def test_worker_only_change_does_not_run_ui_guards_as_before(self):
        for mode in ("full", "affected", "post-merge"):
            res = selector.decide(["apps/worker/src/routes/friends.ts"], mode, ROOT)
            self.assertTrue(res["high_risk"])
            self.assertEqual(res["effective_mode"], "full")
            self.assertEqual(res["behavior_guard_run"], "false")
            self.assertEqual(res["screen_guard_run"], "false")

    def test_plan_a_post_merge_skips_heavy_guards_on_low_risk_ui_pr(self):
        res = selector.decide(["apps/web/src/v8/friends/list.tsx"], "post-merge", ROOT)
        self.assertFalse(res["high_risk"])
        self.assertEqual(res["effective_mode"], "post-merge")
        self.assertEqual(res["behavior_guard_run"], "false")
        self.assertEqual(res["screen_guard_run"], "false")

    def test_plan_b_affected_targets_specific_screen_routes_and_tests(self):
        res = selector.decide(["apps/web/src/v8/friends/list.tsx"], "affected", ROOT)
        self.assertFalse(res["high_risk"])
        self.assertEqual(res["effective_mode"], "affected")
        self.assertEqual(res["behavior_guard_run"], "targeted")
        self.assertEqual(res["screen_guard_run"], "targeted")
        self.assertIn("/friends", res["affected_routes"])
        self.assertIn("/friends", res["affected_defect_routes"])
        self.assertIn("apps/web/scripts/v8-guard/close-plain.test.mjs", res["affected_guard_tests"])
        self.assertIn("apps/web/scripts/v8-guard/friends-star-align.test.mjs", res["affected_guard_tests"])

    def test_plan_b_affected_maps_nested_settings_subdir_precisely(self):
        res = selector.decide(["apps/web/src/v8/settings/sns/sns.tsx"], "affected", ROOT)
        self.assertEqual(res["behavior_guard_run"], "targeted")
        self.assertEqual(res["affected_routes"], ["/settings/sns"])

    def test_plan_b_affected_falls_back_to_full_on_shared_components_or_globals(self):
        for shared_file in (
            "apps/web/src/components/shared/button.tsx",
            "apps/web/src/components/layout/sidebar.tsx",
            "apps/web/src/components/templates/list-page.tsx",
            "apps/web/src/app/globals.css",
            "packages/shared/src/index.ts",
            "apps/web/scripts/v8-guard/layout-defects.mjs",
        ):
            res = selector.decide([shared_file], "affected", ROOT)
            self.assertEqual(res["behavior_guard_run"], "full", shared_file)
            self.assertEqual(res["screen_guard_run"], "full", shared_file)


class StagingBehaviorGuardGateTest(unittest.TestCase):
    def test_default_full_mode_keeps_existing_deploy_behavior_without_blocking(self):
        api_called = False

        def fail_if_called(*_args, **_kwargs):
            nonlocal api_called
            api_called = True
            raise AssertionError("full mode must not block or depend on post-merge runs")

        for raw_mode in ("", None, "full"):
            ok, msg = post_merge_gate.evaluate(
                mode_raw=raw_mode,
                delivery_mode="apply",
                repo="skmtmst/musubo",
                sha="a" * 40,
                runs_fetcher=fail_if_called,
                jobs_fetcher=fail_if_called,
            )
            self.assertTrue(ok, f"mode={raw_mode!r}: {msg}")
            self.assertIn("full", msg)
            self.assertFalse(api_called)

    def test_invalid_mode_blocks_deploy(self):
        ok, msg = post_merge_gate.evaluate(
            mode_raw="post_merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha="a" * 40,
            runs_fetcher=lambda *_a: [],
            jobs_fetcher=lambda *_a: [],
        )
        self.assertFalse(ok)
        self.assertIn("無効", msg)

    def test_screen_guard_failure_does_not_block_deploy_when_behavior_guard_passed(self):
        sha = "a" * 40

        def runs_fetcher(_repo, workflow, target_sha, _event):
            if workflow == post_merge_gate.POST_MERGE_WORKFLOW and target_sha == sha:
                # Workflow run overall conclusion is `failure` because screen guard failed.
                return [make_run(100, sha, status="completed", conclusion="failure")]
            return []

        def jobs_fetcher(_repo, run_id):
            self.assertEqual(run_id, 100)
            return [
                make_behavior_job(101, status="completed", conclusion="success"),
                {
                    "id": 102,
                    "name": "V8 screen guard post-merge (comparison)",
                    "status": "completed",
                    "conclusion": "failure",
                    "run_attempt": 1,
                    "html_url": "https://example.invalid/jobs/102",
                    "steps": [
                        {
                            "name": "No new V8 layout or owner-rule defects",
                            "status": "completed",
                            "conclusion": "failure",
                        }
                    ],
                },
            ]

        ok, msg = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=sha,
            runs_fetcher=runs_fetcher,
            jobs_fetcher=jobs_fetcher,
        )
        self.assertTrue(ok, msg)
        self.assertIn("報告扱い", msg)

    def test_post_merge_behavior_guard_failure_skipped_or_in_progress_blocks_deploy(self):
        sha = "a" * 40
        cases = [
            ("failure", "completed", "failure", full_behavior_steps("failure")),
            ("cancelled", "completed", "cancelled", full_behavior_steps("cancelled")),
            ("skipped", "completed", "skipped", []),
            ("in_progress", "in_progress", None, []),
            ("queued", "queued", None, []),
            ("steps_skipped", "completed", "success", full_behavior_steps("skipped")),
        ]
        for mode in ("post-merge", "affected"):
            for label, status, conclusion, steps in cases:
                ok, msg = post_merge_gate.evaluate(
                    mode_raw=mode,
                    delivery_mode="apply",
                    repo="skmtmst/musubo",
                    sha=sha,
                    runs_fetcher=lambda _r, wf, s, _e, st=status, c=conclusion: (
                        [make_run(200, sha, status=st, conclusion=c)]
                        if wf == post_merge_gate.POST_MERGE_WORKFLOW and s == sha
                        else []
                    ),
                    jobs_fetcher=lambda _r, _id, st=status, c=conclusion, sp=steps: [
                        make_behavior_job(201, status=st, conclusion=c, steps=sp)
                    ],
                )
                self.assertFalse(ok, f"{mode}/{label}: expected block, got pass ({msg})")

    def test_missing_or_different_sha_run_blocks_without_substituting_other_shas(self):
        target_sha = "a" * 40
        other_sha = "b" * 40

        # Case 1: no runs at all for target SHA (never falls back to PR head or older UI SHA).
        ok_missing, msg_missing = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=target_sha,
            runs_fetcher=lambda _r, _wf, _s, _e: [],
            jobs_fetcher=lambda _r, _id: [],
        )
        self.assertFalse(ok_missing, msg_missing)
        self.assertIn("実行記録がありません", msg_missing)

        # Case 2: API returns a passing run for a DIFFERENT SHA (e.g. previous UI commit / PR head).
        ok_other, msg_other = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=target_sha,
            runs_fetcher=lambda _r, _wf, _s, _e: [make_run(300, other_sha)],
            jobs_fetcher=lambda _r, _id: [make_behavior_job(301)],
        )
        self.assertFalse(ok_other, msg_other)

        # Case 3: Completed run exists for target SHA, but without the behavior guard job.
        ok_no_job, msg_no_job = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=target_sha,
            runs_fetcher=lambda _r, _wf, _s, _e: [make_run(302, target_sha)],
            jobs_fetcher=lambda _r, _id: [
                {
                    "id": 303,
                    "name": "V8 screen guard post-merge (general)",
                    "status": "completed",
                    "conclusion": "success",
                    "run_attempt": 1,
                }
            ],
        )
        self.assertFalse(ok_no_job, msg_no_job)

    def test_multiple_runs_latest_failure_or_in_progress_blocks_despite_earlier_success(self):
        sha = "a" * 40
        earlier_pass_run = make_run(
            100, sha, status="completed", conclusion="success", created_at="2026-12-05T05:00:00Z"
        )
        cases = [
            (
                "newer_failed",
                make_run(200, sha, status="completed", conclusion="failure", created_at="2026-12-05T06:00:00Z"),
                [make_behavior_job(201, status="completed", conclusion="failure", steps=full_behavior_steps("failure"))],
            ),
            (
                "newer_in_progress",
                make_run(200, sha, status="in_progress", conclusion=None, created_at="2026-12-05T06:00:00Z"),
                [make_behavior_job(201, status="in_progress", conclusion=None, steps=[])],
            ),
            (
                "newer_queued_no_jobs_yet",
                make_run(200, sha, status="queued", conclusion=None, created_at="2026-12-05T06:00:00Z"),
                [],
            ),
            (
                "newer_skipped",
                make_run(200, sha, status="completed", conclusion="skipped", created_at="2026-12-05T06:00:00Z"),
                [make_behavior_job(201, status="completed", conclusion="skipped", steps=[])],
            ),
            (
                "newer_completed_missing_behavior_job",
                make_run(200, sha, status="completed", conclusion="success", created_at="2026-12-05T06:00:00Z"),
                [],
            ),
        ]
        for label, newer_run, newer_jobs in cases:
            # Test both orderings from the API to ensure order-independence.
            for ordered_runs in ([earlier_pass_run, newer_run], [newer_run, earlier_pass_run]):
                jobs_by_run = {
                    100: [make_behavior_job(101, status="completed", conclusion="success")],
                    200: newer_jobs,
                }
                ok, msg = post_merge_gate.evaluate(
                    mode_raw="post-merge",
                    delivery_mode="apply",
                    repo="skmtmst/musubo",
                    sha=sha,
                    runs_fetcher=lambda _r, _wf, _s, _e, rs=ordered_runs: rs,
                    jobs_fetcher=lambda _r, rid, m=jobs_by_run: m[rid],
                )
                self.assertFalse(ok, f"{label}: older success must not override newer run ({msg})")
                self.assertIn("run #200", msg)

    def test_multiple_runs_newer_success_overrides_earlier_failure_or_skip(self):
        sha = "a" * 40
        for earlier_conclusion in ("failure", "skipped", "cancelled"):
            earlier_run = make_run(
                100,
                sha,
                status="completed",
                conclusion=earlier_conclusion,
                created_at="2026-12-05T05:00:00Z",
            )
            newer_pass_run = make_run(
                200,
                sha,
                status="completed",
                conclusion="success",
                created_at="2026-12-05T06:00:00Z",
            )
            jobs_by_run = {
                100: [make_behavior_job(101, status="completed", conclusion=earlier_conclusion)],
                200: [make_behavior_job(201, status="completed", conclusion="success")],
            }
            ok, msg = post_merge_gate.evaluate(
                mode_raw="post-merge",
                delivery_mode="apply",
                repo="skmtmst/musubo",
                sha=sha,
                runs_fetcher=lambda _r, _wf, _s, _e, r1=earlier_run, r2=newer_pass_run: [r1, r2],
                jobs_fetcher=lambda _r, rid, m=jobs_by_run: m[rid],
            )
            self.assertTrue(ok, f"earlier={earlier_conclusion}: newer pass must allow deploy ({msg})")
            self.assertIn("run #200", msg)

    def test_multiple_run_attempts_selects_highest_attempt(self):
        sha = "a" * 40

        # Same run_id: attempt #1 passed, attempt #2 failed -> BLOCK.
        ok_fail, msg_fail = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=sha,
            runs_fetcher=lambda _r, _wf, _s, _e: [
                make_run(100, sha, status="completed", conclusion="failure", run_attempt=2)
            ],
            jobs_fetcher=lambda _r, _rid: [
                make_behavior_job(101, status="completed", conclusion="success", run_attempt=1),
                make_behavior_job(
                    102,
                    status="completed",
                    conclusion="failure",
                    run_attempt=2,
                    steps=full_behavior_steps("failure"),
                ),
            ],
        )
        self.assertFalse(ok_fail, msg_fail)
        self.assertIn("attempt #2", msg_fail)

        # Same run_id: attempt #1 passed, attempt #2 in_progress -> BLOCK.
        ok_running, msg_running = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=sha,
            runs_fetcher=lambda _r, _wf, _s, _e: [
                make_run(100, sha, status="in_progress", conclusion=None, run_attempt=2)
            ],
            jobs_fetcher=lambda _r, _rid: [
                make_behavior_job(101, status="completed", conclusion="success", run_attempt=1),
                make_behavior_job(102, status="in_progress", conclusion=None, run_attempt=2, steps=[]),
            ],
        )
        self.assertFalse(ok_running, msg_running)
        self.assertIn("attempt #2", msg_running)

        # Same run_id: attempt #1 failed, attempt #2 passed -> ALLOW.
        ok_retry_pass, msg_retry_pass = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=sha,
            runs_fetcher=lambda _r, _wf, _s, _e: [
                make_run(100, sha, status="completed", conclusion="success", run_attempt=2)
            ],
            jobs_fetcher=lambda _r, _rid: [
                make_behavior_job(
                    101,
                    status="completed",
                    conclusion="failure",
                    run_attempt=1,
                    steps=full_behavior_steps("failure"),
                ),
                make_behavior_job(102, status="completed", conclusion="success", run_attempt=2),
            ],
        )
        self.assertTrue(ok_retry_pass, msg_retry_pass)
        self.assertIn("attempt #2", msg_retry_pass)

        # Older run_id=100 was re-run later (run_attempt=2, run_started_at=06:30) and failed,
        # while run_id=200 (run_attempt=1, run_started_at=06:00) passed -> latest attempt (run #100 attempt #2) BLOCKS.
        rerun_older = make_run(
            100,
            sha,
            status="completed",
            conclusion="failure",
            run_attempt=2,
            created_at="2026-12-05T05:00:00Z",
            run_started_at="2026-12-05T06:30:00Z",
        )
        earlier_newer_id = make_run(
            200,
            sha,
            status="completed",
            conclusion="success",
            run_attempt=1,
            created_at="2026-12-05T06:00:00Z",
            run_started_at="2026-12-05T06:00:00Z",
        )
        ok_rerun_blocks, msg_rerun_blocks = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=sha,
            runs_fetcher=lambda _r, _wf, _s, _e: [earlier_newer_id, rerun_older],
            jobs_fetcher=lambda _r, rid: {
                100: [
                    make_behavior_job(
                        102,
                        status="completed",
                        conclusion="failure",
                        run_attempt=2,
                        steps=full_behavior_steps("failure"),
                    )
                ],
                200: [make_behavior_job(201, status="completed", conclusion="success", run_attempt=1)],
            }[rid],
        )
        self.assertFalse(ok_rerun_blocks, msg_rerun_blocks)
        self.assertIn("run #100 attempt #2", msg_rerun_blocks)

    def test_same_run_attempt_mismatch_or_missing_latest_attempt_job_blocks(self):
        sha = "a" * 40

        # Direct reproduction of REVIEW-352 #3 item 2:
        # Same run has attempt #2 in_progress/queued/completed, but returned jobs only have
        # attempt #1 passing -> must fail closed and report attempt #2 mismatch.
        for mode in ("post-merge", "affected"):
            for run_status, run_conclusion in (
                ("in_progress", None),
                ("queued", None),
                ("completed", "success"),
            ):
                received_attempts: list[int] = []

                def stale_jobs_fetcher(_r, _rid, attempt, *, log=received_attempts):
                    log.append(attempt)
                    return [
                        make_behavior_job(101, status="completed", conclusion="success", run_attempt=1)
                    ]

                ok, msg = post_merge_gate.evaluate(
                    mode_raw=mode,
                    delivery_mode="apply",
                    repo="skmtmst/musubo",
                    sha=sha,
                    runs_fetcher=lambda _r, _wf, _s, _e, st=run_status, c=run_conclusion: [
                        make_run(100, sha, status=st, conclusion=c, run_attempt=2)
                    ],
                    jobs_fetcher=stale_jobs_fetcher,
                )
                self.assertEqual(received_attempts, [2])
                self.assertFalse(
                    ok,
                    f"{mode}/{run_status}: stale attempt #1 pass must not satisfy attempt #2 ({msg})",
                )
                self.assertIn("run #100 attempt #2", msg)
                self.assertIn("attempt_mismatch", msg)

        # Latest attempt (#2) has no jobs yet (empty jobs list) -> must block.
        for run_status, run_conclusion in (("in_progress", None), ("completed", "success")):
            ok_empty, msg_empty = post_merge_gate.evaluate(
                mode_raw="post-merge",
                delivery_mode="apply",
                repo="skmtmst/musubo",
                sha=sha,
                runs_fetcher=lambda _r, _wf, _s, _e, st=run_status, c=run_conclusion: [
                    make_run(100, sha, status=st, conclusion=c, run_attempt=2)
                ],
                jobs_fetcher=lambda _r, _rid, _att: [],
            )
            self.assertFalse(ok_empty, f"{run_status}: missing attempt #2 jobs must block ({msg_empty})")
            self.assertIn("run #100 attempt #2", msg_empty)

        # Reverse mismatch: run is attempt #1, returned job claims attempt #2 -> must block.
        ok_reverse, msg_reverse = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=sha,
            runs_fetcher=lambda _r, _wf, _s, _e: [
                make_run(100, sha, status="completed", conclusion="success", run_attempt=1)
            ],
            jobs_fetcher=lambda _r, _rid, _att: [
                make_behavior_job(102, status="completed", conclusion="success", run_attempt=2)
            ],
        )
        self.assertFalse(ok_reverse, msg_reverse)
        self.assertIn("run #100 attempt #1", msg_reverse)
        self.assertIn("attempt_mismatch", msg_reverse)

        # Missing or invalid job.run_attempt must NOT be defaulted to attempt #1.
        for bad_job_attempt in (None, 0, False, "invalid"):
            bad_job = make_behavior_job(101, status="completed", conclusion="success", run_attempt=1)
            bad_job["run_attempt"] = bad_job_attempt
            ok_bad_job, msg_bad_job = post_merge_gate.evaluate(
                mode_raw="post-merge",
                delivery_mode="apply",
                repo="skmtmst/musubo",
                sha=sha,
                runs_fetcher=lambda _r, _wf, _s, _e: [
                    make_run(100, sha, status="completed", conclusion="success", run_attempt=1)
                ],
                jobs_fetcher=lambda _r, _rid, _att, j=bad_job: [j],
            )
            self.assertFalse(ok_bad_job, f"job.run_attempt={bad_job_attempt!r} must block ({msg_bad_job})")
            self.assertIn("attempt_mismatch", msg_bad_job)

        # Missing or invalid run.run_attempt must fail closed.
        for bad_run_attempt in (None, 0, False, "invalid"):
            bad_run = make_run(100, sha, status="completed", conclusion="success", run_attempt=1)
            bad_run["run_attempt"] = bad_run_attempt
            ok_bad_run, msg_bad_run = post_merge_gate.evaluate(
                mode_raw="post-merge",
                delivery_mode="apply",
                repo="skmtmst/musubo",
                sha=sha,
                runs_fetcher=lambda _r, _wf, _s, _e, r=bad_run: [r],
                jobs_fetcher=lambda _r, _rid, _att=None: [
                    make_behavior_job(101, status="completed", conclusion="success", run_attempt=1)
                ],
            )
            self.assertFalse(ok_bad_run, f"run.run_attempt={bad_run_attempt!r} must block ({msg_bad_run})")
            self.assertIn("invalid_run_attempt", msg_bad_run)

        # Job carrying a different run_id must be ignored and block.
        foreign_job = make_behavior_job(101, status="completed", conclusion="success", run_attempt=2)
        foreign_job["run_id"] = 99
        ok_foreign, msg_foreign = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=sha,
            runs_fetcher=lambda _r, _wf, _s, _e: [
                make_run(100, sha, status="completed", conclusion="success", run_attempt=2)
            ],
            jobs_fetcher=lambda _r, _rid, _att: [foreign_job],
        )
        self.assertFalse(ok_foreign, msg_foreign)

    def test_evaluate_fetches_latest_attempt_jobs_endpoint_via_default_fetcher(self):
        sha = "a" * 40
        called_paths: list[str] = []

        def fake_subprocess_run(cmd, **_kwargs):
            path = cmd[-1]
            called_paths.append(path)
            if "/actions/workflows/" in path:
                payload = {
                    "workflow_runs": [
                        make_run(100, sha, status="in_progress", conclusion=None, run_attempt=2)
                    ]
                }
            else:
                # Even if an API response somehow returned a stale attempt #1 job,
                # the gate must still block on attempt mismatch.
                payload = {
                    "jobs": [
                        make_behavior_job(101, status="completed", conclusion="success", run_attempt=1)
                    ]
                }
            return subprocess.CompletedProcess(
                args=cmd,
                returncode=0,
                stdout=json.dumps(payload),
                stderr="",
            )

        with patch.object(post_merge_gate.subprocess, "run", side_effect=fake_subprocess_run):
            ok, msg = post_merge_gate.evaluate(
                mode_raw="post-merge",
                delivery_mode="apply",
                repo="skmtmst/musubo",
                sha=sha,
            )

        self.assertFalse(ok, msg)
        self.assertIn("attempt_mismatch", msg)
        self.assertTrue(
            any("/actions/runs/100/attempts/2/jobs?per_page=100" in p for p in called_paths),
            f"expected /attempts/2/jobs call, got {called_paths}",
        )

    def test_dry_run_and_config_replay_remain_allowed(self):
        ok_dry, _ = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="dry-run",
            repo="skmtmst/musubo",
            sha="a" * 40,
            runs_fetcher=lambda _r, _wf, _s, _e: [],
            jobs_fetcher=lambda _r, _id: [],
        )
        self.assertTrue(ok_dry)
        ok_replay, _ = post_merge_gate.evaluate(
            mode_raw="post-merge",
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha="a" * 40,
            worker_config_replay=True,
            runs_fetcher=lambda _r, _wf, _s, _e: [],
            jobs_fetcher=lambda _r, _id: [],
        )
        self.assertTrue(ok_replay)

    def test_fetch_workflow_runs_returns_empty_on_404_and_raises_on_500(self):
        not_found = subprocess.CompletedProcess(
            args=["gh", "api", "..."],
            returncode=1,
            stdout="",
            stderr="gh: Not Found (HTTP 404)",
        )
        with patch.object(post_merge_gate.subprocess, "run", return_value=not_found):
            self.assertEqual(
                post_merge_gate.fetch_workflow_runs("skmtmst/musubo", "v8-post-merge-guard.yml", "a" * 40),
                [],
            )

        server_err = subprocess.CompletedProcess(
            args=["gh", "api", "..."],
            returncode=1,
            stdout="",
            stderr="gh: Internal Server Error (HTTP 500)",
        )
        with patch.object(post_merge_gate.subprocess, "run", return_value=server_err):
            with self.assertRaises(subprocess.CalledProcessError):
                post_merge_gate.fetch_workflow_runs("skmtmst/musubo", "v8-post-merge-guard.yml", "a" * 40)

    def test_fetch_run_jobs_requests_attempt_endpoint_or_latest_filter(self):
        ok_proc = subprocess.CompletedProcess(
            args=["gh", "api", "..."],
            returncode=0,
            stdout='{"jobs": []}',
            stderr="",
        )
        with patch.object(post_merge_gate.subprocess, "run", return_value=ok_proc) as mocked:
            self.assertEqual(post_merge_gate.fetch_run_jobs("skmtmst/musubo", 12345, 2), [])
            called_cmd = mocked.call_args[0][0]
            self.assertEqual(
                called_cmd[-1],
                "/repos/skmtmst/musubo/actions/runs/12345/attempts/2/jobs?per_page=100",
            )

        with patch.object(post_merge_gate.subprocess, "run", return_value=ok_proc) as mocked:
            self.assertEqual(post_merge_gate.fetch_run_jobs("skmtmst/musubo", 12345), [])
            called_cmd = mocked.call_args[0][0]
            self.assertIn("filter=latest", called_cmd[-1])

        with self.assertRaises(ValueError):
            post_merge_gate.fetch_run_jobs("skmtmst/musubo", 12345, 0)


class WorkflowWiringTest(unittest.TestCase):
    def test_workflows_wire_single_variable_switch_and_target_sha_staging_gate(self):
        pr_gate = yaml.safe_load((ROOT / ".github/workflows/required-pr-gate.yml").read_text())
        post_merge = yaml.safe_load((ROOT / ".github/workflows/v8-post-merge-guard.yml").read_text())
        staging = yaml.safe_load((ROOT / ".github/workflows/deploy-cloudflare-staging.yml").read_text())
        backlog = yaml.safe_load((ROOT / ".github/workflows/v8-backlog-report.yml").read_text())

        changes = pr_gate["jobs"]["changes"]
        heavy_step = next(s for s in changes["steps"] if s.get("id") == "heavy_scope")
        self.assertEqual(heavy_step["env"]["V8_HEAVY_GUARD_MODE"], "${{ vars.V8_HEAVY_GUARD_MODE }}")
        self.assertIn("select-affected-v8-guards.py", heavy_step["run"])

        policy_step = next(s for s in changes["steps"] if s.get("name") == "Verify V8 guard policy for every PR")
        self.assertIn("test-v8-guard-registry.py", policy_step["run"])

        # Post-merge workflow runs on push when V8_HEAVY_GUARD_MODE == 'post-merge'.
        self.assertIn("codex/development", post_merge[True]["push"]["branches"])
        for job_id in ("v8-behavior-guard", "v8-screen-guard"):
            self.assertIn("vars.V8_HEAVY_GUARD_MODE == 'post-merge'", post_merge["jobs"][job_id]["if"])
        self.assertEqual(
            post_merge["jobs"]["v8-behavior-guard"]["name"],
            post_merge_gate.POST_MERGE_BEHAVIOR_JOB,
        )
        # Every required full behavior step name exists in both workflows.
        for wf_name, job in (
            ("required-pr-gate.yml", pr_gate["jobs"]["v8-behavior-guard"]),
            ("v8-post-merge-guard.yml", post_merge["jobs"]["v8-behavior-guard"]),
        ):
            step_names = {s.get("name") for s in job["steps"]}
            for required_step in post_merge_gate.REQUIRED_FULL_BEHAVIOR_STEPS:
                self.assertIn(required_step, step_names, f"{wf_name} missing {required_step}")

        # Backlog reporter subscribes to V8 post-merge guard so screen guard stays report-only & recorded.
        self.assertIn("V8 post-merge guard", backlog[True]["workflow_run"]["workflows"])

        # Staging deploy wires V8_HEAVY_GUARD_MODE so default `full` keeps existing behavior,
        # while `post-merge`/`affected` strictly verifies target SHA before acquiring lock.
        self.assertEqual(staging["permissions"].get("actions"), "read")
        self.assertNotIn("pull-requests", staging["permissions"])
        deploy_steps = staging["jobs"]["deploy"]["steps"]
        gate_step = next(
            s for s in deploy_steps if s.get("name") == "Require V8 behavior guard pass before staging apply"
        )
        self.assertEqual(gate_step["env"]["V8_HEAVY_GUARD_MODE"], "${{ vars.V8_HEAVY_GUARD_MODE }}")
        self.assertIn("check-post-merge-guard.py", gate_step["run"])
        names = [s.get("name", "") for s in deploy_steps]
        self.assertLess(
            names.index("Require V8 behavior guard pass before staging apply"),
            names.index("Acquire the shared staging lock"),
        )


if __name__ == "__main__":
    unittest.main()
