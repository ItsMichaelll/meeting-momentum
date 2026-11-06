"""Exercise Setup reporting without AWS credentials or a deployed database."""

import importlib.util
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import MagicMock, patch

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
from VerifySeed import validate_counts

COUNTS = {
    "users": 5,
    "owners": 1,
    "members": 4,
    "meetings": 3,
    "participants": 15,
    "decisions": 3,
    "action_items": 5,
    "upcoming_items": 3,
    "overdue_items": 1,
    "completed_items": 1,
}


class SetupVerificationTests(unittest.TestCase):
    def load_initializer(self, connection):
        handler = types.ModuleType("Handler")
        handler._get_conn = MagicMock(return_value=connection)
        spec = importlib.util.spec_from_file_location(
            "initializer_under_test", BACKEND / "InitSchema.py"
        )
        module = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"Handler": handler}):
            spec.loader.exec_module(module)
        # In Lambda the SQL files sit beside the packaged initializer.
        module.__file__ = str(BACKEND / "db" / "InitSchema.py")
        return module, handler

    def database(self):
        connection = MagicMock()
        cursor = connection.cursor.return_value.__enter__.return_value
        cursor.description = [(key,) for key in COUNTS]
        cursor.fetchone.return_value = tuple(COUNTS.values())
        return connection, cursor

    def test_fresh_setup_executes_schema_seed_and_real_count_query(self):
        connection, cursor = self.database()
        module, _ = self.load_initializer(connection)
        result = module.lambda_handler({}, None)
        self.assertEqual(result["counts"], COUNTS)
        self.assertEqual(cursor.execute.call_count, 3)
        self.assertIn("CREATE TABLE users", cursor.execute.call_args_list[0].args[0])
        self.assertIn("INSERT INTO users", cursor.execute.call_args_list[1].args[0])
        self.assertIn("count(*) FROM users", cursor.execute.call_args_list[2].args[0])
        connection.close.assert_called_once()

    def test_verify_existing_never_executes_schema_or_seed(self):
        connection, cursor = self.database()
        module, _ = self.load_initializer(connection)
        result = module.lambda_handler({"verify_only": True}, None)
        self.assertTrue(result["success"])
        self.assertEqual(cursor.execute.call_count, 1)
        self.assertIn("SELECT", cursor.execute.call_args.args[0])
        connection.close.assert_called_once()

    def test_incomplete_seed_fails_setup_and_closes_connection(self):
        connection, cursor = self.database()
        cursor.fetchone.return_value = tuple(0 for _ in COUNTS)
        module, _ = self.load_initializer(connection)
        with self.assertRaisesRegex(ValueError, "Sample-data verification failed"):
            module.lambda_handler({"verify_only": True}, None)
        connection.close.assert_called_once()

    def test_sql_failure_is_not_reported_as_success(self):
        connection, cursor = self.database()
        cursor.execute.side_effect = RuntimeError("database unavailable")
        module, _ = self.load_initializer(connection)
        with self.assertRaisesRegex(RuntimeError, "database unavailable"):
            module.lambda_handler({}, None)
        connection.close.assert_called_once()

    def test_string_false_is_not_treated_as_verify_true(self):
        connection, _ = self.database()
        module, handler = self.load_initializer(connection)
        with self.assertRaisesRegex(ValueError, "boolean"):
            module.lambda_handler({"verify_only": "false"}, None)
        handler._get_conn.assert_not_called()

    def test_complete_data_passes(self):
        validate_counts(COUNTS)

    def test_required_sample_counts_are_enforced(self):
        for name in [
            "users",
            "owners",
            "members",
            "meetings",
            "decisions",
            "action_items",
        ]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                validate_counts({**COUNTS, name: 0})

    def test_requires_upcoming_or_overdue_item(self):
        with self.assertRaisesRegex(ValueError, "upcoming or overdue"):
            validate_counts({**COUNTS, "upcoming_items": 0, "overdue_items": 0})


if __name__ == "__main__":
    unittest.main()
