# API Catalog Assistant

A system that helps developers interact intelligently with an API catalog: it answers natural-language questions about 60 APIs, assesses OpenAPI specs against a 12-rule quality rubric, and handles ambiguous or unanswerable requests honestly.

**Design thesis:** an **LLM orchestrates deterministic tools** — it never computes facts or scores itself. Catalog queries, the dependency graph, and rubric scoring are pure TypeScript, so answers are verifiable and reproducible. The LLM only routes questions to tools, phrases the results with citations, and disambiguates. Every deterministic capability works **with no API key** — the LLM is additive, never load-bearing.

> Full rationale in [docs/DECISIONS.md](docs/DECISIONS.md). Where it breaks: [docs/FAILURE_ANALYSIS.md](docs/FAILURE_ANALYSIS.md). Scaling to thousands of APIs: [docs/SCALING.md](docs/SCALING.md).

## Quick start

Requires Node 22+.

```bash
npm install
npm run scenarios          # runs all 10 scenarios -> results/scenarios.md  (no key needed)
npm test                   # unit tests for the deterministic layers
npm start                  # serves the API + web UI at http://localhost:3000
```

Open **http://localhost:3000** for the chat UI, or use the CLI:

```bash
npm run ask "Which payment APIs are production-ready?"
npm run ask "What's wrong with the inventory-api spec?"
```

**With zero API keys, everything above works** via the deterministic *heuristic* agent — correct facts, templated prose. To route natural language through a real model, add one provider key (see below); the model then produces the phrasing while the same tools produce the facts.

### Enabling an LLM

Copy `.env.example` to `.env` and set **one** key. Provider is auto-selected (Anthropic → OpenAI → Gemini by first key present; override with `LLM_PROVIDER`):

```bash
cp .env.example .env
# then set one of:
#   ANTHROPIC_API_KEY=sk-ant-...      (default model claude-opus-4-8)
#   OPENAI_API_KEY=sk-...             (default model gpt-4.1)
#   GEMINI_API_KEY=...                (default model gemini-2.5-flash)
```

`GET /health` reports the active provider. `.env` is git-ignored — never commit keys.

## Run in Docker

```bash
docker compose up --build
# -> http://localhost:3000  (reads .env if present; runs heuristic mode otherwise)
```

## HTTP API

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Status + active LLM provider + data-quality flag count |
| `POST` | `/ask` `{question}` | Natural-language agent — returns `answer`, `citations`, `trace`, `mode` |
| `GET` | `/catalog?domain=&status=&external=&publicGateway=&tags=&…` | Structured catalog filter |
| `GET` | `/catalog/:name` | One API record (normalized) |
| `GET` | `/catalog/:name/impact` | Reverse dependency / blast-radius analysis |
| `GET` | `/catalog/:name/dependencies` | Forward dependencies |
| `GET` | `/catalog/data-quality` | Detected data-quality issues (dirty status, null owner/gateway, orphan deps) |
| `GET` | `/specs` · `/specs/:name` | Which APIs have specs; a spec's endpoints (`?raw=true` for YAML) |
| `GET` | `/assess` | All specs ranked by rubric score (S08) |
| `GET`/`POST` | `/assess/:name` | Assess one spec (`?category=security` to filter, e.g. S07) |

```bash
curl -s localhost:3000/catalog?domain=Payments&status=production
curl -s localhost:3000/assess/shipping-api?category=security
curl -s -XPOST localhost:3000/ask -H 'content-type: application/json' -d '{"question":"What depends on ledger-api?"}'
```

## How it works

```
question ──> agent loop ──> LLM provider ──> picks tool calls ──┐
              (bounded)     (or heuristic)                       │
                  ^                                              v
                  └────────── grounded answer <── deterministic tools
                             + citations + trace     (catalog / graph / rubric)
```

- **Tools** ([src/tools/](src/tools/)) — `query_catalog`, `get_impact`, `get_dependencies`, `get_spec`, `list_specs`, `assess_spec`. `zod`-validated inputs; each returns data + citations. The LLM's only way to touch data.
- **Rubric engine** ([src/rubric/](src/rubric/)) — all 12 rules as pure functions of the parsed spec; weighted 0–100 score (`high=5/medium=3/low=1`). Handles OpenAPI edge cases (global vs per-op security, `$ref` dereferencing, enum-vs-property casing). The LLM cannot change the score.
- **Data layer** ([src/data/](src/data/)) — normalizes dirty data (`"Production"` → `production`, null owner/gateway) in one place and surfaces every quirk; builds the bidirectional dependency graph.
- **LLM factory** ([src/agent/llm/](src/agent/llm/)) — one `LLMProvider` interface; Anthropic / OpenAI / Gemini / heuristic behind it, selected by config.

## The 10 scenarios

See **[results/scenarios.md](results/scenarios.md)** for full generated output (regenerate with `npm run scenarios`). Highlights:

| # | Prompt | Result |
| --- | --- | --- |
| S01 | Which payment APIs are production-ready? | payments/payouts/ledger/fx-rates (excludes beta refunds) |
| S02 | What depends on ledger-api? | 7 direct dependents + transitive blast radius |
| S03 | External but not behind a gateway? | **None** — every external API is gatewayed; states the definition used |
| S04 | Deprecated still depended on by active APIs? | **None** — honest, no fabrication |
| S05 | SMS-when-order-ships — which APIs? | orders/shipping + sms/notifications + consent candidates |
| S06 | What's wrong with inventory-api? | 74/100; concrete fixes tied to DOC/CMP rule ids |
| S07 | shipping-api security problems? | SEC-01/02/03: no schemes, no auth, `http://` server |
| S08 | Rank all specs | Deterministic table, payments (91) → shipping (50) |
| S09 | Is the billing API any good? | Ambiguous — no `billing-api`; lists candidates, asks |
| S10 | search service spec / checkout endpoint | No spec on file; checkout belongs to a different API |

## Testing

```bash
npm test          # vitest: normalization, graph, rubric golden tests, tools, heuristic agent
npm run typecheck # tsc --noEmit
```

Tests assert the deterministic ground truth (S01–S04 set equality, the security failures in shipping-api, the duplicate-operationId/mixed-casing defects in notifications-api, the "Production"-casing normalization, and that the heuristic agent answers all 10 scenarios).

## Deliverables map

1. **Working system + instructions** — this README, `npm start`, Docker.
2. **Results vs 10 scenarios** — [results/scenarios.md](results/scenarios.md) (generated).
3. **Decision log** — [docs/DECISIONS.md](docs/DECISIONS.md).
4. **Failure analysis** — [docs/FAILURE_ANALYSIS.md](docs/FAILURE_ANALYSIS.md).
5. **Scaling plan** — [docs/SCALING.md](docs/SCALING.md).

## Project layout

```
src/
  config.ts context.ts server.ts
  data/       loader · types · normalize · graph
  rubric/     index · scoring · helpers · checks/{documentation,security,design,completeness}
  tools/      index · catalogQuery · impact · specRetrieval · assessSpec · resolve
  agent/      loop · prompt · llm/{provider,factory,anthropic,openai,gemini,heuristic}
  routes/     catalog · assess · ask
  cli/ask.ts  scripts/runScenarios.ts
public/index.html      tests/      docs/      data/ (given)
```
