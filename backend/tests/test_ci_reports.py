"""Prove reporting steps preserve failures even when CI gathers every check."""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class FrontendReportTests(unittest.TestCase):
    def report(self, failed=None, errors=None, type_output=""):
        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary)
            frontend = folder / "frontend"
            frontend.mkdir()
            logs = folder / "logs"
            logs.mkdir()
            summary = folder / "summary.md"
            environment = {
                **os.environ,
                "CI_LOG_DIR": str(logs),
                "GITHUB_STEP_SUMMARY": str(summary),
            }
            for name in ["INSTALL", "LINT", "TYPECHECK", "BUILD"]:
                environment[name + "_OUTCOME"] = (
                    "failure" if name == failed else "success"
                )
            (logs / "build.log").write_text("Build failed: test failure\n")
            (logs / "typecheck.log").write_text(type_output)
            (logs / "eslint.json").write_text(
                json.dumps(
                    [
                        {
                            "filePath": str(frontend / "app/example.tsx"),
                            "errorCount": len(errors or []),
                            "warningCount": 0,
                            "messages": errors or [],
                        }
                    ]
                )
            )
            result = subprocess.run(
                [sys.executable, str(ROOT / ".github/scripts/frontend_report.py")],
                cwd=frontend,
                env=environment,
                text=True,
                capture_output=True,
            )
            return result, summary.read_text()

    def test_success_does_not_fail_job(self):
        result, summary = self.report()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("0 errors", summary)

    def test_lint_failure_fails_job_and_annotates_source(self):
        result, summary = self.report(
            "LINT",
            [
                {
                    "severity": 2,
                    "line": 8,
                    "column": 4,
                    "message": "Unexpected any",
                    "ruleId": "test-rule",
                }
            ],
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("file=frontend/app/example.tsx,line=8,col=4", result.stdout)
        self.assertIn("Unexpected any", summary)

    def test_typecheck_failure_fails_job_and_annotates_source(self):
        result, summary = self.report(
            "TYPECHECK",
            type_output="app/example.tsx(12,3): error TS2322: Type mismatch\n",
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("file=frontend/app/example.tsx,line=12,col=3", result.stdout)
        self.assertIn("Type mismatch", summary)

    def test_build_failure_is_not_hidden(self):
        result, summary = self.report("BUILD")
        self.assertEqual(result.returncode, 1)
        self.assertIn("Build failed: test failure", summary)

    def test_dependency_failure_is_not_hidden(self):
        result, _ = self.report("INSTALL")
        self.assertEqual(result.returncode, 1)
        self.assertIn("Dependencies failed", result.stdout)


if __name__ == "__main__":
    unittest.main()
