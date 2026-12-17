#!/usr/bin/env node
// Runs every task in bench/tasks.json through one provider/model, appends a summary to
// bench/results.json and rewrites RESULTS.md with a comparison table of every model run so far.
//
//   GEMINI_API_KEY=... node bench/run.mjs --provider gemini --model gemini-2.5-flash
//   ANTHROPIC_API_KEY=... node bench/run.mjs --provider anthropic --model claude-haiku-5-5
//   node bench/run.mjs --provider ollama --model gemma4:e4b
//   OPENAI_API_KEY=... node bench/run.mjs --provider openai --model llama-3.1-8b-instant --base-url https://api.groq.com/openai/v1
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getPageCard } from "../lib/runner.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(
  process.argv.slice(2).join(" ").split(/\s*--/).filter(Boolean).map((s) => { const [k, ...v] = s.split(/\s+/); return [k, v.join(" ")]; })
);
const provider = args.provider || "gemini";
const model = args.model;
const apiKey = { gemini: process.env.GEMINI_API_KEY, anthropic: process.env.ANTHROPIC_API_KEY, openai: process.env.OPENAI_API_KEY }[provider];
// USD per 1M tokens [input, output], paid tier. Free tier / local = $0 actual. Check current prices before publishing.
// USD per 1M tokens [input, output] for paid models. Models not listed (Gemini free tier, Ollama) cost $0.
const PRICES = { "claude-haiku-5-5": [0.10, 0.50], "claude-haiku-4-5": [1.00, 5.00] };
const price = args.price ? args.price.split(",").map(Number) : provider === "ollama" ? [0, 0] : PRICES[model] || [0, 0];
const chat = args.mock ? (await import("./mock.mjs")).mockChat : undefined;

if ("report" in args) { writeReport(JSON.parse(fs.readFileSync(path.join(here, "results.json"), "utf8"))); process.exit(0); }
const tasks = JSON.parse(fs.readFileSync(path.join(here, "tasks.json"), "utf8"));
const rows = [];
console.log(`\n${provider} / ${model || "(default)"} — ${tasks.length} tasks\n`);

for (const t of tasks) {
  const page = { title: t.title, url: t.url, text: t.text, wordCount: t.text.split(/\s+/).length };
  let r;
  try {
    r = await getPageCard({ settings: { provider, model, apiKey, baseUrl: args["base-url"] }, page, chat, signal: AbortSignal.timeout(180000),
      onBusy: (e, ms) => console.log(`  … ${e.message.match(/HTTP \d+|fetch failed/)?.[0] || 'error'}, retrying in ${ms / 1000}s`) });
  } catch (e) {
    r = { ok: false, error: e.message, attempts: [], latencyMs: 0, ttftMs: 0, inputTokens: 0, outputTokens: 0, firstTryValid: false };
  }
  const correct = r.ok && r.data.category === t.expected_category;
  rows.push({ id: t.id, ok: r.ok, correct, firstTryValid: r.firstTryValid, attempts: r.attempts.length,
    latencyMs: r.latencyMs, ttftMs: r.ttftMs, inputTokens: r.inputTokens, outputTokens: r.outputTokens,
    got: r.data?.category, expected: t.expected_category, error: r.error || (!r.ok ? r.attempts.at(-1)?.errors : undefined) });
  console.log(`${correct ? "✓" : "✗"} ${t.id.padEnd(20)} valid=${r.ok} 1st=${r.firstTryValid} tries=${r.attempts.length} ` +
    `${(r.latencyMs / 1000).toFixed(2)}s cat=${r.data?.category ?? "-"}${r.error ? "  ERROR " + r.error : ""}`);
}

const n = rows.length;
const pct = (f) => Math.round((100 * rows.filter(f).length) / n);
const avg = (k) => rows.reduce((a, x) => a + x[k], 0) / n;
const tokIn = rows.reduce((a, x) => a + x.inputTokens, 0), tokOut = rows.reduce((a, x) => a + x.outputTokens, 0);
const summary = {
  date: new Date().toISOString().slice(0, 10), provider, model: model || "(default)", tasks: n,
  success: pct((x) => x.correct), validFirstTry: pct((x) => x.firstTryValid), validAfterRetry: pct((x) => x.ok),
  avgLatencyS: +(avg("latencyMs") / 1000).toFixed(2), avgTtftS: +(avg("ttftMs") / 1000).toFixed(2),
  apiErrors: rows.filter((x) => x.attempts === 0).length, price,
  tokensIn: tokIn, tokensOut: tokOut, costUsd: +((tokIn * price[0] + tokOut * price[1]) / 1e6).toFixed(5), rows
};
console.log(`\nSuccess ${summary.success}% · valid 1st try ${summary.validFirstTry}% · valid after retry ${summary.validAfterRetry}% · ` +
  `avg ${summary.avgLatencyS}s · cost $${summary.costUsd}`);

if (args.mock) process.exit(0); // never write mock runs into the results
const resultsFile = path.join(here, "results.json");
const all = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, "utf8")) : [];
const key = (s) => `${s.provider}/${s.model}`;
const merged = [...all.filter((s) => key(s) !== key(summary)), summary];
fs.writeFileSync(resultsFile, JSON.stringify(merged, null, 2));

writeReport(merged);
console.log("Wrote RESULTS.md and bench/results.json");

function writeReport(merged) {
  const cost = (s) => s.costUsd > 0 ? `$${s.costUsd}` : s.provider === "ollama" ? "$0 (local)" : "$0 (free tier)";
  const n = merged[0]?.tasks ?? 0;
  const md = [
    "# Benchmark results", "",
    `Task set: \`bench/tasks.json\` (${n} pages: news, tutorial, product, research, opinion, documentation).`,
    "Success = reply passes the JSON Schema (after at most one retry) **and** picks the expected category.",
    "API errors = tasks where the provider never answered (busy 503 / timeout after 3 backoff retries).", "",
    "| Model | Provider | Success | Valid JSON (1st try) | Valid JSON (after retry) | API errors | Avg latency | Avg first token | Tokens in / out | Cost (all tasks) |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...merged.map((s) => {
      const okRows = s.rows.filter((r) => r.ok);
      const avgOk = (k) => okRows.length ? (okRows.reduce((a, r) => a + r[k], 0) / okRows.length / 1000).toFixed(2) + " s" : "–";
      const errs = s.apiErrors ?? s.rows.filter((r) => r.attempts === 0).length;
      return `| ${s.model} | ${s.provider} | ${s.success}% | ${s.validFirstTry}% | ${s.validAfterRetry}% | ${errs} | ${avgOk("latencyMs")} | ${avgOk("ttftMs")} | ${s.tokensIn} / ${s.tokensOut} | ${cost(s)} |`;
    }),
    "",
    "Latency and first-token time are averaged over answered tasks and include the validation retry when one was needed.",
    "Cost is what the run actually cost: Gemini on the free AI Studio tier and Ollama on this machine are $0; Claude Haiku 5.5 is billed at $0.10 / $0.50 per 1M input / output tokens.",
    "Pass `--price IN,OUT` (USD per 1M tokens) to estimate a paid-tier price instead. Raw per-task data: `bench/results.json`.", ""
  ].join("\n");
  fs.writeFileSync(path.join(here, "..", "RESULTS.md"), md);
}
