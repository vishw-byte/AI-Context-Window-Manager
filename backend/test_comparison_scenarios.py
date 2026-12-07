import unittest
from unittest.mock import AsyncMock, patch
from fastapi.testclient import TestClient
import httpx

from main import app
from schemas.responses import TokenMetrics
from services.lmstudio_service import LMStudioConnectionError, LMStudioServiceError


class TestComparisonScenarios(unittest.TestCase):
    """
    Automated test suite verifying the 6 required scenarios for the
    Before and After comparison feature:
    1. A long prompt that can be safely shortened.
    2. A prompt that cannot be shortened without losing important information (fallback).
    3. An identical original and optimized prompt (zero delta).
    4. An empty prompt (handled safely with clear error).
    5. An LM Studio timeout or unavailable server (503 / 502 error handling).
    6. A failed API request (validation or malformed payload).
    """

    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def test_scenario_1_long_prompt_safely_shortened(self):
        """Scenario 1: Long prompt with filler that is successfully shortened."""
        long_prompt = (
            "Hello there! I am hoping that you could please act as a Python developer. "
            "In my project, could you please write a function named reverse_string(s) that reverses the string? "
            "Thank you very much in advance, I really appreciate your assistance!"
        )
        short_prompt = "Write a Python function named `reverse_string(s)` that reverses the string."

        mock_metadata = {
            "segments": [
                {"segment": "Hello there! ...", "is_redundant": True, "is_essential": False},
                {"segment": "Write a function named reverse_string(s)...", "is_redundant": False, "is_essential": True},
            ],
            "redundant_segments": ["Hello there! ..."],
            "essential_constraints": ["Write a function named reverse_string(s)..."],
            "validation_passed": True,
            "missing_constraints": [],
            "original_retained": False,
        }

        with patch("services.lmstudio_service.LMStudioService.optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.return_value = (short_prompt, mock_metadata)

            response = self.client.post("/api/optimize", json={"prompt": long_prompt})
            self.assertEqual(response.status_code, 200)
            data = response.json()

            # Verify fields
            self.assertEqual(data["original_prompt"], long_prompt)
            self.assertEqual(data["optimized_prompt"], short_prompt)
            self.assertGreater(data["original_metrics"]["token_count"], data["optimized_metrics"]["token_count"])
            self.assertGreater(data["original_metrics"]["word_count"], data["optimized_metrics"]["word_count"])
            self.assertGreater(data["tokens_saved"], 0)
            self.assertGreater(data["reduction_percentage"], 0.0)
            self.assertFalse(data["is_fallback"])
            self.assertEqual(data["optimization_status"], "optimized")

            # Check math: Tokens Saved = Original - Optimized
            calc_saved = data["original_metrics"]["token_count"] - data["optimized_metrics"]["token_count"]
            self.assertEqual(data["tokens_saved"], calc_saved)

            # Check math: Percentage = (Saved / Original) * 100
            calc_pct = round((calc_saved / data["original_metrics"]["token_count"]) * 100, 2)
            self.assertEqual(data["reduction_percentage"], calc_pct)

    def test_scenario_2_prompt_cannot_be_shortened_without_losing_info(self):
        """Scenario 2: Prompt cannot be shortened without dropping constraints -> fallback retains original."""
        prompt = (
            "Create a Python function named `calculate_average(marks)` that accepts a list of student marks "
            "and returns the average using the formula `sum(marks) / len(marks)`. "
            "Validate that each mark is between 0 and 100 inclusive; otherwise raise a `ValueError`. "
            "Include exactly 4 unit test cases with assertions. Do not use external libraries."
        )

        # Validation failed because candidate dropped required formula and tests
        mock_metadata = {
            "segments": [{"segment": prompt, "is_redundant": False, "is_essential": True}],
            "redundant_segments": [],
            "essential_constraints": [prompt],
            "validation_passed": False,
            "missing_constraints": ["Calculation formula: 'sum(marks) / len(marks)'."],
            "original_retained": True,
        }

        with patch("services.lmstudio_service.LMStudioService.optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.return_value = (prompt, mock_metadata)

            response = self.client.post("/api/optimize", json={"prompt": prompt})
            self.assertEqual(response.status_code, 200)
            data = response.json()

            self.assertEqual(data["original_prompt"], prompt)
            self.assertEqual(data["optimized_prompt"], prompt)
            self.assertEqual(data["tokens_saved"], 0)
            self.assertEqual(data["reduction_percentage"], 0.0)
            self.assertTrue(data["is_fallback"])
            self.assertEqual(data["optimization_status"], "original_retained_fallback")

    def test_scenario_3_identical_original_and_optimized_prompt(self):
        """Scenario 3: An identical original and optimized prompt shows 0 savings honestly."""
        prompt = "Print 'Hello, World!' in Python."

        mock_metadata = {
            "segments": [{"segment": prompt, "is_redundant": False, "is_essential": True}],
            "redundant_segments": [],
            "essential_constraints": [prompt],
            "validation_passed": True,
            "missing_constraints": [],
            "original_retained": False,
        }

        with patch("services.lmstudio_service.LMStudioService.optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.return_value = (prompt, mock_metadata)

            response = self.client.post("/api/optimize", json={"prompt": prompt})
            self.assertEqual(response.status_code, 200)
            data = response.json()

            self.assertEqual(data["original_prompt"], prompt)
            self.assertEqual(data["optimized_prompt"], prompt)
            self.assertEqual(data["tokens_saved"], 0)
            self.assertEqual(data["reduction_percentage"], 0.0)
            self.assertEqual(data["original_metrics"]["token_count"], data["optimized_metrics"]["token_count"])
            self.assertEqual(data["original_metrics"]["word_count"], data["optimized_metrics"]["word_count"])

    def test_scenario_4_empty_prompt_handling(self):
        """Scenario 4: An empty or whitespace-only prompt is rejected safely with clear 422 error."""
        # Empty string
        res_empty = self.client.post("/api/optimize", json={"prompt": ""})
        self.assertEqual(res_empty.status_code, 422)
        data_empty = res_empty.json()
        self.assertEqual(data_empty["error"], "Validation Error")
        self.assertIn("details", data_empty)

        # Whitespace only
        res_ws = self.client.post("/api/optimize", json={"prompt": "   \n\t   "})
        self.assertEqual(res_ws.status_code, 422)
        data_ws = res_ws.json()
        self.assertEqual(data_ws["error"], "Validation Error")

    def test_scenario_5_lmstudio_timeout_or_unavailable(self):
        """Scenario 5: LM Studio timeout or connection failure returns clear 503 / 502 with recommendation."""
        prompt = "Explain quantum computing in one sentence."

        # Subtest 5a: LM Studio offline (Connection Error -> 503)
        with patch("services.lmstudio_service.LMStudioService.optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.side_effect = LMStudioConnectionError("Cannot connect to LM Studio at http://127.0.0.1:1234/v1")
            res_offline = self.client.post("/api/optimize", json={"prompt": prompt})
            self.assertEqual(res_offline.status_code, 503)
            data_offline = res_offline.json()
            self.assertEqual(data_offline["error"], "LM Studio Unavailable")
            self.assertIn("recommendation", data_offline)
            self.assertIn("1234", data_offline["recommendation"])

        # Subtest 5b: LM Studio timeout (Read Timeout -> 502)
        with patch("services.lmstudio_service.LMStudioService.optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.side_effect = LMStudioServiceError("LM Studio request timed out after 120.0 seconds.")
            res_timeout = self.client.post("/api/optimize", json={"prompt": prompt})
            self.assertEqual(res_timeout.status_code, 502)
            data_timeout = res_timeout.json()
            self.assertEqual(data_timeout["error"], "LM Studio Processing Error")
            self.assertIn("recommendation", data_timeout)

    def test_scenario_6_failed_api_request(self):
        """Scenario 6: Malformed API requests or invalid payload types handled cleanly."""
        # Missing required 'prompt' field
        res_missing = self.client.post("/api/optimize", json={"context_budget": 2048})
        self.assertEqual(res_missing.status_code, 422)
        data_missing = res_missing.json()
        self.assertEqual(data_missing["error"], "Validation Error")

        # Invalid context budget (below minimum of 256)
        res_budget = self.client.post("/api/optimize", json={"prompt": "Valid text", "context_budget": 10})
        self.assertEqual(res_budget.status_code, 422)

    def test_negative_savings_token_expansion_safety(self):
        """Verification: When optimized prompt is longer, savings are negative and reduction % is negative."""
        orig_text = "Short text"
        expanded_text = "This is a significantly longer expanded prompt with detailed instructions."

        with patch("services.lmstudio_service.LMStudioService.optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.return_value = (expanded_text, None)

            response = self.client.post("/api/optimize", json={"prompt": orig_text})
            self.assertEqual(response.status_code, 200)
            data = response.json()

            self.assertLess(data["tokens_saved"], 0)
            self.assertLess(data["reduction_percentage"], 0.0)
            self.assertGreater(data["optimized_metrics"]["token_count"], data["original_metrics"]["token_count"])


if __name__ == "__main__":
    unittest.main()
