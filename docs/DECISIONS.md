# Decision Log

What I built, the alternatives I weighed, and why I chose this design.

## 1. LLM orchestrates deterministic tools — it never computes facts or scores

**Decision.** The system is a tool-calling agent. All facts come from pure-TypeScript tools: catalog filtering, a bidirectional dependency graph, and rubric scoring. The LLM's only jobs are (a) routing a question to tool calls, (b) turning structured tool output into grounded prose *with citations*, and (c) handling ambiguity.

**Alternatives considered.**
- *Stuff the whole catalog + specs into the prompt and let the model answer.* Rejected: the model would filter 60 rows in-context (miscounts, hallucinations), and it doesn't scale past a few hundred APIs (see [SCALING.md](SCALING.md)). It also makes answers unverifiable.
- *Pure deterministic system, no LLM.* Rejected: the brief is explicitly about *natural-language* interaction and handling *ambiguous* requests — that needs a language model.

**Why this wins.** Facts are verifiable and reproducible; the LLM can't move a rubric score or invent a dependency. This is the core "AI engineer" signal: use the model for language, not for arithmetic or lookups. Every answer carries a tool trace and citations so you can audit it.

## 2. Rubric scoring is 100% deterministic; the LLM only explains

**Decision.** `runRubric()` ([src/rubric/](../src/rubric/)) evaluates all 12 rules as pure functions of the parsed OpenAPI document and computes a weighted 0–100 score. The LLM receives that structured result and writes the "concrete fixes" prose. It cannot change the number.

**Severity weights: `high=5, medium=3, low=1`; score = round(100 × passedWeight / totalWeight)** over decidable rules. Alternative "start at 100 and subtract penalties" is equivalent in spirit but less transparent about category contribution; the weighted-pass ratio also gives clean per-category subscores for free.

## 3. Multi-provider LLM factory + a keyless heuristic fallback

**Decision.** One `LLMProvider` interface with four implementations: Anthropic, OpenAI, Gemini, and a deterministic **heuristic** router. The factory ([src/agent/llm/factory.ts](../src/agent/llm/factory.ts)) picks the cloud provider whose key is present (order: Anthropic → OpenAI → Gemini, overridable with `LLM_PROVIDER`), else the heuristic.

**Why.** (a) Provider independence — swapping models is a one-line env change, and the agent loop is provider-agnostic. (b) **The whole system demos with zero API keys**: the heuristic router maps each intent to the same tools and templates a grounded answer, so a reviewer without a key still gets correct catalog answers and full rubric assessment. The LLM is purely additive, never load-bearing for correctness.

## 4. `zod` as the single source of truth for tool schemas

**Decision.** Each tool defines its input with a `zod` schema, validated at the call boundary ([src/tools/index.ts](../src/tools/index.ts) `runTool`). `zod-to-json-schema` converts the same schema into the JSON Schema each provider needs. One definition drives validation *and* the model-facing contract, so they can't drift.

## 5. Normalize dirty data in exactly one place, and surface it

**Decision.** [src/data/normalize.ts](../src/data/normalize.ts) canonicalizes every quirk (`"Production"` → `production`, null owner/gateway, unknown status) and records each as a `DataQualityIssue`. Nothing downstream compares raw case-sensitive status strings. The issues are exposed at `GET /catalog/data-quality` — a dropped row is a silent bug, a surfaced finding is a feature.

## 6. The "public gateway" definition is an explicit, documented assumption

**Decision.** For S03 ("external but not behind a gateway"), *public gateway* = `kong-prod` or `apigee-edge`; `internal-mesh`/`legacy-esb`/null are not public. Under this definition the strict answer is **none**, and the assistant says so and states the definition rather than fabricating. This is a genuine interpretation call, so it's called out in the answer and here.

## 7. Fuzzy name resolution is a confidence-gated disambiguation layer, not a silent guesser

**Decision.** [src/tools/resolve.ts](../src/tools/resolve.ts) returns an exact match only when one candidate clearly wins; otherwise it returns ranked candidates and the agent asks or states an assumption. This is what makes S09 ("billing API" — no such API) and S10 (search has no spec, "checkout" is a different API) resolve honestly instead of confidently wrong.

## 8. Everything is computed on demand and memoized; no database

**Decision.** 60 APIs and 10 specs fit in memory; the index and graph are built once at boot ([src/context.ts](../src/context.ts)) and rubric results are cheap to recompute. A database would be over-engineering at this size — but the tool interface is deliberately the seam where persistence, caching, and retrieval slot in at scale ([SCALING.md](SCALING.md)).

## 9. Build order guarantees a working system early

Foundation → graph → **rubric** → tools → heuristic agent → cloud providers → UI/runner → docker/docs. A demoable, fully-correct system exists after the rubric step; the LLM and UI are additive. Unit tests accompany each deterministic layer (normalization, graph, rubric golden tests, tools, heuristic router) so regressions surface immediately.
