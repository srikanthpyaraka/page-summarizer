# Benchmark results

Task set: `bench/tasks.json` (8 pages: news, tutorial, product, research, opinion, documentation).
Success = reply passes the JSON Schema (after at most one retry) **and** picks the expected category.
API errors = tasks where the provider never answered (busy 503 / timeout after 3 backoff retries).

| Model | Provider | Success | Valid JSON (1st try) | Valid JSON (after retry) | API errors | Avg latency | Avg first token | Tokens in / out | Cost (all tasks) |
|---|---|---|---|---|---|---|---|---|---|
| gemini-3.5-flash | gemini | 50% | 50% | 50% | 4 | 74.29 s | 73.26 s | 3004 / 4024 | $0 (free tier) |
| gemini-3.1-flash-lite | gemini | 100% | 100% | 100% | 0 | 2.20 s | 1.40 s | 6131 / 2014 | $0 (free tier) |
| gemma4:e4b | ollama | 100% | 100% | 100% | 0 | 19.21 s | 15.49 s | 6251 / 7055 | $0 (local) |
| claude-haiku-5-5 | anthropic | 100% | 100% | 100% | 0 | 2.05 s | 0.78 s | 7730 / 2847 | $0.0022 |

Latency and first-token time are averaged over answered tasks and include the validation retry when one was needed.
Cost is what the run actually cost: Gemini on the free AI Studio tier and Ollama on this machine are $0; Claude Haiku 5.5 is billed at $0.10 / $0.50 per 1M input / output tokens.
Pass `--price IN,OUT` (USD per 1M tokens) to estimate a paid-tier price instead. Raw per-task data: `bench/results.json`.
