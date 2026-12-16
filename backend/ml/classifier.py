"""
Lightweight text-segment classifier for prompt compression.
Uses scikit-learn (TF-IDF + Logistic Regression) with domain guardrails to categorize
prompt segments into 5 functional categories to distinguish essential instructions
and constraints from redundant and conversational filler.
"""
import re
from typing import Optional
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, precision_recall_fscore_support
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline

from ml.dataset import (
    CATEGORY_DESCRIPTIONS,
    CATEGORY_LABELS,
    CONSTRAINT_OR_QUANTITY,
    CONTEXT_OR_BACKGROUND,
    ESSENTIAL_INSTRUCTION,
    REDUNDANT_OR_VERBOSE,
    REQUIRED_OUTPUT_FORMAT,
    get_dataset,
)


# Action verbs that denote essential tasks
TASK_VERBS = {
    "implement",
    "write",
    "create",
    "build",
    "design",
    "develop",
    "refactor",
    "debug",
    "diagnose",
    "fix",
    "optimize",
    "review",
    "inspect",
    "analyze",
    "parse",
    "convert",
    "calculate",
    "compute",
    "extract",
    "generate",
    "explain",
    "summarize",
    "construct",
    "transpile",
    "act",
    "add",
    "provide",
    "include",
    "ensure",
    "return",
    "output",
    "validate",
    "handle",
    "enforce",
    "enforcing",
    "reject",
    "persist",
    "execute",
    "emit",
    "redact",
    "prevent",
    "track",
    "returning",
}

# Standalone greeting / fluff regex patterns
PURE_FILLER_PATTERNS = [
    r"^(?:hello|hi|hey|greetings|good\s+(?:morning|afternoon|evening|day))(?:\s+(?:there|friend|team|all|ai|everyone))?[!.,]?$",
    r"^(?:thank\s+you(?:\s+(?:very\s+much|so\s+much))?|thanks(?:\s+(?:a\s+lot|a\s+million|again))?|many\s+thanks)(?:\s+in\s+advance)?[!.,]?$",
    r"^(?:i\s+)?hope\s+(?:you\s+are|you're)\s+(?:doing\s+well|well|having\s+a\s+(?:great|wonderful|fantastic|good|productive)\s+day)[!.,]?$",
    r"^(?:i\s+really\s+)?appreciate\s+(?:all\s+)?your\s+(?:valuable\s+)?(?:time\s+and\s+)?(?:help|assistance|guidance|support)[!.,]?$",
    r"^(?:any\s+help(?:\s+or\s+thoughts)?\s+(?:you\s+could\s+share\s+)?would\s+be\s+(?:massively\s+|greatly\s+|truly\s+)?appreciated)[!.,]?$",
    r"^(?:no\s+rush(?:\s+on\s+this)?\s+whatsoever|whenever\s+you\s+have\s+time)[!.,]?$",
    r"^(?:without\s+further\s+ado(?:\s+or\s+hesitation)?)[!.,]?$",
]


def segment_prompt(prompt: str) -> list[str]:
    """
    Split prompt into logical sentences and functional clauses.
    Preserves numbers with decimals (e.g., 3.12, 1.0), complexities (O(log n)),
    and common technical abbreviations (e.g., e.g., i.e.).
    Disentangles leading greetings and trailing pleasantries from task clauses.
    """
    if not prompt or not prompt.strip():
        return []

    text = prompt.strip()

    # 1. Normalize line breaks and bullet points
    raw_lines = [line.strip() for line in re.split(r"\r?\n+", text) if line.strip()]

    segments: list[str] = []
    for line in raw_lines:
        # Check for bullet points or numbered lists
        line = re.sub(r"^[•\-\*]\s+", "", line)
        line = re.sub(r"^\d+\.\s+", "", line)

        if not line:
            continue

        # Mask inline backticked code spans before splitting so ellipses (`SELECT ... FOR UPDATE`)
        # or filenames (`app.py`) never fracture inside backticks
        backtick_spans: list[str] = []

        def _mask_bt(match: re.Match) -> str:
            idx = len(backtick_spans)
            backtick_spans.append(match.group(0))
            return f"__BACKTICK_SPAN_{idx}__"

        protected_line = re.sub(r"`[^`\n]+`", _mask_bt, line)

        # Split on sentence terminators (. ! ?) excluding ellipses (...)
        sub_sentences = re.split(r"(?<!\.\.)(?<=[.!?])\s+(?=[A-Z0-9\"'`«_])", protected_line)
        for sub in sub_sentences:
            for idx, original_span in enumerate(backtick_spans):
                sub = sub.replace(f"__BACKTICK_SPAN_{idx}__", original_span)
            sub = sub.strip()
            if not sub:
                continue

            # Disentangle leading greetings separated by comma (e.g. "Hello there, please write..." or "I hope you are doing well, please...")
            greeting_match = re.match(
                r"^((?:hello|hi|hey|greetings|good\s+(?:morning|afternoon|evening|day)|(?:i\s+)?hope\s+(?:you\s+are|you're)\s+(?:doing\s+well|well|having\s+a\s+great\s+day))(?:\s+(?:there|team|friend|ai|everyone))?)\s*[,;]\s*(.+)$",
                sub,
                re.IGNORECASE,
            )
            if greeting_match:
                greeting_part = greeting_match.group(1).strip()
                rest_part = greeting_match.group(2).strip()
                if greeting_part:
                    segments.append(greeting_part)
                if rest_part:
                    segments.append(rest_part)
                continue

            # Disentangle trailing sign-offs separated by comma (e.g. "..., thank you very much!")
            closing_match = re.match(
                r"^(.+?)\s*[,;]\s*((?:thank\s+you|thanks|cheers|regards|many\s+thanks)(?:\s+very\s+much|\s+in\s+advance|\s+a\s+lot|\s+so\s+much)?[!.]*)$",
                sub,
                re.IGNORECASE,
            )
            if closing_match:
                body_part = closing_match.group(1).strip()
                closing_part = closing_match.group(2).strip()
                if body_part:
                    segments.append(body_part)
                if closing_part:
                    segments.append(closing_part)
                continue

            segments.append(sub)

    return segments if segments else [text]


class PromptSegmentClassifier:
    """
    Trainable text-segment classifier for prompt compression.
    Identifies redundant/verbose wording, essential instructions, constraints,
    output format rules, and background context.
    Acts as an intelligent recommendation engine with deterministic guardrails
    to ensure technical requirements are never mislabeled as redundant.
    """

    def __init__(self, random_state: int = 42):
        self.random_state = random_state
        self.pipeline: Optional[Pipeline] = None
        self.evaluation_metrics: dict = {}
        self.is_trained: bool = False

        # Train model upon initialization
        self.train()

    def train(self, test_size: float = 0.25) -> dict:
        """
        Train the scikit-learn classification pipeline using labeled prompt dataset.
        Splits data into stratified train/test sets and computes real evaluation metrics.
        """
        texts, labels = get_dataset()

        # Stratified train/test split to guarantee fair evaluation across all 5 classes
        X_train, X_test, y_train, y_test = train_test_split(
            texts,
            labels,
            test_size=test_size,
            random_state=self.random_state,
            stratify=labels,
        )

        # Lightweight TF-IDF + Calibrated Logistic Regression pipeline
        self.pipeline = Pipeline(
            [
                (
                    "tfidf",
                    TfidfVectorizer(
                        ngram_range=(1, 2),
                        min_df=1,
                        sublinear_tf=True,
                        lowercase=True,
                    ),
                ),
                (
                    "clf",
                    LogisticRegression(
                        C=3.0,
                        max_iter=1000,
                        random_state=self.random_state,
                        class_weight="balanced",
                    ),
                ),
            ]
        )

        self.pipeline.fit(X_train, y_train)
        self.is_trained = True

        # Evaluate on the unseen test set
        y_pred = self.pipeline.predict(X_test)
        acc = float(accuracy_score(y_test, y_pred))

        precision_macro, recall_macro, f1_macro, _ = precision_recall_fscore_support(
            y_test, y_pred, average="macro", zero_division=0
        )
        precision_weighted, recall_weighted, f1_weighted, _ = precision_recall_fscore_support(
            y_test, y_pred, average="weighted", zero_division=0
        )

        # Per-class breakdown
        classes = sorted(list(set(labels)))
        prec_per_class, rec_per_class, f1_per_class, supp_per_class = precision_recall_fscore_support(
            y_test, y_pred, labels=classes, average=None, zero_division=0
        )

        per_class_metrics = {}
        for idx, cls_name in enumerate(classes):
            per_class_metrics[cls_name] = {
                "precision": round(float(prec_per_class[idx]), 3),
                "recall": round(float(rec_per_class[idx]), 3),
                "f1_score": round(float(f1_per_class[idx]), 3),
                "support": int(supp_per_class[idx]),
            }

        self.evaluation_metrics = {
            "dataset_size": len(texts),
            "train_size": len(X_train),
            "test_size": len(X_test),
            "test_split_ratio": test_size,
            "accuracy": round(acc, 4),
            "precision_macro": round(float(precision_macro), 4),
            "recall_macro": round(float(recall_macro), 4),
            "f1_macro": round(float(f1_macro), 4),
            "f1_weighted": round(float(f1_weighted), 4),
            "per_class": per_class_metrics,
            "classes": classes,
        }

        return self.evaluation_metrics

    def _has_technical_requirements(self, text: str) -> bool:
        """
        Check if text contains technical requirements, constraints, code identifiers,
        formulas, exception names, prohibitions, or output formats that must NEVER be classified as redundant.
        """
        lower = text.lower()

        # 1. Error / Exception types & HTTP status rules
        if re.search(r"\b[A-Z][a-zA-Z0-9]*(?:Error|Exception)\b", text):
            return True
        if re.search(r"\bHTTP\s*\d{3}\b", text, re.IGNORECASE):
            return True

        # 2. Function calls or code identifiers (snake_case, camelCase with parens, or backticked)
        if re.search(r"\b[a-z][a-z0-9]*_[a-z0-9_]+\b", text):
            return True
        if re.search(r"\b[a-zA-Z0-9_]+\s*\([^)]*\)", text):
            return True
        if re.search(r"`[a-zA-Z0-9_]+`", text):
            return True

        # 3. Explicit formulas or mathematical calculations (excluding hyphenated words)
        if re.search(r"(?:using\s+the\s+formula|formula(?:\s+is|:)?)\s*[`'\"]?[^`'\"\n.,;]+[\*\+\-\/][^`'\"\n.,;]+[`'\"]?", text, re.IGNORECASE):
            return True
        if re.search(r"\b(?:[a-zA-Z0-9_]+\([^)]*\)|[a-zA-Z0-9_]+)\s*[\*\/]\s*(?:[a-zA-Z0-9_]+\([^)]*\)|[a-zA-Z0-9_]+)", text):
            return True
        if re.search(r"\b[a-zA-Z0-9_]+\s*[\*\+\-\/]\s*\([a-zA-Z0-9_\s\*\+\-\/\.]+\)", text):
            return True

        # 4. Big-O complexity or boundaries (e.g. O(log n), 0 <= x <= 100, price >= 0)
        if re.search(r"\bO\([^)]+\)", text, re.IGNORECASE):
            return True
        if re.search(r"[><=]=?|\b(?:between|minimum|maximum|at\s+least|at\s+most|inclusive|exclusive)\b", lower):
            return True

        # 5. Output format / section / documentation indicators (e.g. JSON, YAML, table, docstrings, ### Section)
        if re.search(r"###?\s+[A-Za-z0-9]", text):
            return True
        if any(
            fmt in lower
            for fmt in [
                "json",
                "yaml",
                "csv",
                "markdown",
                "table",
                "pydantic",
                "dataclass",
                "code first",
                "docstring",
                "docstrings",
                "type hint",
                "type hints",
                "clean architecture",
                "rest api",
                "fastapi",
                "code snippet",
                "runnable code",
                "rbac",
                "jwt",
                "oauth",
                "hmac",
                "sha256",
                "idempoten",
                "deadlock",
                "concurrent",
                "for update",
                "webhook",
                "backoff",
                "rollback",
            ]
        ):
            return True

        # 5b. Role / persona directives (e.g. "act as a Python architect")
        if re.search(r"\bact\s+as\s+(?:a|an|the)\b", lower):
            return True

        # 6. Action verbs indicating tasks (even if polite wording like "please" is present)
        words = set(re.findall(r"\b[a-z]+\b", lower))
        if words.intersection(TASK_VERBS):
            return True

        # 7. Quantity numbers (e.g., "four test cases", "4 test cases", "256MB", "30 seconds")
        if re.search(r"\b\d+(?:,\d{3})*(?:\.\d+)?\s*(?:test\s*cases?|ms|s|seconds?|minutes?|mins?|hours?|hrs?|days?|mb|gb|kb|records?|attempts?|retries|concurrent)\b", lower):
            return True
        if re.search(r"\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+test\s*cases?\b", lower):
            return True

        # 8. Prohibitions and negative constraints (e.g. "Do not use external libraries")
        if re.search(r"\b(?:do\s+not|must\s+not|never|without(?:\s+using)?|no)\s+(?:use|import|include|rely|modify)\b", lower):
            return True

        return False

    def _is_pure_filler(self, text: str) -> bool:
        """Check if segment matches pure conversational filler with no technical content."""
        cleaned = text.strip()
        lower = cleaned.lower()

        # If it has technical requirements, it is NEVER pure filler
        if self._has_technical_requirements(cleaned):
            return False

        for pattern in PURE_FILLER_PATTERNS:
            if re.search(pattern, lower):
                return True

        return False

    def classify_segment(self, segment: str) -> tuple[str, float]:
        """
        Predict the functional class and probability confidence for a single segment.
        Integrates deterministic domain rules to guard technical requirements while
        correctly classifying conversational filler.
        Returns: (predicted_label, confidence_score)
        """
        if not self.is_trained or self.pipeline is None:
            raise RuntimeError("PromptSegmentClassifier must be trained before inference.")

        if not segment or not segment.strip():
            return CONTEXT_OR_BACKGROUND, 0.0

        cleaned = segment.strip()

        # Rule 1: Standalone greetings or polite closing expressions with no tasks
        if self._is_pure_filler(cleaned):
            return REDUNDANT_OR_VERBOSE, 0.99

        # Rule 2: If the segment contains strong technical requirements (e.g. code identifier,
        # formula, ValueError, task verbs), NEVER allow it to be classified as redundant_or_verbose!
        has_tech = self._has_technical_requirements(cleaned)

        # Scikit-learn TF-IDF + Logistic Regression inference
        label = str(self.pipeline.predict([cleaned])[0])
        probabilities = self.pipeline.predict_proba([cleaned])[0]
        class_idx = list(self.pipeline.classes_).index(label)
        confidence = round(float(probabilities[class_idx]), 4)

        # Guardrail: Never classify a task, formula, constraint, or format as redundant!
        if has_tech and label == REDUNDANT_OR_VERBOSE:
            # Reclassify based on specific technical characteristics
            lower = cleaned.lower()
            if any(k in lower for k in ["must", "raise", "error", "o(", "formula", "limit", "bound", "test case", "<=", ">=", "between", "inclusive", "do not", "without"]):
                return CONSTRAINT_OR_QUANTITY, max(confidence, 0.85)
            elif any(k in lower for k in ["json", "format", "markdown", "table", "schema", "output", "###"]):
                return REQUIRED_OUTPUT_FORMAT, max(confidence, 0.85)
            else:
                return ESSENTIAL_INSTRUCTION, max(confidence, 0.85)

        return label, confidence

    def classify_prompt(self, prompt: str) -> list[dict]:
        """
        Segment the full prompt and classify each segment.
        Returns detailed list of analyzed segments with category metadata.
        """
        segments = segment_prompt(prompt)
        classified: list[dict] = []

        for seg in segments:
            label, confidence = self.classify_segment(seg)
            is_redundant = (label == REDUNDANT_OR_VERBOSE)
            is_essential = (label == ESSENTIAL_INSTRUCTION)
            is_constraint = (label in (CONSTRAINT_OR_QUANTITY, REQUIRED_OUTPUT_FORMAT))

            classified.append(
                {
                    "segment": seg,
                    "label": label,
                    "label_description": CATEGORY_DESCRIPTIONS.get(label, ""),
                    "confidence": confidence,
                    "is_redundant": is_redundant,
                    "is_essential": is_essential,
                    "is_constraint": is_constraint,
                }
            )

        return classified

    def get_redundant_segments(self, prompt: str) -> list[str]:
        """Extract segments classified as redundant or verbose filler."""
        classified = self.classify_prompt(prompt)
        return [c["segment"] for c in classified if c["is_redundant"]]

    def get_essential_constraints(self, prompt: str) -> list[str]:
        """Extract segments containing essential instructions, constraints, or output formats."""
        classified = self.classify_prompt(prompt)
        return [c["segment"] for c in classified if c["is_essential"] or c["is_constraint"]]

    def get_evaluation_metrics(self) -> dict:
        """Return actual evaluation metrics computed on the stratified test set."""
        return self.evaluation_metrics
