#!/usr/bin/env python3
"""Ensure every `apps/web/scripts/v8-guard/*.test.mjs` is either registered in a CI
workflow or explicitly listed with a reason in `.github/scripts/v8-guard-unregistered.json`.

This prevents newly added V8 guard tests from silently falling outside CI coverage.
"""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GUARD_DIR = ROOT / "apps/web/scripts/v8-guard"
UNREGISTERED_MANIFEST = ROOT / ".github/scripts/v8-guard-unregistered.json"
GUARD_WORKFLOWS = (
    ROOT / ".github/workflows/required-pr-gate.yml",
    ROOT / ".github/workflows/v8-nightly-guard.yml",
    ROOT / ".github/workflows/v8-post-merge-guard.yml",
)
VALID_STATUSES = {
    "deferred-timeout",
    "deferred-failing",
    "unverified-esbuild-fixture",
    "unverified-server-guard",
    "unverified-standalone-browser",
    "unverified-unit",
}


def discover_guard_tests(root: Path = ROOT) -> set[str]:
    guard_dir = root / "apps/web/scripts/v8-guard"
    return {
        f"apps/web/scripts/v8-guard/{path.name}"
        for path in sorted(guard_dir.glob("*.test.mjs"))
    }


def collect_registered_tests(workflows: tuple[Path, ...] = GUARD_WORKFLOWS) -> set[str]:
    found: set[str] = set()
    for workflow in workflows:
        text = workflow.read_text(encoding="utf-8")
        found.update(re.findall(r"apps/web/scripts/v8-guard/[\w.-]+\.test\.mjs", text))
    return found


def load_unregistered_entries(manifest_path: Path = UNREGISTERED_MANIFEST) -> list[dict]:
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    entries = data.get("entries")
    if not isinstance(entries, list):
        raise ValueError("v8-guard-unregistered.json must contain an 'entries' list")
    return entries


def validate_registry(
    *,
    disk_tests: set[str],
    registered_tests: set[str],
    unregistered_entries: list[dict],
) -> list[str]:
    errors: list[str] = []

    seen_unregistered: set[str] = set()
    for entry in unregistered_entries:
        path = entry.get("path")
        status = entry.get("status")
        disposition = (entry.get("disposition") or "").strip()
        reason = (entry.get("reason") or "").strip()
        if not isinstance(path, str) or not path.startswith("apps/web/scripts/v8-guard/"):
            errors.append(f"invalid unregistered entry path: {path!r}")
            continue
        if path in seen_unregistered:
            errors.append(f"duplicate unregistered entry: {path}")
        seen_unregistered.add(path)
        if status not in VALID_STATUSES:
            errors.append(f"{path}: invalid status {status!r}")
        if not disposition:
            errors.append(f"{path}: missing disposition")
        if not reason:
            errors.append(f"{path}: missing reason")

    untracked = sorted(disk_tests - (registered_tests | seen_unregistered))
    if untracked:
        errors.append(
            "newly added or untracked v8-guard tests missing from both CI workflows and "
            f"v8-guard-unregistered.json: {', '.join(untracked)}"
        )

    overlap = sorted(registered_tests & seen_unregistered)
    if overlap:
        errors.append(
            "tests registered in CI workflows must be removed from v8-guard-unregistered.json: "
            f"{', '.join(overlap)}"
        )

    stale_unregistered = sorted(seen_unregistered - disk_tests)
    if stale_unregistered:
        errors.append(
            "v8-guard-unregistered.json lists non-existent files: "
            f"{', '.join(stale_unregistered)}"
        )

    stale_registered = sorted(registered_tests - disk_tests)
    if stale_registered:
        errors.append(
            "CI workflows reference non-existent v8-guard tests: "
            f"{', '.join(stale_registered)}"
        )

    return errors


class V8GuardRegistryTest(unittest.TestCase):
    def test_all_v8_guard_tests_are_accounted_for_in_ci_or_reasoned_manifest(self):
        disk_tests = discover_guard_tests(ROOT)
        registered = collect_registered_tests(GUARD_WORKFLOWS)
        entries = load_unregistered_entries(UNREGISTERED_MANIFEST)
        errors = validate_registry(
            disk_tests=disk_tests,
            registered_tests=registered,
            unregistered_entries=entries,
        )
        self.assertEqual(errors, [], "\n".join(errors))
        self.assertGreaterEqual(len(disk_tests), 107)

    def test_deferred_two_tests_have_explicit_handling_until_registered(self):
        registered = collect_registered_tests(GUARD_WORKFLOWS)
        entries = {e["path"]: e for e in load_unregistered_entries(UNREGISTERED_MANIFEST)}
        for rel_path, expected_status in (
            ("apps/web/scripts/v8-guard/style-choice-video-layout.test.mjs", "deferred-timeout"),
            ("apps/web/scripts/v8-guard/setup-chip-navigation.test.mjs", "deferred-failing"),
        ):
            if rel_path in registered:
                continue
            self.assertIn(rel_path, entries, rel_path)
            self.assertEqual(entries[rel_path]["status"], expected_status)
            self.assertIn("保留", entries[rel_path]["disposition"])

    def test_untracked_new_test_is_detected_immediately(self):
        disk_tests = discover_guard_tests(ROOT) | {
            "apps/web/scripts/v8-guard/untracked-new-guard.test.mjs"
        }
        registered = collect_registered_tests(GUARD_WORKFLOWS)
        entries = load_unregistered_entries(UNREGISTERED_MANIFEST)
        errors = validate_registry(
            disk_tests=disk_tests,
            registered_tests=registered,
            unregistered_entries=entries,
        )
        self.assertTrue(
            any("untracked-new-guard.test.mjs" in err for err in errors),
            f"expected untracked test to be caught, got: {errors}",
        )

    def test_double_listing_registered_test_in_unregistered_manifest_is_rejected(self):
        disk_tests = discover_guard_tests(ROOT)
        registered = collect_registered_tests(GUARD_WORKFLOWS)
        sample_registered = sorted(registered)[0]
        entries = load_unregistered_entries(UNREGISTERED_MANIFEST) + [
            {
                "path": sample_registered,
                "status": "unverified-unit",
                "disposition": "test",
                "reason": "duplicate entry should fail",
            }
        ]
        errors = validate_registry(
            disk_tests=disk_tests,
            registered_tests=registered,
            unregistered_entries=entries,
        )
        self.assertTrue(any(sample_registered in err for err in errors), errors)


if __name__ == "__main__":
    unittest.main()
