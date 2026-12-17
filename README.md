# TL;DR Lens

A Chrome side-panel extension that turns any web page into a **schema-validated JSON summary card**:
title, TL;DR, category, sentiment, 3–5 key points, reading time and follow-up questions.

- **Free LLMs:** Google Gemini (free AI Studio key), **Ollama** (local), or any OpenAI-compatible API (Groq, OpenRouter free models).
- **Streaming:** the raw JSON appears token by token in "Live model output" while it arrives.
- **Structured output:** the model must return JSON matching `lib/schema.js`. Every reply is checked by `lib/validate.js`.
  If the check fails, the extension **retries once** and sends the exact error list back to the model.
- **Benchmark:** `bench/run.mjs` runs a fixed set of 8 pages through any model and writes `RESULTS.md`.

## Project layout

| File | What it does |
|---|---|
| `manifest.json`, `background.js` | MV3 extension. Clicking the toolbar icon opens the side panel |
| `sidepanel.html/.css/.js` | UI: settings, live stream, rendered card, metrics |
| `lib/schema.js` | JSON Schema + prompt + retry message |
| `lib/validate.js` | Dependency-free JSON Schema validator with readable errors |
| `lib/providers.js` | Streaming clients: Gemini SSE, Ollama NDJSON, OpenAI-compatible SSE |
| `lib/runner.js` | Validate → retry once with errors → report attempts, latency, tokens |
| `bench/` | Task set, benchmark runner, offline mock and self-test |

## Install the extension

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick this folder.
2. Pin **TL;DR Lens** and click it. The side panel opens.
3. Click ⚙︎ and choose a provider:
   - **Gemini:** paste a free key from <https://aistudio.google.com/apikey>. Model `gemini-3.1-flash-lite` (fastest in our tests; full Flash models were often overloaded).
   - **Ollama:** `brew install ollama`, `ollama pull gemma4:e4b`, then start it so the extension is allowed to call it:
     `OLLAMA_ORIGINS="chrome-extension://*" ollama serve`
   - **Groq / OpenRouter:** set the base URL (`https://api.groq.com/openai/v1` or `https://openrouter.ai/api/v1`) and paste your key.
4. Open any article and click **Summarise this page**.

Keys are stored only in `chrome.storage.local` on your machine.

## Run the tests and benchmark (Node 18+)

```bash
npm test                                   # validator + retry loop, offline
node bench/run.mjs --provider gemini --mock 1   # whole pipeline with a fake model
node bench/run.mjs --report                     # rebuild RESULTS.md from bench/results.json
```

Real runs (each one adds a row to `RESULTS.md`):

```bash
GEMINI_API_KEY=your_key node bench/run.mjs --provider gemini --model gemini-3.1-flash-lite
node bench/run.mjs --provider ollama --model gemma4:e4b
OPENAI_API_KEY=your_groq_key node bench/run.mjs --provider openai --model llama-3.1-8b-instant --base-url https://api.groq.com/openai/v1
```

Metrics per model: **success** (valid and correct category), **valid JSON on the first try**, **valid after retry**,
**API errors**, **average latency**, **time to first token**, **tokens**, and **cost** (free tier and local = $0).
Use `--price IN,OUT` (USD per 1M tokens) to estimate a paid-tier price.

## Demo video checklist (about 2 minutes)

1. 0:00 Say what it is in one line, then show the side panel and the provider settings.
2. 0:15 Open a news article and click **Summarise**. Point out the JSON streaming live, then the rendered card and metrics.
3. 0:45 Switch to Ollama (or Groq) and run the same page. Compare speed.
4. 1:10 Show the retry: use a tiny model (e.g. `gemma4:e2b`) or a long page until one reply fails validation.
   The red "✗ Validation failed … ↻ Retrying" block appears in the stream.
5. 1:35 Show `RESULTS.md` in the repo and run `npm test` in a terminal.
6. Upload as Unlisted or Public on YouTube, then add the link below.

**Demo video:** _add YouTube link here_

## Results

See [RESULTS.md](RESULTS.md).
