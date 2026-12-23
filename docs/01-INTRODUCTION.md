# 1. Introduction

## 1.1 Background

Large Language Models (LLMs) operate inside fixed context window limits—commonly 4K, 8K, 32K, or 128K tokens—across both hosted chat interfaces and local inference engines. In day-to-day software engineering, data analysis, and technical authoring workflows, users frequently submit prompts padded with conversational greetings, polite preambles, redundant restatements, and verbose phrasing. Every unnecessary token consumes finite context capacity, increases time-to-first-token (TTFT) and generation latency, inflates API billing on metered platforms, and leaves less context headroom for code snippets, schemas, or multi-turn reasoning.

At the same time, naive text truncation or generic summarisation tools are unsafe for technical prompts because they routinely strip critical details such as function signatures, arithmetic formulas, numeric boundaries, exception class names, security prohibitions, and mandatory output schemas. Furthermore, transmitting proprietary source code or internal requirements to external cloud-based prompt-rewriting APIs introduces data-privacy risks. Developers and technical users therefore need a local, privacy-preserving tool that removes linguistic bloat while guarding technical requirements and reporting token savings transparently using an exact, consistent tokenizer.

## 1.2 Purpose of the Project

**AI Context Window Manager** is a local-first prompt analysis and compression system engineered to reduce prompt token consumption without silently altering technical intent. Rather than answering or executing user prompts, the system rewrites prompts into concise, direct instructions while strictly checking whether critical constraints remain intact.

The core purposes of the system are:

1. **Fair and Exact Token Measurement:** Evaluate both original and optimized prompts using the same Byte-Pair Encoding (BPE) tokenizer (`tiktoken` `cl100k_base` with offline rank caching) so token savings and context-budget utilization percentages are mathematically consistent and verifiable.
2. **Constraint-Preserving Local Optimization:** Combine a lightweight `scikit-learn` text-segment classifier (`TF-IDF` + `LogisticRegression`) with local LLM inference served through **LM Studio** (`gemma-4-e4b-it-qat`) to eliminate conversational filler while protecting code identifiers, formulas, numeric bounds, durations, workflow states, negative constraints, and output formats via deterministic post-generation validation.
3. **Seamless Human-in-the-Loop Workflow:** Support prompt analysis and optimization through both a standalone **Web Dashboard** and a **Manifest V3 Chrome/Microsoft Edge Browser Extension** integrating read-only with **ChatGPT** (`chatgpt.com`), **Google Gemini** (`gemini.google.com`), and **Claude** (`claude.ai`). The user always retains full control—prompts are read only on explicit button click, never auto-pasted, and never auto-submitted.
4. **Honest Fallback and Privacy-by-Design:** Execute entirely on loopback localhost (`127.0.0.1`) with zero external cloud AI calls and zero persistent storage of user prompts or chat history. Whenever a compressed candidate expands token count, truncates, or drops mandatory technical requirements, the system safely retains the original prompt verbatim and reports the exact fallback reason.

## 1.3 Overview of the System

AI Context Window Manager follows a modular client-server-inference architecture built around four tightly scoped components:

- **Web Frontend Dashboard (`frontend/`):** A responsive browser workspace written in HTML5, CSS3, and Vanilla JavaScript supporting direct prompt entry, sample technical/verbose prompts, configurable context budget presets (`2K` to `32K` and custom bounds up to `2,000,000` tokens), exact backend `/api/analyze` token counting, before/after side-by-side comparison metrics, ML segment breakdown visualisations, and clipboard copy functionality.
- **Manifest V3 Browser Extension (`extension/`):** A unified Chrome/Microsoft Edge Side Panel (`sidepanel.html`, `sidepanel.js`), background message router (`background.js`), shared API client (`shared/api-client.js`), and three isolated read-only content adapters for **ChatGPT** (`chatgpt-adapter.js`), **Google Gemini** (`gemini-adapter.js`), and **Claude** (`claude-adapter.js`). Users can read active composer prompts—preserving multiline formatting, blank lines, and lists—or type prompts directly in the Side Panel, optimize locally, and manually copy the result back when ready.
- **FastAPI Backend & Deterministic Pipeline (`backend/`):** A stateless Python FastAPI REST service exposing `/api/health`, `/api/analyze`, `/api/optimize`, and `/api/ml/metrics` (see section 6). It orchestrates exact token counting (`TokenService`), prompt segmentation and 5-class classification (`PromptSegmentClassifier` trained at startup on `200` annotated prompt segments), SSE streaming inference against LM Studio (`LMStudioService`), and structural constraint verification (`ConstraintValidator`) with single-retry recovery and original-prompt retention.
- **System User Model (see section 8):** Unlike multi-tenant role-based portals, the current implementation serves a single primary actor—the **Developer / End-User** operating on a local workstation—interacting across the Web Dashboard and Browser Extension interfaces without user accounts, authentication tables, or server-side database persistence (see section 11).

## 1.4 Intended Audience

This documentation is prepared for:

- **Academic Guides and Capstone Evaluators:** Reviewing system scope, architectural reasoning, machine-learning evaluation, constraint validation design, testing rigour, and honest documentation of system boundaries against MCA Capstone guidelines.
- **Future Developers and Maintainers:** Seeking clear specifications of the FastAPI contracts, browser extension adapter boundaries, classifier training pipeline, and validation rules before adding persistent storage, streaming UI feedback, or additional platform adapters.
- **Technical Users and Reviewers:** Understanding how token counts are computed, how local LM Studio inference is configured, and why certain prompts fall back safely to zero percent reduction.

## 1.5 Organisation of This Document

| Section | Title | What it covers |
|---|---|---|
| 1 | Introduction | Background, purpose of the project, system overview, and audience |
| 2 | Project Definition | Problem statement, numbered objectives, scope boundaries, assumptions, and deliverables |
| 3 | Project Profile | Summary table of project metadata, technologies, and repository links |
| 4 | Tools and Technology | Software stack with technical justifications, developer tools, hardware requirements, and local deployment |
| 5 | Feasibility Study | Technical, economic, operational, schedule, and legal/ethical feasibility plus risk mitigation |
| 6 | Modules of the System | Functional modules, REST API endpoints, request/response examples, and ML classifier details |
| 7 | Features of the System | Client and platform capabilities, security controls, and known gaps |
| 8 | Users of the System | Actor profile, operational capabilities matrix, and usage workflow |
| 9 | Architecture Diagram | End-to-end system and ML pipeline architecture diagrams and architectural design decisions |
| 10 | UML Diagrams | Class/domain type diagram, use case diagram, key sequence diagrams, and activity diagram |
| 11 | Database Design | Honest documentation of the stateless architecture (no database) and ephemeral Pydantic/in-memory data dictionary |
| 12 | GUI Design | Web Dashboard and Browser Extension Side Panel UI screens across normal, loading, error, and fallback states |
| 13 | Testing | Automated Python (`62` tests) and JavaScript (`4` suites) verification, test cases, Phase 8 live benchmarks, and pending manual Edge tests |
| 14 | Conclusion and Future Scope | Summary against section 2 objectives, automated/live testing evidence, limitations, and future roadmap |
