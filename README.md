# Page Summarizer

A Chrome side-panel extension that turns any web page into a **schema-validated JSON summary card**:
title, a short summary (`tldr`), category, sentiment, 3–5 key points, reading time and follow-up questions.

- **Models:** Google **Gemini Flash** (free AI Studio key), **Claude Haiku 5.5** (official Anthropic SDK), **Ollama** (local), or any OpenAI-compatible API (Groq, OpenRouter).
- **Streaming:** the raw JSON appears token by token in "Live model output" while it arrives.
- **Structured output:** the model must return JSON matching `lib/schema.js`. Every reply is checked by `lib/validate.js`.
  If the check fails, the extension **retries once** and sends the exact error list back to the model.
- **Compare mode:** **Compare ⇄** runs the current page on two models at once (e.g. Gemini Flash-Lite vs Claude Haiku), streams both side by side,
  and shows a table of valid JSON, first-token time, total time, tokens and cost, highlighting the faster and cheaper model.
- **Benchmark:** `bench/run.mjs` runs a fixed set of 8 pages through any model and writes `RESULTS.md`.

## Project layout

| File | What it does |
|---|---|
| `manifest.json`, `background.js` | MV3 extension. Clicking the toolbar icon opens the side panel |
| `sidepanel.html/.css/.js` | UI: settings, live stream, rendered card, metrics |
| `lib/schema.js` | JSON Schema + prompt + retry message |
| `lib/validate.js` | Dependency-free JSON Schema validator with readable errors |
| `lib/providers.js` | Streaming clients: Gemini SSE, Claude (Anthropic SDK `messages.stream`), Ollama NDJSON, OpenAI-compatible SSE |
| `vendor/anthropic-sdk.js` | The official `@anthropic-ai/sdk`, bundled so the extension needs no build step. Rebuild with `npm install && npm run build:sdk` |
| `lib/pricing.js` | Per-model prices and cost labels, shared by the panel and the benchmark |
| `lib/runner.js` | Validate → retry once with errors → report attempts, latency, tokens |
| `bench/` | Task set, benchmark runner, offline mock and self-test |

## Install the extension

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick this folder.
2. Pin **Page Summarizer** and click it. The side panel opens.
3. Click ⚙︎ and choose a provider:
   - **Gemini:** paste a free key from <https://aistudio.google.com/apikey>. Model `gemini-3.1-flash-lite` (fastest in our tests; full Flash models were often overloaded).
   - **Ollama:** `brew install ollama`, `ollama pull gemma4:e4b`, then start it so the extension is allowed to call it:
     `OLLAMA_ORIGINS="chrome-extension://*" ollama serve`
   - **Claude Haiku:** provider **Anthropic Claude**, model `claude-haiku-5-5`. Paste an API key from <https://platform.claude.com> → API keys.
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
ant auth login   # or set ANTHROPIC_API_KEY
node bench/run.mjs --provider anthropic --model claude-haiku-5-5
OPENAI_API_KEY=your_groq_key node bench/run.mjs --provider openai --model llama-3.1-8b-instant --base-url https://api.groq.com/openai/v1
```

Metrics per model: **success** (valid and correct category), **valid JSON on the first try**, **valid after retry**,
**API errors**, **average latency**, **time to first token**, **tokens**, and **cost** (free tier and local = $0).
Use `--price IN,OUT` (USD per 1M tokens) to estimate a paid-tier price.

## Demo video

Step-by-step setup, a shot list with narration, and upload steps are in **[DEMO.md](DEMO.md)**.
To show the retry on camera, use Gemini and tick **"Demo: make the first reply break the schema"** in the panel (Claude Haiku and Ollama keep to the schema even when told not to). The first reply is
told to break three rules, the validator catches the errors, and the real retry (sent without that instruction) fixes them.

**Demo video:** https://youtu.be/qSCmc43Pagg

## Results

See [RESULTS.md](RESULTS.md).
