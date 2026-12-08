#!/usr/bin/env python3
"""Audit a proposal budget CSV locally using decimal arithmetic and explicit evidence.

This checks entered arithmetic and completeness, not programme eligibility,
source authenticity, tax treatment, workbook formula integrity or human approval.
It performs no network, application, file-upload, email or submission operations.
"""

from __future__ import annotations

import argparse
import csv
from datetime import date
from decimal import Decimal, InvalidOperation, localcontext
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile


COLUMNS = (
    "line_id", "application_id", "partner_record_id", "work_package",
    "cost_category", "description", "cost_method", "quantity", "unit", "unit_cost",
    "currency", "line_total", "eligible_cost", "contribution_rate", "requested_contribution",
    "co_financing", "vat_treatment", "period_start", "period_end", "rule_source",
    "evidence_reference", "assumption_status", "owner", "notes",
)
AMOUNT_FIELDS = ("line_total", "eligible_cost", "requested_contribution", "co_financing")
NUMBER_FIELDS = ("quantity", "unit_cost", *AMOUNT_FIELDS, "contribution_rate")
REQUIRED_TEXT = ("line_id", "application_id", "partner_record_id", "work_package", "cost_category", "description", "cost_method", "vat_treatment", "rule_source", "evidence_reference", "assumption_status", "owner")
MAX_BYTES, MAX_ROWS, MAX_CELL_CHARS = 8_388_608, 5_000, 16_000
DEFAULT_TOLERANCE = Decimal("0.01")
# Uppercase template markers must not mistake ordinary "remove old equipment" prose for a placeholder.
MARKER = re.compile(
    r"(?<![A-Za-z0-9])(?:EXAMPLE|REMOVE)(?![A-Za-z0-9])"
    r"|(?i:\b(?:TODO|TBD|TBC|PLACEHOLDER|FILL_ME|YOUR_[A-Z0-9_]+|illustrative_only)\b|\{\{[^}]+\}\}|<[^>]+>)"
)
UNKNOWN = {"unknown", "unverified", "not known", "not specified", "to be confirmed", "example", "remove", "?"}
CURRENCY_SOURCE = "https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml"
CURRENCY_PUBLISHED = "2026-09-17"
# Assigned codes read from the ISO 4217 maintenance agency's List One on 2026-12-07.
# XTS (testing) and XXX (no currency) cannot label an actual proposal money total.
CURRENCIES = frozenset("""
AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BOV BRL BSD BTN
BWP BYN BZD CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CUP CVE CZK DJF DKK DOP DZD
EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR
IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL
LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK
NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD
SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX
USD USN UYI UYU UYW UZS VED VES VND VUV WST XAD XAF XAG XAU XBA XBB XBC XBD XCD
XCG XDR XOF XPD XPF XPT XSU XUA YER ZAR ZMW ZWG
""".split())


class InputError(ValueError):
    """The file or command cannot be interpreted as the supported budget input."""


def decimal_text(value: Decimal | None) -> str | None:
    """Serialize money losslessly as a decimal string, preserving unknown values."""
    return None if value is None else format(Decimal(0) if value == 0 else value, "f")


def number(raw: str) -> Decimal:
    """Parse a finite nonnegative bounded decimal without locale or percent guesses."""
    if len(raw) > 80:
        raise ValueError("Number is too long")
    try:
        value = Decimal(raw)
    except InvalidOperation as error:
        raise ValueError("Use a decimal number with a dot; no separators or percent signs") from error
    if not value.is_finite():
        raise ValueError("NaN and infinity are not monetary or quantity values")
    if value < 0:
        raise ValueError("Negative amounts, quantities and rates require a separate documented correction workflow")
    if not re.fullmatch(r"[+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", raw):
        raise ValueError("Use an unambiguous nonnegative decimal number")
    if len(value.as_tuple().digits) > 36 or not -12 <= value.as_tuple().exponent <= 12 or value.adjusted() > 24:
        raise ValueError("Number exceeds supported precision: 36 digits, 12 fractional places, magnitude below 1e25")
    return value


def read_csv(path: Path) -> list[tuple[int, dict[str, str]]]:
    """Read a bounded UTF-8 CSV with the exact supported columns and regular rows."""
    if not path.is_file():
        raise InputError("Input must be an existing regular CSV file")
    with path.open("rb") as stream:
        content = stream.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise InputError(f"CSV exceeds the {MAX_BYTES}-byte limit")
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise InputError("CSV must use UTF-8; export the spreadsheet as UTF-8 CSV") from error
    if "\0" in text:
        raise InputError("CSV contains a NUL character")
    previous_limit = csv.field_size_limit(MAX_CELL_CHARS)
    try:
        reader = csv.DictReader(io.StringIO(text, newline=""), strict=True)
        header = reader.fieldnames or []
        missing, extra = sorted(set(COLUMNS) - set(header)), sorted(set(header) - set(COLUMNS))
        if missing or extra or len(header) != len(set(header)):
            raise InputError(f"Invalid budget columns. Missing: {missing}; unexpected: {extra}; duplicate headers are not allowed. Use assets/budget-lines.csv.")
        rows = []
        for row in reader:
            if None in row or any(value is None for value in row.values()):
                raise InputError(f"CSV row ending at line {reader.line_num} has a different number of cells than the header")
            clean = {key: value.strip() for key, value in row.items()}
            if not any(clean.values()):
                continue
            rows.append((reader.line_num, clean))
            if len(rows) > MAX_ROWS:
                raise InputError(f"CSV exceeds the {MAX_ROWS}-row limit")
        if not rows:
            raise InputError("CSV contains no budget lines")
        return rows
    except csv.Error as error:
        raise InputError(f"CSV cannot be parsed: {error}") from error
    finally:
        csv.field_size_limit(previous_limit)


def analyse_line(row: dict[str, str], row_number: int, tolerance: Decimal) -> dict:
    """Check one line without treating missing facts as zero or deriving co-finance."""
    issues: list[dict] = []

    def flag(field: str, code: str, message: str) -> None:
        issues.append({"severity": "blocking", "row": row_number, "line_id": row["line_id"] or None,
                       "field": field, "code": code, "message": message})

    placeholders = {field for field, value in row.items() if MARKER.search(value) or value.casefold() in UNKNOWN}
    for field in sorted(placeholders):
        flag(field, "placeholder", "Replace the example, placeholder or unresolved fact with reviewed information; do not assume zero")
    for field in REQUIRED_TEXT:
        if not row[field]:
            flag(field, "missing_fact", "This traceability fact is missing")
    method = row["cost_method"]
    if method == "quantity_rate" and not row["unit"]:
        flag("unit", "missing_unit", "Specify the actual quantity unit; hours, days and person-months are not interchangeable")
    if method and method != "quantity_rate" and not row["notes"]:
        flag("notes", "missing_cost_basis", "Document this cost method's calculation basis; quantity/rate arithmetic is not assumed")
    currency = row["currency"] if row["currency"] in CURRENCIES else None
    if currency is None:
        flag("currency", "invalid_currency", "Use an uppercase assigned currency code from the documented offline snapshot; verify new/historic codes separately. Missing, XTS and XXX are not money currencies")
    values, states = {}, {}
    for field in NUMBER_FIELDS:
        if not row[field]:
            values[field], states[field] = None, "missing"
            if field in AMOUNT_FIELDS or (method == "quantity_rate" and field in {"quantity", "unit_cost"}):
                flag(field, "missing_amount", "Value is unknown; blank is not zero")
            continue
        try:
            values[field], states[field] = number(row[field]), "known"
        except ValueError as error:
            values[field], states[field] = None, "invalid"
            flag(field, "invalid_number", str(error))
    rate = values["contribution_rate"]
    if rate is not None and rate > 1:
        flag("contribution_rate", "invalid_rate", "Enter a decimal fraction from 0 to 1, for example 0.5 for 50%; never enter 50")
        values["contribution_rate"], states["contribution_rate"], rate = None, "invalid", None
    sourced_rate = rate is not None and bool(row["rule_source"]) and "rule_source" not in placeholders
    if rate is not None and not sourced_rate:
        flag("rule_source", "unsourced_rate", "A contribution rate is not applied without an explicit non-placeholder programme rule source")
    computed_cost, computed_request = None, None
    if method == "quantity_rate" and values["quantity"] is not None and values["unit_cost"] is not None:
        computed_cost = values["quantity"] * values["unit_cost"]
        if values["line_total"] is not None and abs(values["line_total"] - computed_cost) > tolerance:
            flag("line_total", "line_total_mismatch", f"Quantity × unit cost = {decimal_text(computed_cost)}; entered total differs by more than {decimal_text(tolerance)}")
    if values["eligible_cost"] is not None and values["line_total"] is not None and values["eligible_cost"] > values["line_total"]:
        flag("eligible_cost", "eligible_exceeds_total", "Eligible cost exceeds the stated economic line total")
    if values["requested_contribution"] is not None and values["eligible_cost"] is not None and values["requested_contribution"] > values["eligible_cost"]:
        flag("requested_contribution", "request_exceeds_eligible", "Requested contribution exceeds the stated eligible cost")
    if sourced_rate and values["eligible_cost"] is not None:
        computed_request = values["eligible_cost"] * rate
        if values["requested_contribution"] is not None and abs(values["requested_contribution"] - computed_request) > tolerance:
            flag("requested_contribution", "contribution_mismatch", f"Eligible cost × entered rate = {decimal_text(computed_request)}. Reconcile caps/adjustments explicitly; no universal rate is inferred")
    periods = {}
    for field in ("period_start", "period_end"):
        if not row[field]:
            flag(field, "missing_period", "The budget cost period is missing")
        else:
            try:
                if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", row[field]):
                    raise ValueError()
                periods[field] = date.fromisoformat(row[field])
            except ValueError:
                flag(field, "invalid_date", "Use a real date in YYYY-MM-DD format")
    if len(periods) == 2 and periods["period_end"] < periods["period_start"]:
        flag("period_end", "reversed_period", "Cost period ends before it starts")
    return {"row": row_number, "line_id": row["line_id"] or None, "application_id": row["application_id"] or None,
            "partner_record_id": row["partner_record_id"] or None, "work_package": row["work_package"] or None,
            "currency": currency, "cost_method": method or None, "values": values, "states": states,
            "computed_line_total": computed_cost, "computed_contribution": computed_request,
            "assumption_status": row["assumption_status"] or None, "issues": issues}


def grouped_totals(lines: list[dict], dimensions: tuple[str, ...]) -> list[dict]:
    """Report entered known subtotals and coverage, never summing unlike currencies."""
    groups: dict[tuple, list[dict]] = {}
    for line in lines:
        if line["currency"] is not None:
            groups.setdefault(tuple(line[field] for field in dimensions), []).append(line)
    results = []
    for key, members in sorted(groups.items(), key=lambda item: tuple(value or "" for value in item[0])):
        totals = {}
        for field in AMOUNT_FIELDS:
            known = [line["values"][field] for line in members if line["states"][field] == "known"]
            totals[field] = {"known_subtotal": decimal_text(sum(known, Decimal(0))) if known else None,
                             "known_count": len(known), "missing_count": sum(line["states"][field] == "missing" for line in members),
                             "invalid_count": sum(line["states"][field] == "invalid" for line in members),
                             "complete": len(known) == len(members)}
        results.append({**dict(zip(dimensions, key)), "row_count": len(members),
                        "flagged_rows": sum(bool(line["issues"]) for line in members), "totals": totals})
    return results


def audit_csv(path: Path, tolerance: Decimal = DEFAULT_TOLERANCE) -> dict:
    """Audit the complete CSV and return a serializable report without changing input."""
    try:
        tolerance = number(str(tolerance))
    except ValueError as error:
        raise InputError(f"Invalid comparison tolerance: {error}") from error
    rows = read_csv(path)
    with localcontext() as context:
        context.prec = 100  # Bounded 36-digit inputs and products/sums remain exact.
        lines, seen = [], {}
        for row_number, row in rows:
            line = analyse_line(row, row_number, tolerance)
            key = (row["application_id"], row["line_id"])
            if all(key) and key in seen:
                line["issues"].append({"severity": "blocking", "row": row_number, "line_id": row["line_id"], "field": "line_id",
                                       "code": "duplicate_line", "message": f"Line ID repeats within the application; first seen at CSV row {seen[key]}. Subtotals may double-count it"})
            else:
                seen[key] = row_number
            lines.append(line)
        issues = [issue for line in lines for issue in line["issues"]]
        report = {"schema_version": 1, "tool": "relations-budget-audit", "status": "issues" if issues else "clean",
                  "scope": "Arithmetic and completeness only; not eligibility, source verification, tax advice, workbook validation or approval",
                  "tolerance": decimal_text(tolerance), "tolerance_basis": "Absolute per-comparison tolerance; no universal currency rounding rule is applied",
                  "row_count": len(lines), "issue_count": len(issues), "blocking_issue_count": len(issues), "issues": issues,
                  "currency_snapshot": {"source": CURRENCY_SOURCE, "published": CURRENCY_PUBLISHED, "checked": "2026-12-07"},
                  "totals_basis": "Entered valid amounts only, including flagged rows; inspect coverage and issues before use. No exchange conversion or co-financing derivation",
                  "totals_by_currency": grouped_totals(lines, ("currency",)),
                  "totals_by_partner": grouped_totals(lines, ("application_id", "partner_record_id", "currency")),
                  "totals_by_work_package": grouped_totals(lines, ("application_id", "work_package", "currency")),
                  "rows_without_valid_currency": [line["row"] for line in lines if line["currency"] is None], "lines": []}
        for line in lines:
            report["lines"].append({key: value for key, value in line.items() if key not in {"values", "issues", "computed_line_total", "computed_contribution"}} | {
                "entered_values": {field: decimal_text(value) for field, value in line["values"].items()},
                "computed_line_total": decimal_text(line["computed_line_total"]),
                "computed_contribution": decimal_text(line["computed_contribution"]), "issue_count": len(line["issues"])})
    return report


def write_report(path: Path, content: str, input_path: Path) -> None:
    """Write the requested report atomically, never over the source budget file."""
    if path.resolve() == input_path.resolve():
        raise InputError("Report output must not overwrite the input CSV")
    handle, temporary = tempfile.mkstemp(prefix=".budget-audit-", dir=path.parent)
    try:
        with os.fdopen(handle, "w", encoding="utf-8", newline="\n") as stream:
            stream.write(content)
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


def main(argv: list[str] | None = None) -> int:
    """Emit JSON and use exit 0 for clean checks, 1 for issues, 2 for input errors."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="Exit codes: 0 clean arithmetic/completeness checks; 1 blocking findings; 2 input/output error.\n"
               "Use assets/budget-lines.csv columns. Blank money remains unknown. quantity_rate uses quantity × unit_cost;\n"
               "other cost methods require a documented basis in notes and may leave quantity/unit/unit_cost blank.\n"
               "A contribution rate is a decimal 0..1 and is applied only with rule_source. No universal overhead,\n"
               "co-financing, exchange rate, eligibility or tax rule is inferred. Totals stay separate by currency.\n"
               "Remove all example rows. Sources/evidence are checked for presence, not independently verified.\n"
               f"Limits: UTF-8 CSV, {MAX_BYTES} bytes, {MAX_ROWS} rows, {MAX_CELL_CHARS} characters per cell.")
    parser.add_argument("csv_file", type=Path, help="Budget CSV using the bundled budget-lines.csv header")
    parser.add_argument("--tolerance", default="0.01", help="Explicit absolute decimal comparison tolerance (default: 0.01; use 0 for exact)")
    parser.add_argument("--output", type=Path, help="Also save the JSON report here; stdout always receives the report")
    args = parser.parse_args(argv)
    try:
        report = audit_csv(args.csv_file, args.tolerance)
        content = json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
        if args.output is not None:
            write_report(args.output, content, args.csv_file)
        code = 1 if report["issue_count"] else 0
    except (InputError, OSError) as error:
        report = {"schema_version": 1, "tool": "relations-budget-audit", "status": "input_error", "error": str(error)}
        content, code = json.dumps(report, indent=2, ensure_ascii=False) + "\n", 2
    sys.stdout.write(content)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
