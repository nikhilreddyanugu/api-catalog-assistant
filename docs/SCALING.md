# Scaling Plan — thousands of APIs, hundreds of specs

## 0. What "scale" changes

Today: 60 APIs (~21 KB) and 10 specs (~96 KB) fit in memory and — if you were naive — in a single prompt. The decisions that are *correct at 60/10* are *actively wrong at 5,000/800*. This is the path from the take-home to a system that survives a real API estate. The current tool interface is the seam that makes the migration incremental: the tools' signatures stay the same; only their backing store changes.

## 1. Why the naive "stuff it all in the prompt" approach breaks

- **Context window.** 60 APIs ≈ 6K tokens; 5,000 APIs ≈ 1.5–2M tokens for the catalog alone, and specs are far larger (payments-api.yaml alone ≈ 6K tokens; 800 specs ≈ 5–8M tokens). It physically won't fit.
- **Cost & latency.** You'd re-send the entire estate on every question — dollars per query for data that's 99.9% irrelevant, plus multi-second prefill.
- **Accuracy.** Models degrade at needle-in-haystack filtering over thousands of rows — miscounts and omissions. Deterministic filtering beats in-context filtering on precision *and* cost. The LLM should synthesize over a *small retrieved set*, never scan the corpus.

**Principle already followed here:** the LLM is a reasoning/synthesis layer over tools, never the database. Every step below moves work out of the prompt into indexed systems behind the *same* tools.

## 2. Target architecture

```
Ingestion (offline)         Storage / Index            Serving (online)
spec fetch/parse       →    Postgres (catalog)     →   router (cheap model)
validate / version          graph store (deps)         tool layer (same API):
change-detect (hash)        vector store (embeds)        - structured queries
rubric score (batch)   →    assessment cache            - semantic retrieval
embed                  →    answer cache                 - graph traversal
                                                       synthesis (strong model)
                                                       + citations + eval harness
```

## 3. Retrieval — match the query shape to the store

Two query shapes; conflating them is the classic mistake.
- **Structured / graph queries → SQL/graph, not embeddings.** S01–S04 are exact filters or graph traversals (`WHERE domain='Payments' AND status='production'`, reverse-dependency reachability). Embeddings would give *approximate* answers to questions with *exact* answers — a regression. Keep the catalog in Postgres with indexes on `domain`/`status`/`gateway` and a GIN index on `tags`.
- **Semantic / discovery queries → embeddings.** S05 ("SMS when an order ships — which APIs?") maps intent → capability with no keyword join. Embed one document per API (name + domain + tags + spec summary) into pgvector (→ Pinecone/Qdrant at higher scale) and retrieve top-k.
- **Hybrid for spec-content search.** "Which spec uses idempotency keys?" needs BM25 precision fused with semantic recall (reciprocal-rank fusion). Chunk specs at the operation level (one embedding per path+method) so retrieval returns the relevant endpoint, not a 20 KB file.
- **A cheap router** classifies each query as `structured | graph | semantic | assess | ambiguous` and dispatches — keeping most queries from ever putting more than ~10 rows in context. (Our `HeuristicProvider` is a primitive version of exactly this router.)

## 4. Pre-compute rubric assessment (the biggest single win)

Rubric scoring is deterministic and content-addressable: `shipping-api@<hash>` never changes until the spec changes. So:
- **Score on ingest, not per request.** Store `{spec, version, contentHash, perRuleResults, score, categoryScores}` keyed by `contentHash`. S06/S07 become cache reads; **S08 "rank all specs" becomes `ORDER BY score DESC`** — impossible to do by LLM over 800 specs, trivial as a sorted read where the model narrates only the head/tail.
- **Split deterministic vs LLM cleanly.** Pass/fail is cached; the natural-language "fixes" prose is generated lazily per spec a user actually asks about and cached per `contentHash`. (This is exactly today's split — the score is code, the fixes are the model.)
- **Scoring as a batch/stream job.** Ingest emits "spec changed" → a worker rescoring + re-embeds. Idempotent by hash, so re-runs are free.

## 5. Dependency graph at scale

`getDependents` over in-memory arrays becomes a graph problem at thousands of nodes.
- **Postgres recursive CTEs** over a materialized adjacency (keep both `dependencies` and a derived `dependents` edge set) to low-thousands of nodes; **Neo4j/Memgraph** when queries get genuinely graph-shaped (transitive blast radius, shortest path, cycle detection, "deprecated nodes with ≥1 active inbound edge").
- **Incremental updates:** diff edges on catalog change, update adjacency, recompute affected transitive closures lazily — never rebuild.
- **Integrity as output:** validate edges on ingest; an edge to a non-existent API is a data-quality finding (we already detect this), not a crash.

## 6. Ingestion pipeline

Fetch specs (git/registry/gateway configs) → structurally validate (reject/flag invalid before scoring) → **fully dereference `$ref`** once so downstream checks see resolved schemas → content-hash and version (only re-score/re-embed on change; keep history to answer "did this spec's security regress?") → backfill once, then webhook/poll for changes. Track **spec coverage %** (today 10/60) as a headline metric so quality questions about un-spec'd APIs fail loudly and correctly.

## 7. Caching, cost, model routing

- **Answer cache** keyed by the retrieved tool results (not the raw prompt); **embedding cache** and **assessment cache** keyed by `contentHash`.
- **Model routing:** cheap fast model for routing/classification/entity-extraction, strong model only for synthesis and the "fixes" prose — typically an order-of-magnitude cost cut because most tokens flow through the cheap model. Our multi-provider factory already makes model choice a config knob; add per-stage model selection.
- **Rate limits / cost controls:** per-tenant quotas, a per-request token budget, hard caps on tool-call iterations (we cap at `MAX_AGENT_STEPS`), $/query alerting.

## 8. Serving & ops

Stateless Fastify API scales horizontally behind a load balancer (all state in Postgres/vector/graph/cache). Heavy work — ingest, (re)scoring, re-embedding — goes on a queue (BullMQ/SQS), not the request path; "assess this new spec" returns a job id. Trace every request as a span tree (router decision → each tool call with latency/rows → synthesis tokens/cost) to debug wrong-tool choices and feed the eval harness. Metrics: tool-error rate, cache-hit rate, p50/p95 latency, $/query, spec-coverage %, data-quality-finding count.

## 9. Evaluation at scale

- **Golden set.** Freeze the 10 scenarios (grow to hundreds) with expected answers/retrieved sets. S01–S04 have *deterministic* ground truth — assert exact set equality, no judge needed. This is the cheapest, strongest regression signal, and the current unit tests are its seed.
- **Regression in CI.** Prompt, model, and retrieval-config changes all run the golden set; a model swap that quietly breaks S03's gateway logic fails the build.
- **LLM-as-judge only for open-ended parts** (the S06 fixes, S09/S10 ambiguity), guarded: judge on grounded criteria (right rule ids? refused when no spec?), different model than the generator, human spot-checks. Never let the judge grade the deterministic parts.
- **Eval retrieval separately from answers** — most bad answers at scale are bad retrieval, and you can't fix what you can't isolate (recall@k on the retriever).

## 10. Migration path (incremental, not a rewrite)

1. Catalog → Postgres + indexes; tool signatures unchanged.
2. Rubric scoring → ingest-time job, `contentHash`-keyed cache.
3. Add pgvector + per-API/per-operation embeddings; add the router + hybrid retrieval.
4. Async queue for scoring/embedding; tracing + golden-set CI gate.
5. Dependency graph → recursive CTEs, then Neo4j only if graph queries demand it.
