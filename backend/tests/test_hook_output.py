"""Presentation must distinguish successful fixes from actual failures."""

import importlib.util
import io
import os
from pathlib import Path
import sys
import time
import unittest
from unittest.mock import patch

path = Path(__file__).resolve().parents[2] / ".github/scripts/hook_runner.py"
spec = importlib.util.spec_from_file_location("hook_runner", path)
runner = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = runner
spec.loader.exec_module(runner)


class HookOutputTests(unittest.TestCase):
    def test_success_and_skip(self):
        results, _ = runner.parse_output(
            "Format.....Passed\n- duration: 0.2s\nLint.....(no files to check)Skipped\n"
        )
        self.assertEqual([r.status for r in results], ["PASS", "SKIP"])
        self.assertEqual(results[0].duration, "0.2s")

    def test_successful_changes_are_fixed(self):
        output = (
            "Format.....Failed\n- hook id: format\n- files were modified by this hook\n"
        )
        results, _ = runner.parse_output(output)
        self.assertEqual(results[0].status, "FIXED")
        stream = io.StringIO()
        runner.show_results(
            runner.Terminal(stream), output, 1, time.monotonic(), "pre-commit"
        )
        self.assertIn("Commit paused", stream.getvalue())
        self.assertNotIn("Ready to commit", stream.getvalue())
        self.assertNotIn("Failed", stream.getvalue())

    def test_tool_errors_are_not_fixed(self):
        for code in (1, 2, -9):
            output = f"Format.....Failed\n- exit code: {code}\n- files were modified by this hook\nSyntax error\n"
            results, _ = runner.parse_output(output)
            self.assertEqual(results[0].status, "ERROR")
            self.assertIn("Syntax error", results[0].details)

    def test_rollback_is_review(self):
        output = "Format.....Failed\n- files were modified by this hook\n[WARNING] Stashed changes conflicted with hook auto-fixes... Rolling back fixes...\n"
        results, notes = runner.parse_output(output)
        self.assertEqual(results[0].status, "REVIEW")
        self.assertIn("Rolling back fixes", notes[0])

    def test_nonterminal_and_color_controls(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(runner.Terminal(io.StringIO()).paint("PASS", "32"), "PASS")
        with patch.dict(os.environ, {"FORCE_COLOR": "1"}, clear=True):
            self.assertIn(
                "\033[32m", runner.Terminal(io.StringIO()).paint("PASS", "32")
            )
        with patch.dict(os.environ, {"NO_COLOR": "", "FORCE_COLOR": "1"}, clear=True):
            self.assertEqual(runner.Terminal(io.StringIO()).paint("PASS", "32"), "PASS")

    def test_main_preserves_framework_exit_code(self):
        for code in (0, 1, 2):
            process = unittest.mock.Mock()
            process.communicate.return_value = (
                "Lint.....Passed\n"
                if code == 0
                else "Lint.....Failed\n- exit code: 1\nError\n",
                None,
            )
            process.returncode = code
            with (
                patch.object(sys, "argv", ["hook_runner.py", "pre-push"]),
                patch.object(runner.shutil, "which", return_value="/tool/pre-commit"),
                patch.object(runner.subprocess, "Popen", return_value=process),
                patch.object(sys, "stdout", io.StringIO()),
            ):
                self.assertEqual(runner.main(), code)


if __name__ == "__main__":
    unittest.main()
