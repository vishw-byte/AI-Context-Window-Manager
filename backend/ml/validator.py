"""
Constraint and requirement validator for prompt compression.
Validates that essential constraints, numerical quantities, numeric boundaries,
formulas, exception types, function identifiers, parameters, prohibitions,
test-case counts, and required output formats and sections are strictly preserved.

NOTE: This structural validator checks for presence and integrity of critical
requirements and constraints. Full semantic equivalence requires formal review.
"""
import logging
import re
from typing import Optional

logger = logging.getLogger("ConstraintValidator")

WORD_TO_NUM = {
    "zero": 0,
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
}


class ConstraintValidator:
    """
    Comprehensive requirement validator for prompt compression.
    Inspects candidate compressed prompts against original prompts and constraint
    segments to detect missing critical requirements across distinct functional categories.
    """

    FORMAT_KEYWORDS = [
        "json",
        "markdown",
        "table",
        "yaml",
        "csv",
        "html",
        "pydantic",
        "dataclass",
        "camelcase",
        "snake_case",
        "openapi",
        "graphql",
    ]

    @classmethod
    def extract_key_requirements(
        cls, original_prompt: str, constraint_segments: Optional[list[str]] = None
    ) -> dict:
        """
        Extract critical requirements individually across distinct functional categories:
        - complexities (e.g. O(log n), O(1))
        - test_case_counts (e.g., exactly 4 test cases, at least 3 test cases)
        - boundaries (e.g., between 0 and 100 inclusive, price >= 0, at least one mark)
        - formulas (e.g., sum(marks) / len(marks), price * (1 - discount / 100))
        - errors (e.g., ValueError, KeyError)
        - http_errors (e.g., 403, 404, 500)
        - code_identifiers (e.g., calculate_average, calculate_discount)
        - parameters (e.g., marks)
        - prohibitions (e.g., do not use external libraries)
        - output_ordering (e.g., Python code first, followed by table)
        - table_contents (e.g., table with test cases and expected results)
        - sections (e.g., ### Overview, ### Findings)
        - formats (e.g., table, json)
        - quoted_keys (e.g., "vulnerability_type")
        - quantities (e.g., 256MB, 30 seconds)
        """
        combined = original_prompt
        if constraint_segments:
            combined = combined + " " + " ".join(constraint_segments)

        lower_combined = combined.lower()

        # 1. Asymptotic complexities (e.g. O(log n), O(1), O(n))
        complexities = set(re.findall(r"\bO\([^)]+\)", combined, flags=re.IGNORECASE))

        # 2. Test-case counts with modifiers (e.g., "exactly 4 test cases", "at least 3 test cases")
        test_case_counts = []
        tc_matches = re.finditer(
            r"\b(exactly|at\s+least|at\s+most|minimum(?:\s+of)?|maximum(?:\s+of)?)?\s*(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:distinct\s+|unit\s+)?test\s*cases?\b",
            combined,
            flags=re.IGNORECASE,
        )
        for m in tc_matches:
            mod_raw = (m.group(1) or "").strip().lower()
            if "least" in mod_raw or "min" in mod_raw:
                modifier = "at_least"
            elif "most" in mod_raw or "max" in mod_raw:
                modifier = "at_most"
            else:
                modifier = "exact"

            num_raw = m.group(2).lower()
            num_val = WORD_TO_NUM.get(num_raw, int(num_raw) if num_raw.isdigit() else 0)
            raw_text = m.group(0).strip()
            if not any(tc["count"] == num_val and tc["modifier"] == modifier for tc in test_case_counts):
                test_case_counts.append({
                    "count": num_val,
                    "modifier": modifier,
                    "raw": raw_text,
                })

        # 3. Numeric boundaries and relational constraints
        boundaries = []

        # 3a. Explicit range phrases: e.g. "between 0 and 100 inclusive"
        range_phrases = re.finditer(
            r"\b(?:between|from)\s+(\d+(?:\.\d+)?)\s+(?:and|to|through)\s+(\d+(?:\.\d+)?)(?:\s+(inclusive|exclusive))?\b",
            combined,
            flags=re.IGNORECASE,
        )
        for rp in range_phrases:
            start_v = rp.group(1)
            end_v = rp.group(2)
            inc_flag = bool(rp.group(3) and rp.group(3).lower() == "inclusive")
            # If prompt says "inclusive" anywhere near the boundary
            if "inclusive" in combined[rp.start():rp.end() + 15].lower():
                inc_flag = True
            boundaries.append({
                "type": "range",
                "start": start_v,
                "end": end_v,
                "inclusive": inc_flag,
                "raw": rp.group(0).strip(),
            })

        # 3b. Range expressions: e.g. 0 <= discount <= 100
        ranges = re.finditer(
            r"\b(\d+(?:\.\d+)?)\s*(<=|<)\s*([a-zA-Z0-9_]+)\s*(<=|<)\s*(\d+(?:\.\d+)?)\b",
            combined,
        )
        for r_expr in ranges:
            start_v = r_expr.group(1)
            end_v = r_expr.group(5)
            inc_flag = (r_expr.group(2) == "<=" and r_expr.group(4) == "<=")
            boundaries.append({
                "type": "range",
                "start": start_v,
                "end": end_v,
                "inclusive": inc_flag,
                "raw": r_expr.group(0).strip(),
            })

        # 3c. Single boundary inequalities: e.g. price >= 0
        inequalities = re.findall(
            r"\b[a-zA-Z0-9_]+\s*(?:>=|<=|>|<|==)\s*\d+(?:\.\d+)?\b",
            combined,
        )
        for ineq in inequalities:
            clean_ineq = re.sub(r"\s+", "", ineq)
            boundaries.append({
                "type": "inequality",
                "expr": clean_ineq,
                "raw": ineq.strip(),
            })

        # 3d. Minimum collection size: e.g. "at least one mark", "at least 1 item", "non-empty"
        min_size_matches = re.finditer(
            r"\b(?:at\s+least\s+(one|1)|minimum\s+(?:of\s+)?(one|1))\s+([a-zA-Z_]+)\b",
            combined,
            flags=re.IGNORECASE,
        )
        for msm in min_size_matches:
            target_item = msm.group(3).lower()
            boundaries.append({
                "type": "min_size",
                "min_count": 1,
                "item": target_item,
                "raw": msm.group(0).strip(),
            })

        # Deduplicate boundaries by canonical properties
        unique_boundaries = []
        for b in boundaries:
            b_key = (b.get("type"), b.get("start"), b.get("end"), b.get("expr"), b.get("item"))
            if not any(
                (ub.get("type"), ub.get("start"), ub.get("end"), ub.get("expr"), ub.get("item")) == b_key
                for ub in unique_boundaries
            ):
                unique_boundaries.append(b)
        boundaries = unique_boundaries

        # 4. Mathematical formulas (e.g., sum(marks) / len(marks), price * (1 - discount / 100))
        formulas = set()

        # 4a. Formulas with explicit cue word ("using the formula `...`", "formula: ...")
        explicit_formula_matches = re.findall(
            r"(?:using\s+the\s+formula|formula(?:\s+is|:)?)\s*[`'\"]?([^`'\"\n.,;]+)[`'\"]?",
            combined,
            flags=re.IGNORECASE,
        )
        for efm in explicit_formula_matches:
            clean_f = efm.strip(" `'\".")
            if any(op in clean_f for op in ["/", "*", "+", "-", "%", "**"]):
                if not re.match(r"^[a-zA-Z]+-[a-zA-Z0-9]+$", clean_f):
                    formulas.add(clean_f)

        # 4b. Backticked expressions containing arithmetic operators
        backticked_matches = re.findall(r"`([^`]+)`", combined)
        for bm in backticked_matches:
            bm_clean = bm.strip()
            if any(op in bm_clean for op in ["/", "*", "+", "%", "**"]):
                if not re.match(r"^[a-zA-Z]+-[a-zA-Z0-9]+$", bm_clean):
                    formulas.add(bm_clean)
            elif "-" in bm_clean and not re.match(r"^[a-zA-Z]+-[a-zA-Z0-9]+$", bm_clean):
                if re.search(r"[\w\)]+\s*-\s*[\w\(]", bm_clean):
                    formulas.add(bm_clean)

        # 4c. Arithmetic expressions with function calls e.g. sum(marks) / len(marks)
        fn_arith = re.findall(
            r"\b(?:[a-zA-Z0-9_]+\([^)]*\)|[a-zA-Z0-9_]+)\s*[\*\/]\s*(?:[a-zA-Z0-9_]+\([^)]*\)|\(?[a-zA-Z0-9_\s\*\+\-\/\.]+\)?)",
            combined,
        )
        for fa in fn_arith:
            fa_clean = fa.strip(" .\r\n\t")
            if len(fa_clean) >= 3 and any(op in fa_clean for op in ["*", "/"]):
                formulas.add(fa_clean)

        # 4d. Algebraic expressions with parentheses e.g. price * (1 - discount / 100)
        alg = re.findall(
            r"\b[a-zA-Z0-9_]+\s*[\*\+\-\/]\s*\([a-zA-Z0-9_\s\*\+\-\/\.]+\)",
            combined,
        )
        for a in alg:
            a_clean = a.strip(" .\r\n\t")
            if len(a_clean) >= 5:
                formulas.add(a_clean)

        # 5. Error and Exception types
        errors = set(re.findall(r"\b[A-Z][a-zA-Z0-9]*(?:Error|Exception)\b", combined))
        http_errors = set(re.findall(r"\bHTTP(?:Exception)?\s+(?:with\s+status\s+(?:code\s+)?)?(\d{3})\b", combined, re.IGNORECASE))

        # 6. Function and code identifiers and parameters
        code_identifiers = set()
        parameters = set()

        # 6a. Function definitions with parameters e.g. calculate_average(marks)
        fn_param_matches = re.findall(
            r"\b(?:named|function|def)\s+[`'\"]?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)[`'\"]?",
            combined,
            flags=re.IGNORECASE,
        )
        for fn_name, params in fn_param_matches:
            if len(fn_name) > 2 and fn_name not in ("the", "a", "an"):
                code_identifiers.add(fn_name)
            for p in re.findall(r"\b[a-zA-Z_][a-zA-Z0-9_]*\b", params):
                if p not in ("self", "cls", "list", "dict", "int", "float", "str", "bool"):
                    parameters.add(p)

        # 6b. Backticked function call or identifier e.g. `calculate_average(marks)`
        bt_fn_matches = re.findall(r"`([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)`", combined)
        for fn_name, params in bt_fn_matches:
            if len(fn_name) > 2:
                code_identifiers.add(fn_name)
            for p in re.findall(r"\b[a-zA-Z_][a-zA-Z0-9_]*\b", params):
                if p not in ("self", "cls", "list", "dict", "int", "float", "str", "bool"):
                    parameters.add(p)

        # 6c. General snake_case identifiers
        snake_matches = re.findall(r"\b[a-z][a-z0-9]*_[a-z0-9_]+\b", combined)
        for sm in snake_matches:
            if len(sm) > 3 and sm not in ("do_not", "e_g", "i_e"):
                code_identifiers.add(sm)

        # 7. Prohibitions (e.g. "Do not use external libraries", "Without using external libraries")
        prohibitions = []
        proh_patterns = [
            r"\b(do\s+not|must\s+not|never|cannot|should\s+not|no)\s+(?:use|import|include|rely\s+on|call|alter|modify)\s+([^,;.\n]+)",
            r"\bwithout\s+(?:using\s+)?(?:any\s+)?([^,;.\n]+)",
            r"\b(?:prohibit(?:ed)?|avoid|forbid(?:den)?)\s+([^,;.\n]+)",
        ]
        for pat in proh_patterns:
            for m in re.finditer(pat, combined, re.IGNORECASE):
                raw = m.group(0).strip(" .")
                target = m.group(len(m.groups())).strip(" .").lower()
                target_cleaned = re.sub(r"\s+for\s+(?:the\s+)?calculation|\s+for\s+this.*", "", target).strip()
                if len(target_cleaned) >= 3:
                    if not any(p["target"] == target_cleaned for p in prohibitions):
                        prohibitions.append({
                            "raw": raw,
                            "target": target_cleaned,
                        })

        # 8. Output format, ordering, and structural contents
        output_ordering = None
        table_contents = []

        # Ordering requirement e.g. "Return the Python code first, followed by a table"
        order_match = re.search(
            r"\b(?:return|output|provide)?\s*(?:the\s+)?([a-zA-Z]+\s+code|code)\s+first,?\s+(?:followed\s+by|then)\s+(?:a\s+)?([a-zA-Z]+)",
            combined,
            re.IGNORECASE,
        )
        if order_match:
            output_ordering = {
                "first": order_match.group(1).strip().lower(),
                "second": order_match.group(2).strip().lower(),
                "raw": order_match.group(0).strip(),
            }

        # Table content requirements: e.g. "table containing all 4 test cases and their expected results"
        table_match = re.search(
            r"\btable\s+(?:containing|with|including)\s+([^.\n;]+)",
            combined,
            re.IGNORECASE,
        )
        if table_match:
            content_desc = table_match.group(1).lower()
            if "test case" in content_desc or "tests" in content_desc:
                table_contents.append("test cases")
            if "expected result" in content_desc or "expected output" in content_desc:
                table_contents.append("expected results")

        # 9. Format specifications
        formats = set()
        for fmt in cls.FORMAT_KEYWORDS:
            if re.search(rf"\b{fmt}\b", lower_combined):
                formats.add(fmt)

        # 10. Required Markdown sections / Headers (e.g. ### Overview, ### Findings)
        sections = set()
        header_matches = re.findall(r"###?\s+([A-Za-z0-9\s]+?)(?:\n|$|,)", combined)
        for h in header_matches:
            h_clean = h.strip()
            if h_clean and 2 < len(h_clean) < 40:
                sections.add(h_clean)

        section_list_match = re.search(
            r"sections?:\s*([A-Za-z0-9,\s]+?)(?:\.|$|\n)",
            combined,
            re.IGNORECASE,
        )
        if section_list_match:
            parts = [p.strip().strip(", and") for p in re.split(r",|\band\b", section_list_match.group(1)) if p.strip()]
            for p in parts:
                if 3 <= len(p) <= 30:
                    sections.add(p)

        # 11. Quoted schema keys
        quoted = re.findall(r"[\"']([a-zA-Z0-9_\-]+)[\"']", combined)
        quoted_keys = set(q for q in quoted if len(q) > 2)

        # 12. Quantities with units (e.g., 256MB, 30 seconds, 1000 requests)
        quantities = set(complexities)
        unit_numbers = re.findall(
            r"\b\d+(?:\.\d+)?\s*(?:mb|gb|kb|ms|seconds|minutes|requests|threads|attempts|records|words|items)\b",
            combined,
            flags=re.IGNORECASE,
        )
        for un in unit_numbers:
            quantities.add(un.strip())

        return {
            "complexities": list(complexities),
            "test_case_counts": test_case_counts,
            "boundaries": boundaries,
            "formulas": list(formulas),
            "errors": list(errors),
            "http_errors": list(http_errors),
            "code_identifiers": list(code_identifiers),
            "parameters": list(parameters),
            "prohibitions": prohibitions,
            "output_ordering": output_ordering,
            "table_contents": table_contents,
            "sections": list(sections),
            "formats": list(formats),
            "quoted_keys": list(quoted_keys),
            "quantities": list(quantities),
        }

    @classmethod
    def validate_preservation(
        cls,
        original_prompt: str,
        candidate_prompt: str,
        constraint_segments: Optional[list[str]] = None,
    ) -> tuple[bool, list[str]]:
        """
        Verify that critical technical constraints, quantities, boundaries, formulas,
        error conditions, and output formats from the original prompt are preserved.

        Returns:
            (is_valid, missing_critical)
            - is_valid: True ONLY if all mandatory checks pass.
            - missing_critical: List of human-readable descriptions of failed requirements.
        """
        detailed = cls.validate_comprehensive(original_prompt, candidate_prompt, constraint_segments)
        return detailed["is_valid"], detailed["missing_critical"]

    @classmethod
    def validate_comprehensive(
        cls,
        original_prompt: str,
        candidate_prompt: str,
        constraint_segments: Optional[list[str]] = None,
    ) -> dict:
        """
        Comprehensive requirement validator that evaluates candidate preservation
        across all categories and provides detailed debugging breakdown.
        """
        if not candidate_prompt or not candidate_prompt.strip():
            return {
                "is_valid": False,
                "missing_critical": ["Candidate prompt is empty."],
                "passed_checks": [],
                "failed_checks": ["Candidate prompt is empty."],
                "needs_semantic_review": [],
                "checks": {},
                "extracted_requirements": {},
                "total_requirements_checked": 0,
                "debug_summary": "Validation failed: Candidate prompt is empty.",
            }

        reqs = cls.extract_key_requirements(original_prompt, constraint_segments)
        cand_lower = candidate_prompt.lower()
        cand_no_spaces = re.sub(r"\s+", "", cand_lower)

        missing_critical: list[str] = []
        passed_checks: list[str] = []
        failed_checks: list[str] = []
        needs_semantic_review: list[str] = []
        checks_performed = {}

        # 1. Validate Test-Case Counts (with whole-number and modifier matching)
        checks_performed["test_case_counts"] = len(reqs["test_case_counts"])
        if reqs["test_case_counts"]:
            # Extract candidate test counts
            cand_tc_matches = list(re.finditer(
                r"\b(exactly|at\s+least|at\s+most|minimum(?:\s+of)?|maximum(?:\s+of)?)?\s*(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:distinct\s+|unit\s+)?test\s*cases?\b",
                candidate_prompt,
                re.IGNORECASE,
            ))
            cand_counts = []
            for m in cand_tc_matches:
                m_raw = (m.group(1) or "").strip().lower()
                c_mod = "at_least" if ("least" in m_raw or "min" in m_raw) else "at_most" if ("most" in m_raw or "max" in m_raw) else "exact"
                c_num_raw = m.group(2).lower()
                c_num = WORD_TO_NUM.get(c_num_raw, int(c_num_raw) if c_num_raw.isdigit() else 0)
                cand_counts.append({"count": c_num, "modifier": c_mod})

            for tc in reqs["test_case_counts"]:
                target_count = tc["count"]
                modifier = tc["modifier"]
                raw_desc = tc["raw"]

                matched = False
                if cand_counts:
                    has_exact_match = any(cc["count"] == target_count for cc in cand_counts)
                    has_contradiction = any(cc["count"] != target_count for cc in cand_counts)
                    if modifier == "exact":
                        if has_exact_match and not has_contradiction:
                            matched = True
                    elif modifier == "at_least":
                        if any(cc["count"] >= target_count for cc in cand_counts):
                            matched = True
                    elif modifier == "at_most":
                        if any(cc["count"] <= target_count for cc in cand_counts):
                            matched = True

                if not matched and not cand_counts:
                    # Fallback whole-number regex check for exact count phrase
                    word_equiv = [k for k, v in WORD_TO_NUM.items() if v == target_count]
                    patterns = [
                        rf"\b{target_count}\s+(?:distinct\s+|unit\s+)?test\s*cases?\b",
                        rf"\b{target_count}\s+(?:unit\s+)?tests?\b",
                    ]
                    for w in word_equiv:
                        patterns.append(rf"\b{w}\s+(?:distinct\s+|unit\s+)?test\s*cases?\b")
                        patterns.append(rf"\b{w}\s+(?:unit\s+)?tests?\b")

                    for pat in patterns:
                        if re.search(pat, cand_lower):
                            matched = True
                            break

                if matched:
                    passed_checks.append(f"Test case count: {raw_desc}")
                else:
                    msg = f"Test case count: requires {raw_desc}."
                    missing_critical.append(msg)
                    failed_checks.append(msg)

        # 2. Validate Exceptions & Error Types (with word boundaries)
        checks_performed["errors"] = len(reqs["errors"]) + len(reqs["http_errors"])
        for err in reqs["errors"]:
            if re.search(rf"\b{re.escape(err)}\b", candidate_prompt, re.IGNORECASE):
                passed_checks.append(f"Exception type: '{err}'")
            else:
                msg = f"Exception type: '{err}'."
                missing_critical.append(msg)
                failed_checks.append(msg)

        for code in reqs["http_errors"]:
            if re.search(rf"\b{re.escape(code)}\b", candidate_prompt):
                passed_checks.append(f"HTTP status code: '{code}'")
            else:
                msg = f"HTTP status code: '{code}'."
                missing_critical.append(msg)
                failed_checks.append(msg)

        # 3. Validate Function Identifiers & Parameters
        checks_performed["identifiers"] = len(reqs["code_identifiers"]) + len(reqs["parameters"])
        for ident in reqs["code_identifiers"]:
            if re.search(rf"\b{re.escape(ident)}\b", candidate_prompt, re.IGNORECASE):
                passed_checks.append(f"Code identifier: '{ident}'")
            else:
                msg = f"Code identifier: '{ident}'."
                missing_critical.append(msg)
                failed_checks.append(msg)

        for param in reqs["parameters"]:
            if re.search(rf"\b{re.escape(param)}\b", candidate_prompt, re.IGNORECASE):
                passed_checks.append(f"Parameter identifier: '{param}'")
            else:
                msg = f"Parameter identifier: '{param}'."
                missing_critical.append(msg)
                failed_checks.append(msg)

        # 4. Validate Numeric Boundaries and Ranges
        checks_performed["boundaries"] = len(reqs["boundaries"])
        for b in reqs["boundaries"]:
            b_type = b.get("type")
            b_raw = b.get("raw", "")

            if b_type == "range":
                start_v = b["start"]
                end_v = b["end"]
                inclusive = b.get("inclusive", False)

                # Check endpoints with word boundaries
                has_start = bool(re.search(rf"\b{re.escape(start_v)}\b", candidate_prompt))
                has_end = bool(re.search(rf"\b{re.escape(end_v)}\b", candidate_prompt))

                # Check inclusive preservation if original was inclusive
                if inclusive:
                    has_inclusive_syntax = bool(
                        re.search(r"\binclusive\b", cand_lower)
                        or re.search(rf"{re.escape(start_v)}\s*<=\s*[a-zA-Z0-9_]+\s*<=\s*{re.escape(end_v)}", cand_no_spaces)
                        or re.search(rf"\[\s*{re.escape(start_v)}\s*,\s*{re.escape(end_v)}\s*\]", cand_no_spaces)
                        or re.search(rf"\bbetween\s+{re.escape(start_v)}\s+and\s+{re.escape(end_v)}\s+inclusive\b", cand_lower)
                    )
                    range_ok = has_start and has_end and has_inclusive_syntax
                else:
                    range_ok = has_start and has_end

                if range_ok:
                    passed_checks.append(f"Numeric boundary: '{b_raw}'")
                else:
                    msg = f"Numeric boundary: '{b_raw}'."
                    missing_critical.append(msg)
                    failed_checks.append(msg)

            elif b_type == "inequality":
                expr = b["expr"].lower()
                if expr in cand_no_spaces:
                    passed_checks.append(f"Boundary inequality: '{b_raw}'")
                else:
                    num_match = re.search(r"\d+(?:\.\d+)?", expr)
                    num_val = num_match.group(0) if num_match else ""
                    if num_val and re.search(rf"\b{re.escape(num_val)}\b", candidate_prompt):
                        passed_checks.append(f"Boundary inequality: '{b_raw}'")
                    else:
                        msg = f"Boundary inequality: '{b_raw}'."
                        missing_critical.append(msg)
                        failed_checks.append(msg)

            elif b_type == "min_size":
                has_min = bool(
                    re.search(r"\b(?:at\s+least\s+(?:one|1)|minimum\s+(?:of\s+)?(?:one|1)|>=\s*1|>\s*0|non-?empty)\b", cand_lower)
                    or re.search(r"\b(?:cannot|must\s+not|not)\s+be\s+empty\b", cand_lower)
                    or re.search(r"\b(?:if|when)\s+(?:the\s+)?(?:list\s+)?(?:is\s+)?empty\b", cand_lower)
                )
                if has_min:
                    passed_checks.append(f"Minimum collection constraint: '{b_raw}'")
                else:
                    msg = f"Minimum collection constraint: '{b_raw}'."
                    missing_critical.append(msg)
                    failed_checks.append(msg)

        # 5. Validate Mathematical Formulas
        checks_performed["formulas"] = len(reqs["formulas"])
        for formula in reqs["formulas"]:
            clean_f = formula.strip(" .\r\n\t")
            f_compact = re.sub(r"\s+", "", clean_f.lower())

            # Direct compact match (e.g. sum(marks)/len(marks))
            if f_compact in cand_no_spaces:
                passed_checks.append(f"Calculation formula: '{clean_f}'")
                continue

            # Check if all key operands and operators are present
            operands = [op for op in re.findall(r"[a-zA-Z_][a-zA-Z0-9_]*", clean_f.lower()) if op not in ("float", "int")]
            operators = [op for op in ["/", "*", "+", "-", "%"] if op in clean_f]

            has_all_operands = all(re.search(rf"\b{re.escape(op)}\b", cand_lower) for op in operands)
            has_operators = all(op in candidate_prompt for op in operators)

            if has_all_operands and has_operators:
                passed_checks.append(f"Calculation formula (adapted phrasing): '{clean_f}'")
                needs_semantic_review.append(f"Formula phrasing changed: '{clean_f}'.")
            else:
                msg = f"Calculation formula: '{clean_f}'."
                missing_critical.append(msg)
                failed_checks.append(msg)

        # 6. Validate Prohibitions (e.g., "Do not use external libraries")
        checks_performed["prohibitions"] = len(reqs["prohibitions"])
        neg_indicator_pattern = r"(?:do\s+not|don't|must\s+not|never|without(?:\s+using)?|no|avoid|prohibit\w*|forbidden|strictly\s+avoid|disallowed)"

        for proh in reqs["prohibitions"]:
            target = proh["target"]
            raw = proh["raw"]

            # If target relates to external libraries / dependencies
            if any(term in target for term in ["external", "third-party", "dependencies", "libraries", "packages", "modules"]):
                target_terms = [r"external\s+librar\w+", r"third-party(?:\s+librar\w+)?", r"external\s+dependencies", r"external\s+packages?", r"external\s+modules?"]
                target_regex = r"(?:" + "|".join(target_terms) + r")"

                bound_neg = re.search(rf"\b{neg_indicator_pattern}\b[^\n.?!;]{{0,40}}\b{target_regex}\b", cand_lower)
                target_neg = re.search(rf"\b{target_regex}\b[^\n.?!;]{{0,30}}\b(?:prohibited|forbidden|not\s+allowed|are\s+not\s+permitted|disallowed)\b", cand_lower)
                builtin_only = re.search(r"\b(?:standard\s+library\s+only|built-in\s+only|only\s+built-in|pure\s+python\s+only|no\s+external\s+libraries?)\b", cand_lower)

                if bound_neg or target_neg or builtin_only:
                    passed_checks.append(f"Prohibition: '{raw}'")
                else:
                    msg = f"Prohibition: '{raw}'."
                    missing_critical.append(msg)
                    failed_checks.append(msg)
            else:
                nouns = re.findall(r"\b[a-z]{3,}\b", target)
                noun_match = False
                for n in nouns:
                    if re.search(rf"\b{neg_indicator_pattern}\b[^\n.?!;]{{0,30}}\b{re.escape(n)}\b", cand_lower):
                        noun_match = True
                        break
                if noun_match:
                    passed_checks.append(f"Prohibition: '{raw}'")
                else:
                    msg = f"Prohibition: '{raw}'."
                    missing_critical.append(msg)
                    failed_checks.append(msg)

        # 7. Validate Output Format and Ordering Requirements
        checks_performed["formats"] = len(reqs["formats"])
        for fmt in reqs["formats"]:
            if re.search(rf"\b{re.escape(fmt)}\b", cand_lower):
                passed_checks.append(f"Format specification: '{fmt}'")
            else:
                msg = f"Format specification: '{fmt}'."
                missing_critical.append(msg)
                failed_checks.append(msg)

        # 7a. Output ordering requirement (e.g. Python code first, followed by table)
        if reqs.get("output_ordering"):
            checks_performed["output_ordering"] = 1
            order_preserved = bool(
                re.search(r"\b(?:python\s+code|code)\s+first\b[^\n.?!;]{0,60}\b(?:followed\s+by|then)\s+(?:a\s+)?table\b", cand_lower)
                or re.search(r"\b1\.\s*(?:python\s+)?code\b[^\n.?!;]{0,100}\b2\.\s*table\b", cand_lower)
                or re.search(r"\bfirst:?\s*(?:python\s+)?code\b[^\n.?!;]{0,100}\b(?:second|then):?\s*table\b", cand_lower)
                or re.search(r"\b(?:python\s+code|code)\s+(?:before|preceding)\s+(?:the\s+)?table\b", cand_lower)
                or re.search(r"\b(?:return|provide|output)\s+(?:python\s+code|code)\s+first[,\s]+(?:then|followed\s+by)\s+table\b", cand_lower)
            )
            if order_preserved:
                passed_checks.append("Output ordering: Python code first, followed by table")
            else:
                msg = "Output ordering: Python code first, followed by table."
                missing_critical.append(msg)
                failed_checks.append(msg)

        # 7b. Table content requirements
        if reqs.get("table_contents"):
            checks_performed["table_contents"] = len(reqs["table_contents"])
            for tc in reqs["table_contents"]:
                if tc == "test cases":
                    if "test" in cand_lower and "table" in cand_lower:
                        passed_checks.append("Table content: test cases")
                    else:
                        msg = "Table content: test cases."
                        missing_critical.append(msg)
                        failed_checks.append(msg)
                elif tc == "expected results":
                    if any(phrase in cand_lower for phrase in ["expected result", "expected output", "expected value", "expected return"]):
                        passed_checks.append("Table content: expected results")
                    else:
                        msg = "Table content: expected results."
                        missing_critical.append(msg)
                        failed_checks.append(msg)

        # 8. Validate Markdown Sections / Required Headers
        checks_performed["sections"] = len(reqs["sections"])
        for sec in reqs["sections"]:
            if sec.lower() in cand_lower:
                passed_checks.append(f"Required output section: '{sec}'")
            else:
                msg = f"Required output section: '{sec}'."
                missing_critical.append(msg)
                failed_checks.append(msg)

        # 9. Validate Quoted Schema Keys
        checks_performed["quoted_keys"] = len(reqs["quoted_keys"])
        for key in reqs["quoted_keys"]:
            if key.lower() in cand_lower:
                passed_checks.append(f"Schema key: '{key}'")
            else:
                msg = f"Schema key: '{key}'."
                missing_critical.append(msg)
                failed_checks.append(msg)

        # 10. Validate Quantities and Complexities
        checks_performed["quantities"] = len(reqs["quantities"])
        for q in reqs["quantities"]:
            q_clean = q.lower().strip()
            q_compact = re.sub(r"\s+", "", q_clean)
            if q_clean in cand_lower or q_compact in cand_no_spaces:
                passed_checks.append(f"Quantity or bound: '{q}'")
            else:
                msg = f"Quantity or bound: '{q}'."
                missing_critical.append(msg)
                failed_checks.append(msg)

        is_valid = (len(missing_critical) == 0)

        debug_summary = (
            f"Validation passed ({len(passed_checks)} checks satisfied)."
            if is_valid
            else f"Validation failed: missing {len(missing_critical)} requirement(s): {'; '.join(missing_critical)}"
        )

        # Structured debug logging
        if logger.isEnabledFor(logging.DEBUG):
            logger.debug(
                "Constraint validation result: valid=%s, checks_performed=%s, failed=%s",
                is_valid,
                checks_performed,
                failed_checks,
            )

        return {
            "is_valid": is_valid,
            "missing_critical": missing_critical,
            "passed_checks": passed_checks,
            "failed_checks": failed_checks,
            "needs_semantic_review": needs_semantic_review,
            "checks": checks_performed,
            "total_requirements_checked": sum(checks_performed.values()),
            "extracted_requirements": reqs,
            "debug_summary": debug_summary,
        }
