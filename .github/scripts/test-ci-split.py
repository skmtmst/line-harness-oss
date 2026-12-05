#!/usr/bin/env python3
"""Tests for CI fast/heavy split, Plan A (post-merge), Plan B (affected),
high-risk overrides, and variable-independent V8 behavior guard staging gate.
"""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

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
    def test_screen_guard_failure_does_not_block_deploy_when_behavior_guard_passed(self):
        sha = "a" * 40

        def runs_fetcher(_repo, workflow, target_sha, _event):
            if workflow == post_merge_gate.POST_MERGE_WORKFLOW and target_sha == sha:
                # Workflow run overall conclusion is `failure` because screen guard failed!
                return [
                    {
                        "id": 100,
                        "head_sha": sha,
                        "status": "completed",
                        "conclusion": "failure",
                        "html_url": "https://example.invalid/runs/100",
                    }
                ]
            return []

        def jobs_fetcher(_repo, run_id):
            self.assertEqual(run_id, 100)
            return [
                {
                    "id": 101,
                    "name": post_merge_gate.POST_MERGE_BEHAVIOR_JOB,
                    "status": "completed",
                    "conclusion": "success",
                    "html_url": "https://example.invalid/jobs/101",
                    "steps": full_behavior_steps("success"),
                },
                {
                    "id": 102,
                    "name": "V8 screen guard post-merge (comparison)",
                    "status": "completed",
                    "conclusion": "failure",
                    "html_url": "https://example.invalid/jobs/102",
                    "steps": [{"name": "No new V8 layout or owner-rule defects", "status": "completed", "conclusion": "failure"}],
                },
            ]

        ok, msg = post_merge_gate.evaluate(
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=sha,
            runs_fetcher=runs_fetcher,
            jobs_fetcher=jobs_fetcher,
            pulls_fetcher=lambda _r, _s: [],
            latest_ui_sha_resolver=lambda _root, s: s,
        )
        self.assertTrue(ok, msg)
        self.assertIn("報告扱い", msg)

    def test_post_merge_behavior_guard_failure_or_in_progress_blocks_deploy(self):
        sha = "a" * 40
        cases = [
            ("failure", "completed", "failure", full_behavior_steps("failure")),
            ("cancelled", "completed", "cancelled", full_behavior_steps("cancelled")),
            ("in_progress", "in_progress", None, []),
            ("queued", "queued", None, []),
            ("steps_skipped", "completed", "success", full_behavior_steps("skipped")),
        ]
        for label, status, conclusion, steps in cases:
            ok, msg = post_merge_gate.evaluate(
                delivery_mode="apply",
                repo="skmtmst/musubo",
                sha=sha,
                runs_fetcher=lambda _r, wf, s, _e: (
                    [{"id": 200, "head_sha": sha, "status": status, "conclusion": conclusion}]
                    if wf == post_merge_gate.POST_MERGE_WORKFLOW and s == sha
                    else []
                ),
                jobs_fetcher=lambda _r, _id, st=status, c=conclusion, sp=steps: [
                    {
                        "id": 201,
                        "name": post_merge_gate.POST_MERGE_BEHAVIOR_JOB,
                        "status": st,
                        "conclusion": c,
                        "steps": sp,
                    }
                ],
                pulls_fetcher=lambda _r, _s: [],
                latest_ui_sha_resolver=lambda _root, s: s,
            )
            self.assertFalse(ok, f"{label}: expected block, got pass ({msg})")

    def test_missing_or_skipped_post_merge_and_skipped_pr_blocks_even_if_variable_changed(self):
        sha = "a" * 40
        pr_head = "c" * 40
        # Simulates PR merged under `post-merge` (PR behavior guard skipped),
        # then repository variable flipped back to `full` before deploy.
        for post_merge_jobs in (
            [],  # post-merge workflow never ran
            [
                {
                    "id": 301,
                    "name": post_merge_gate.POST_MERGE_BEHAVIOR_JOB,
                    "status": "completed",
                    "conclusion": "skipped",
                    "steps": [],
                }
            ],
        ):
            def runs_fetcher(_repo, wf, target_sha, _event, has_pm=bool(post_merge_jobs)):
                if wf == post_merge_gate.POST_MERGE_WORKFLOW and target_sha == sha:
                    return [{"id": 300, "head_sha": sha, "status": "completed", "conclusion": "skipped"}] if has_pm else []
                if wf == post_merge_gate.PR_GATE_WORKFLOW and target_sha == pr_head:
                    return [{"id": 310, "head_sha": pr_head, "status": "completed", "conclusion": "success"}]
                return []

            def jobs_fetcher(_repo, run_id, pm_jobs=post_merge_jobs):
                if run_id == 300:
                    return pm_jobs
                if run_id == 310:
                    return [
                        {
                            "id": 311,
                            "name": post_merge_gate.PR_GATE_BEHAVIOR_JOB,
                            "status": "completed",
                            "conclusion": "skipped",
                            "steps": [],
                        }
                    ]
                return []

            ok, msg = post_merge_gate.evaluate(
                delivery_mode="apply",
                repo="skmtmst/musubo",
                sha=sha,
                runs_fetcher=runs_fetcher,
                jobs_fetcher=jobs_fetcher,
                pulls_fetcher=lambda _r, s: (
                    [
                        {
                            "number": 999,
                            "merged_at": "2026-12-05T05:00:00Z",
                            "merge_commit_sha": sha,
                            "base": {"ref": "codex/development"},
                            "head": {"sha": pr_head},
                        }
                    ]
                    if s == sha
                    else []
                ),
                latest_ui_sha_resolver=lambda _root, s: s,
            )
            self.assertFalse(ok, f"skipped PR guard must block deploy regardless of variable: {msg}")

    def test_targeted_only_pr_behavior_guard_does_not_satisfy_full_proof(self):
        sha = "a" * 40
        pr_head = "c" * 40
        ok, msg = post_merge_gate.evaluate(
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=sha,
            runs_fetcher=lambda _r, wf, s, _e: (
                [{"id": 410, "head_sha": pr_head, "status": "completed", "conclusion": "success"}]
                if wf == post_merge_gate.PR_GATE_WORKFLOW and s == pr_head
                else []
            ),
            jobs_fetcher=lambda _r, _id: [
                {
                    "id": 411,
                    "name": post_merge_gate.PR_GATE_BEHAVIOR_JOB,
                    "status": "completed",
                    "conclusion": "success",
                    "steps": [
                        {"name": "Targeted V8 behavior checks for affected screens", "status": "completed", "conclusion": "success"},
                        *full_behavior_steps("skipped"),
                    ],
                }
            ],
            pulls_fetcher=lambda _r, _s: [
                {
                    "number": 998,
                    "merged_at": "2026-12-05T05:00:00Z",
                    "merge_commit_sha": sha,
                    "base": {"ref": "codex/development"},
                    "head": {"sha": pr_head},
                }
            ],
            latest_ui_sha_resolver=lambda _root, s: s,
        )
        self.assertFalse(ok, msg)

    def test_default_full_pr_behavior_guard_pass_allows_deploy_including_followup_non_ui_commit(self):
        ui_sha = "1" * 40
        docs_sha = "2" * 40
        pr_head = "3" * 40

        def runs_fetcher(_repo, wf, s, _event):
            if wf == post_merge_gate.POST_MERGE_WORKFLOW:
                return [{"id": 500, "head_sha": s, "status": "completed", "conclusion": "skipped"}]
            if wf == post_merge_gate.PR_GATE_WORKFLOW and s == pr_head:
                return [{"id": 510, "head_sha": pr_head, "status": "completed", "conclusion": "success"}]
            return []

        def jobs_fetcher(_repo, run_id):
            if run_id == 500:
                return [
                    {
                        "id": 501,
                        "name": post_merge_gate.POST_MERGE_BEHAVIOR_JOB,
                        "status": "completed",
                        "conclusion": "skipped",
                        "steps": [],
                    }
                ]
            if run_id == 510:
                return [
                    {
                        "id": 511,
                        "name": post_merge_gate.PR_GATE_BEHAVIOR_JOB,
                        "status": "completed",
                        "conclusion": "success",
                        "steps": full_behavior_steps("success"),
                    }
                ]
            return []

        def pulls_fetcher(_repo, commit_sha):
            if commit_sha == ui_sha:
                return [
                    {
                        "number": 349,
                        "merged_at": "2026-12-05T04:13:45Z",
                        "merge_commit_sha": ui_sha,
                        "base": {"ref": "codex/development"},
                        "head": {"sha": pr_head},
                    }
                ]
            return []

        # Direct UI commit passes via its full PR behavior guard.
        ok_ui, msg_ui = post_merge_gate.evaluate(
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=ui_sha,
            runs_fetcher=runs_fetcher,
            jobs_fetcher=jobs_fetcher,
            pulls_fetcher=pulls_fetcher,
            latest_ui_sha_resolver=lambda _root, _s: ui_sha,
        )
        self.assertTrue(ok_ui, msg_ui)

        # Follow-up non-UI commit (e.g. docs/.github) passes because latest UI commit passed full guard.
        ok_docs, msg_docs = post_merge_gate.evaluate(
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=docs_sha,
            runs_fetcher=runs_fetcher,
            jobs_fetcher=jobs_fetcher,
            pulls_fetcher=pulls_fetcher,
            latest_ui_sha_resolver=lambda _root, _s: ui_sha,
        )
        self.assertTrue(ok_docs, msg_docs)

    def test_followup_non_ui_commit_cannot_bypass_unverified_ui_commit(self):
        ui_sha = "1" * 40
        docs_sha = "2" * 40
        # Neither docs_sha nor ui_sha has a passing behavior guard.
        ok, msg = post_merge_gate.evaluate(
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha=docs_sha,
            runs_fetcher=lambda _r, _wf, _s, _e: [],
            jobs_fetcher=lambda _r, _id: [],
            pulls_fetcher=lambda _r, _s: [],
            latest_ui_sha_resolver=lambda _root, _s: ui_sha,
        )
        self.assertFalse(ok, msg)

    def test_dry_run_and_config_replay_remain_allowed(self):
        ok_dry, _ = post_merge_gate.evaluate(
            delivery_mode="dry-run",
            repo="skmtmst/musubo",
            sha="a" * 40,
            runs_fetcher=lambda _r, _wf, _s, _e: [],
            jobs_fetcher=lambda _r, _id: [],
            pulls_fetcher=lambda _r, _s: [],
        )
        self.assertTrue(ok_dry)
        ok_replay, _ = post_merge_gate.evaluate(
            delivery_mode="apply",
            repo="skmtmst/musubo",
            sha="a" * 40,
            worker_config_replay=True,
            runs_fetcher=lambda _r, _wf, _s, _e: [],
            jobs_fetcher=lambda _r, _id: [],
            pulls_fetcher=lambda _r, _s: [],
        )
        self.assertTrue(ok_replay)

    def test_fetch_workflow_runs_returns_empty_on_404_and_raises_on_500(self):
        from unittest.mock import patch
        import subprocess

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


class WorkflowWiringTest(unittest.TestCase):
    def test_workflows_wire_single_variable_switch_and_variable_independent_staging_gate(self):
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

        # Staging deploy checks V8 behavior guard regardless of V8_HEAVY_GUARD_MODE before acquiring lock.
        self.assertEqual(staging["permissions"].get("actions"), "read")
        self.assertEqual(staging["permissions"].get("pull-requests"), "read")
        deploy_steps = staging["jobs"]["deploy"]["steps"]
        checkout_step = next(s for s in deploy_steps if s.get("uses", "").startswith("actions/checkout@"))
        self.assertEqual(checkout_step.get("with", {}).get("fetch-depth"), 0)
        gate_step = next(
            s for s in deploy_steps if s.get("name") == "Require V8 behavior guard pass before staging apply"
        )
        self.assertNotIn("V8_HEAVY_GUARD_MODE", gate_step.get("env") or {})
        self.assertIn("check-post-merge-guard.py", gate_step["run"])
        names = [s.get("name", "") for s in deploy_steps]
        self.assertLess(
            names.index("Require V8 behavior guard pass before staging apply"),
            names.index("Acquire the shared staging lock"),
        )


if __name__ == "__main__":
    unittest.main()
