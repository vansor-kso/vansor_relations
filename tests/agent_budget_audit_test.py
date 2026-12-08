"""Run offline behavioral checks against the packaged or canonical budget helper."""

from __future__ import annotations

import csv
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


# Import without creating cache files inside the byte-exact public skill mirror.
sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[1]
SCRIPT = Path(os.environ.get("RELATIONS_BUDGET_AUDIT_PATH", str(REPO / "docs/agent-skill/scripts/budget_audit.py")))
SPEC = importlib.util.spec_from_file_location("relations_budget_audit", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
audit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(audit)


def budget_line(**changes: str) -> dict[str, str]:
    """Return a fully described synthetic line with independently checkable arithmetic."""
    row = dict(zip(audit.COLUMNS, [""] * len(audit.COLUMNS)))
    row.update(line_id="B1", application_id="R1", partner_record_id="P1", work_package="WP1",
               cost_category="personnel", description="Engineering", cost_method="quantity_rate", quantity="2.5",
               unit="day", unit_cost="125.40", currency="EUR", line_total="313.50", eligible_cost="300",
               contribution_rate="0.6", requested_contribution="180", co_financing="133.50", vat_treatment="not_applicable",
               period_start="2027-01-01", period_end="2027-02-01", rule_source="call-v2-page-3",
               evidence_reference="rate-sheet-v1-page-2", assumption_status="verified", owner="U1", notes="")
    row.update(changes)
    return row


class BudgetAuditTests(unittest.TestCase):
    """Check real Decimal calculations, coverage, grouping, rejection and CLI behavior."""

    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="relations-budget-audit-test-")
        self.addCleanup(self.temporary.cleanup)
        self.folder = Path(self.temporary.name)
        self.csv_file = self.folder / "budget.csv"

    def write(self, rows: list[dict[str, str]]) -> Path:
        """Write a temporary UTF-8 input without changing the shipped template."""
        with self.csv_file.open("w", encoding="utf-8", newline="") as stream:
            writer = csv.DictWriter(stream, fieldnames=audit.COLUMNS)
            writer.writeheader()
            writer.writerows(rows)
        return self.csv_file

    def report(self, *rows: dict[str, str], **options) -> dict:
        """Audit fixture rows through the actual CSV reader and calculation pipeline."""
        return audit.audit_csv(self.write(list(rows)), **options)

    def codes(self, report: dict) -> set[str]:
        """Extract stable machine-readable finding codes."""
        return {issue["code"] for issue in report["issues"]}

    def test_exact_decimal_recomputation_and_separate_currency_partner_wp_totals(self) -> None:
        fractional = budget_line(line_id="B2", quantity="3", unit_cost="0.1", line_total="0.3", eligible_cost="0.3",
                                 contribution_rate="0.5", requested_contribution="0.15", co_financing="0.15", work_package="WP2")
        other_currency = budget_line(line_id="B3", currency="DKK", partner_record_id="P2")
        report = self.report(budget_line(), fractional, other_currency)
        self.assertEqual(report["status"], "clean")
        self.assertEqual(report["lines"][0]["computed_line_total"], "313.500")
        self.assertEqual(report["lines"][1]["computed_line_total"], "0.3")
        totals = {group["currency"]: group for group in report["totals_by_currency"]}
        self.assertEqual(totals["EUR"]["totals"]["line_total"]["known_subtotal"], "313.80")
        self.assertEqual(totals["DKK"]["totals"]["line_total"]["known_subtotal"], "313.50")
        self.assertEqual(len(report["totals_by_partner"]), 2)
        self.assertEqual(len(report["totals_by_work_package"]), 3)
        self.assertNotIn("grand_total", report)

    def test_explicit_tolerance_and_amount_containment(self) -> None:
        self.assertEqual(self.report(budget_line(line_total="313.51"))["status"], "clean")
        strict = self.report(budget_line(line_total="313.51"), tolerance=audit.Decimal("0.009"))
        self.assertIn("line_total_mismatch", self.codes(strict))
        violated = self.report(budget_line(eligible_cost="400", requested_contribution="500"))
        self.assertTrue({"eligible_exceeds_total", "request_exceeds_eligible", "contribution_mismatch"} <= self.codes(violated))
        no_derived_finance = self.report(budget_line(co_financing="17"))
        self.assertEqual(no_derived_finance["status"], "clean")
        self.assertEqual(no_derived_finance["lines"][0]["entered_values"]["co_financing"], "17")

    def test_unknown_amounts_remain_null_and_coverage_distinguishes_known_zero(self) -> None:
        unknown = budget_line(quantity="", line_total="", eligible_cost="", requested_contribution="", co_financing="")
        report = self.report(unknown)
        total = report["totals_by_currency"][0]["totals"]["line_total"]
        self.assertEqual(total, {"known_subtotal": None, "known_count": 0, "missing_count": 1, "invalid_count": 0, "complete": False})
        self.assertIsNone(report["lines"][0]["computed_line_total"])
        zero = budget_line(line_id="B2", quantity="0", line_total="0", eligible_cost="0", requested_contribution="0", co_financing="0")
        report = self.report(unknown, zero)
        total = report["totals_by_currency"][0]["totals"]["line_total"]
        self.assertEqual((total["known_subtotal"], total["known_count"], total["missing_count"], total["complete"]), ("0", 1, 1, False))

    def test_rejects_nonfinite_negative_ambiguous_and_excessive_numbers(self) -> None:
        for value in ["NaN", "sNaN", "Infinity", "-Infinity", "-1", "1,000", "1e999999", "0.0000000000001"]:
            with self.subTest(value=value):
                report = self.report(budget_line(line_total=value))
                self.assertIn("invalid_number", self.codes(report))
                self.assertIsNone(report["lines"][0]["entered_values"]["line_total"])
                self.assertEqual(report["totals_by_currency"][0]["totals"]["line_total"]["invalid_count"], 1)
                json.dumps(report, allow_nan=False)
        for value in ["1.01", "50", "-0.1", "NaN"]:
            with self.subTest(rate=value):
                report = self.report(budget_line(contribution_rate=value))
                self.assertTrue({"invalid_rate", "invalid_number"} & self.codes(report))
                self.assertIsNone(report["lines"][0]["computed_contribution"])

    def test_currency_validation_excludes_unallocated_money(self) -> None:
        for currency in ["", "eur", "EU", "EURO", "ZZZ", "XXX", "XTS"]:
            with self.subTest(currency=currency):
                report = self.report(budget_line(currency=currency))
                self.assertIn("invalid_currency", self.codes(report))
                self.assertEqual(report["totals_by_currency"], [])
                self.assertEqual(report["rows_without_valid_currency"], [2])

    def test_missing_evidence_and_unsourced_rates_are_explicit_blockers(self) -> None:
        report = self.report(budget_line(rule_source="", evidence_reference=""))
        self.assertIn("unsourced_rate", self.codes(report))
        self.assertIsNone(report["lines"][0]["computed_contribution"])
        missing = {issue["field"] for issue in report["issues"] if issue["code"] == "missing_fact"}
        self.assertTrue({"rule_source", "evidence_reference"} <= missing)
        report = self.report(budget_line(rule_source="TBD"))
        self.assertIn("placeholder", self.codes(report))
        self.assertIsNone(report["lines"][0]["computed_contribution"])

    def test_other_cost_methods_use_documented_basis_without_invented_quantity(self) -> None:
        other = budget_line(cost_method="lump_sum", quantity="", unit="", unit_cost="", contribution_rate="",
                            notes="Agreed package value; see the cited cost-method section and evidence")
        report = self.report(other)
        self.assertEqual(report["status"], "clean")
        self.assertIsNone(report["lines"][0]["computed_line_total"])
        self.assertIsNone(report["lines"][0]["computed_contribution"])
        self.assertIn("missing_cost_basis", self.codes(self.report({**other, "notes": ""})))
        self.assertIn("missing_unit", self.codes(self.report(budget_line(unit=""))))

    def test_duplicates_invalid_periods_and_template_markers_block_clean_review(self) -> None:
        report = self.report(budget_line(), budget_line())
        self.assertIn("duplicate_line", self.codes(report))
        self.assertEqual(self.report(budget_line(), budget_line(application_id="R2"))["status"], "clean")
        self.assertIn("reversed_period", self.codes(self.report(budget_line(period_end="2026-12-31"))))
        self.assertIn("invalid_date", self.codes(self.report(budget_line(period_end="2027-02-30"))))
        for value in ["EXAMPLE-REMOVE-01", "TBD", "{{partner}}", "unknown"]:
            self.assertIn("placeholder", self.codes(self.report(budget_line(line_id=value))))
        self.assertEqual(self.report(budget_line(description="Remove obsolete hardware", notes="Removal cost based on the cited quote"))["status"], "clean")
        template = SCRIPT.parent.parent / "assets/budget-lines.csv"
        report = audit.audit_csv(template)
        self.assertEqual(report["status"], "issues")
        self.assertIn("placeholder", self.codes(report))

    def test_input_structure_and_resource_limits_have_actionable_errors(self) -> None:
        for content in [b"name,amount\nthing,1\n", b"\xff", b"", (",".join(audit.COLUMNS) + "\nshort,row\n").encode()]:
            with self.subTest(content=content[:20]):
                self.csv_file.write_bytes(content)
                with self.assertRaises(audit.InputError):
                    audit.audit_csv(self.csv_file)
        self.write([budget_line(), budget_line(line_id="B2")])
        with patch.object(audit, "MAX_ROWS", 1), self.assertRaises(audit.InputError):
            audit.audit_csv(self.csv_file)
        with patch.object(audit, "MAX_BYTES", 4), self.assertRaises(audit.InputError):
            audit.audit_csv(self.csv_file)
        for tolerance in ["NaN", "-0.1", "nonsense"]:
            with self.assertRaises(audit.InputError):
                audit.audit_csv(self.csv_file, tolerance)

    def test_cli_exit_codes_json_output_help_and_input_preservation(self) -> None:
        self.write([budget_line()])
        original = self.csv_file.read_bytes()
        output = self.folder / "report.json"
        run = subprocess.run([sys.executable, str(SCRIPT), str(self.csv_file), "--output", str(output)], capture_output=True, text=True, check=False)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout), json.loads(output.read_text(encoding="utf-8")))
        self.assertEqual(original, self.csv_file.read_bytes())
        self.write([budget_line(eligible_cost="")])
        run = subprocess.run([sys.executable, str(SCRIPT), str(self.csv_file)], capture_output=True, text=True, check=False)
        self.assertEqual((run.returncode, json.loads(run.stdout)["status"]), (1, "issues"))
        for args in [[str(self.folder / "missing.csv")], [str(self.csv_file), "--output", str(self.csv_file)]]:
            run = subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, check=False)
            self.assertEqual((run.returncode, json.loads(run.stdout)["status"]), (2, "input_error"))
        help_run = subprocess.run([sys.executable, str(SCRIPT), "--help"], capture_output=True, text=True, check=False)
        self.assertEqual(help_run.returncode, 0)
        self.assertIn("not programme eligibility", help_run.stdout)
        self.assertIn("default: 0.01", help_run.stdout)


if __name__ == "__main__":
    unittest.main()
