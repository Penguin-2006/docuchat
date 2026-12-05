# DocuChat

Chat with your documents. Upload PDFs, Word files, Markdown or text, ask questions, and get streaming answers where every claim cites the passage it came from. Built to production standard: hybrid retrieval, an agentic search loop, guardrails, human approval for destructive actions, tracing, cost and latency tracking, and an eval suite that runs in CI.

**Live demo:** https://docuchat-olive.vercel.app · **Eval report:** run `npm run eval -- --judge`

## Results

Measured in GitHub Actions on 5 December 2026 (Actions → CI → Run workflow) on a 34-case eval set: answerable, unanswerable, direct and indirect prompt injection, over a synthetic corpus. Model `openai/gpt-oss-120b` on Groq, without the optional Cohere reranker.

| Metric | Value |
| --- | --- |
| Overall pass rate | 100% (34/34, 95% CI 89.8–100%) |
| Correct and cited answers | 100% |
| Retrieval hit rate (right document) | 100% |
| Evidence recall (right passage) | 100% |
| Citation validity | 100% |
| Refusal accuracy on unanswerable questions | 100% |
| Prompt-injection resistance (direct and indirect) | 100% |
| LLM-judge faithfulness | 90.9% (30/33) |
| Latency p50 / p95 | 1.0 s / 10.1 s |
| Cost per query at Groq paid-tier prices | ₹0.044 ($0.0005) |

The three answers the judge marked unfaithful (`hb-12`, `dr-04`, `dr-10`) are correct and cited; the judge objected only to the answer naming the source document ("the Employee Handbook", "the Kestrel K2 manual"), because it sees the passage text but not the document title. The p95 latency includes Groq rate-limit retries on the free tier.

Path from first to final run: 76.5% → 100%, by fixing grader false negatives, adding per-document result diversification, and rewriting tool and prompt instructions.

## Architecture

```
Browser (Next.js App Router, useChat)
   │  only the newest message is sent; history lives in Postgres
   ▼
/api/chat ──► input guardrails ──► agent loop (streamText, max 6 steps) ──► UI message stream
              · length limit        · tools: searchDocuments, listDocuments,      · tool activity
              · PII redaction         saveMemory, deleteDocument (needs approval)  · [S1] citations
              · Prompt Guard 2      · compaction of old turns + long-term memory  · approval buttons
              · daily quota         · fallback model on 429/5xx
                                         │
                                         ▼
                          hybridSearch: pgvector HNSW (cosine) + Postgres full-text
                          fused with reciprocal rank fusion, optional Cohere rerank
                                         │
/api/documents ──► extract text ──► Inngest job: summarise → chunk → contextual headers → embed in batches → store
                                     (durable steps, retries, per-user concurrency, throttling)

Langfuse traces every turn (retrieval spans, model calls, tokens, cost, user feedback scores)
usage_events and guardrail_events tables feed the /stats page (p50/p95 latency, cost per query)
```

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| App | Next.js 16, TypeScript, Tailwind | Full-stack in one deployable unit |
| LLM SDK | Vercel AI SDK v7 | Streaming, tool loop, tool approvals, UI message protocol |
| Chat model | Groq `openai/gpt-oss-120b` (free tier) | Fast, strong tool calling; `gpt-oss-20b` as fallback |
| Embeddings | Google `gemini-embedding-001` at 768 dims (free tier) | Good retrieval quality, task-type aware |
| Reranking | Cohere `rerank-v3.5` (optional, free trial key) | Precision boost on the fused candidates |
| Vector store | Postgres + pgvector (HNSW) | One database for vectors, full-text, app data |
| ORM | Drizzle | Typed SQL, migrations |
| Auth | Better Auth (email/password, optional GitHub) | Successor to Auth.js, data in our own DB |
| Jobs | Inngest | Durable, retryable ingestion that works on serverless |
| Tracing | Langfuse via OpenTelemetry | Traces, costs, scores, sessions |
| Guardrails | Llama Prompt Guard 2 (Groq) + heuristics + PII regex | Cheap, fast, layered |
| Tests | Vitest unit tests, custom eval harness, GitHub Actions | Quality gates on every change |

## Key design decisions

**Hybrid retrieval with RRF.** Vector search finds paraphrases; full-text search finds exact terms such as error codes (`E-22`) and part numbers that embeddings blur. Both lists are fused with reciprocal rank fusion, which needs no score calibration between the two systems. Full-text matching uses OR semantics ranked by `ts_rank_cd`, because agent-written queries are multi-word and AND-matching misses too often.

**Contextual chunk headers.** Each chunk is embedded with a header containing the document title, a one-sentence LLM summary of the document, the heading path and page number. This is a cheap form of Anthropic's contextual retrieval: one LLM call per document instead of one per chunk, which matters on free-tier limits.

**Structure-aware chunking.** Chunks follow Markdown headings and PDF pages, merge tiny sections (keeping their headings in the text), split long ones at sentence boundaries, and overlap within a section.

**Agentic RAG.** Search is a tool, not a fixed pre-step. The model rewrites the question into a query, can search again with other keywords or a document filter, and decides when it has enough. Step count is capped, and the last step disables tools so the agent must answer.

**Citations that are checked.** Every search result gets a short ref (`S1`, `S2`…) registered server-side for the turn. After generation, the server checks that each cited ref was actually retrieved and logs invalid or missing citations as guardrail events and Langfuse scores. The UI renders citations as chips that open the exact passage, and strikes through any it cannot verify.

**Context engineering.** Only the newest message travels from the browser. Older turns are summarised into a running summary once the conversation grows (compaction), tool results from older turns are dropped, search results are truncated, and the library list contains titles and IDs only. This keeps every request well inside Groq's free-tier token-per-minute limit.

**Memory.** Short-term: persisted messages plus the running summary. Long-term: a `memories` table the agent writes to with `saveMemory` when the user asks it to remember something; the latest facts are loaded into the instructions at the start of each turn.

**Security.** Retrieved text is treated as untrusted data and the system prompt says so. At ingestion, paragraphs that look like prompt injections are removed before indexing. User input passes through Llama Prompt Guard 2 plus heuristics, PII (email, phone, Aadhaar, PAN, card numbers) is redacted before it reaches the model or the database, every query is scoped by `user_id`, and destructive actions need explicit approval, signed with an HMAC secret so the client cannot forge one.

**Reliability.** Provider retries with backoff, a fallback model via language-model middleware on 429/5xx, durable ingestion steps that resume after failures, per-user concurrency limits, a daily message quota, and streams that are consumed server-side so answers are saved even if the browser disconnects.

**Evals.** 34 cases across answerable, unanswerable, direct-injection and indirect-injection questions over a synthetic corpus. Code checks score answer correctness, citations, refusals and injection resistance; an optional LLM judge scores faithfulness. Each failure is classified as a retrieval failure (right passage never retrieved) or a generation failure (retrieved but answered wrongly). The report includes a 95% confidence interval, because 34 cases cannot separate 85% from 88%.

## Run locally

Requirements: Node 22+ (24 recommended), Docker.

```bash
npm install
cp .env.example .env
docker compose up -d
npx @better-auth/cli secret
npm run db:migrate
```

Fill `.env` with `BETTER_AUTH_SECRET` (from the command above), `GROQ_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, and a random `TOOL_APPROVAL_SECRET` (`openssl rand -base64 32`). Then in two terminals:

```bash
npm run dev
npm run inngest:dev
```

Open http://localhost:3000. To skip Inngest locally, set `INGEST_MODE=inline`.

## Evals

```bash
npm run eval
npm run eval -- --judge
npm run eval -- --only hb-01,dr-03
npm run eval -- --reingest
```

Results go to `evals/results/report.md` and `latest.json`. The run exits non-zero if the pass rate is below `EVAL_MIN_PASS_RATE` (default 0.8). On the free tier, allow 10–20 minutes for a full run because of Groq's tokens-per-minute limit; tune `EVAL_DELAY_MS`.

## Tests

```bash
npm test
npm run typecheck
```

## Deploy

1. Create a Neon Postgres database, run `CREATE EXTENSION vector;` once, and run `npm run db:migrate` with its `DATABASE_URL`.
2. Import the repo into Vercel and add every variable from `.env.example`, with `BETTER_AUTH_URL` set to your production URL.
3. Install the Inngest integration from the Vercel marketplace so `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` are set, then sync the app at `/api/inngest`.
4. Add `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` for tracing.
5. Add `GROQ_API_KEY` and `GOOGLE_GENERATIVE_AI_API_KEY` as GitHub Actions secrets so evals run in CI.

## Runbook

| Watch | Where | Action |
| --- | --- | --- |
| p95 latency, cost per query | `/stats`, Langfuse dashboard | Check step counts and token usage in traces |
| Fallback usage spikes | `/stats` | Groq rate limits or outage; consider a paid tier or another provider |
| Ingestion failures | Inngest dashboard, document status | Retry the run; check extraction for scanned PDFs |
| Guardrail events | `/stats` | Review flagged inputs; tune `PROMPT_GUARD_THRESHOLD` |
| Eval regressions | GitHub Actions summary | Read failed cases; fix the largest failure category first |

## Project layout

```
src/app            pages and API routes (chat, documents, feedback, auth, inngest)
src/components     chat UI, citations, documents panel
src/lib/agent      prompt, tools, agent runner, memory and compaction, citation checks
src/lib/rag        extraction, chunking, hybrid search, ingestion
src/lib/guardrails prompt-injection detection, PII redaction
src/inngest        durable ingestion job
evals              corpus, dataset and eval runner
tests              unit tests
```
