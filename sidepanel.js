import { PROVIDERS } from "./lib/providers.js";
import { getPageCard } from "./lib/runner.js";
import { costUsd, costLabel } from "./lib/pricing.js";

const $ = (id) => document.getElementById(id);
const MODEL_HINTS = {
  gemini: ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.8-flash"],
  anthropic: ["claude-haiku-5-5", "claude-haiku-4-5"],
  ollama: ["gemma4:e4b", "gemma4:e2b", "gemma4:12b", "qwen3.8"],
  openai: ["llama-3.1-8b-instant", "llama-3.3-70b-versatile", "meta-llama/llama-3.3-70b-instruct:free"]
};
const HINTS = {
  gemini: "Free key at aistudio.google.com → Get API key.",
  anthropic: "Create an API key at platform.claude.com → API keys.",
  ollama: 'Run: OLLAMA_ORIGINS="chrome-extension://*" ollama serve',
  openai: "Groq: api.groq.com/openai/v1 · OpenRouter: openrouter.ai/api/v1"
};

// Stored state: the main provider, plus a model / base URL / key per provider.
let primary = "gemini";
let profiles = {}; // { [provider]: { model, baseUrl } }
let keys = {}; // { [provider]: apiKey }
let controller = null;

for (const [id, p] of Object.entries(PROVIDERS)) $("provider").add(new Option(p.label, id));

const configFor = (provider) => {
  const p = PROVIDERS[provider];
  const prof = profiles[provider] || {};
  return { provider, model: prof.model || p.defaultModel, baseUrl: prof.baseUrl || p.defaultBaseUrl, apiKey: keys[provider] || "" };
};
const isReady = (provider) => !PROVIDERS[provider].needsKey || !!keys[provider];

function fillForm(provider) {
  const c = configFor(provider);
  $("provider").value = provider;
  $("model").value = c.model;
  $("baseUrl").value = c.baseUrl;
  $("apiKey").value = c.apiKey;
  $("keyRow").hidden = !PROVIDERS[provider].needsKey;
  $("providerHint").textContent = HINTS[provider];
  $("modelHints").replaceChildren(...MODEL_HINTS[provider].map((m) => new Option(m)));
}

function refreshChoices() {
  const c = configFor(primary);
  $("current").textContent = `Main model: ${PROVIDERS[primary].label} · ${c.model}`;
  const previous = $("compareProvider").value;
  const others = Object.keys(PROVIDERS).filter((p) => p !== primary);
  $("compareProvider").replaceChildren(
    ...others.map((p) => {
      const o = new Option(`${PROVIDERS[p].label} · ${configFor(p).model}${isReady(p) ? "" : " (add key in ⚙︎)"}`, p);
      o.disabled = !isReady(p);
      return o;
    })
  );
  const pick = [previous, "anthropic", "gemini", ...others].find((p) => others.includes(p) && isReady(p));
  if (pick) $("compareProvider").value = pick;
  $("compare").disabled = !pick;
}

$("provider").addEventListener("change", () => fillForm($("provider").value));
$("toggleSettings").addEventListener("click", () => ($("settings").hidden = !$("settings").hidden));
$("save").addEventListener("click", async () => {
  const provider = $("provider").value;
  profiles[provider] = { model: $("model").value.trim(), baseUrl: $("baseUrl").value.trim() };
  keys[provider] = $("apiKey").value.trim();
  primary = provider;
  await chrome.storage.local.set({ primary, profiles, keys });
  refreshChoices();
  setStatus("Settings saved.", "ok");
  $("settings").hidden = true;
});

const stored = await chrome.storage.local.get(["primary", "profiles", "keys", "settings"]);
keys = stored.keys || {};
profiles = stored.profiles || {};
primary = stored.primary || stored.settings?.provider || "gemini";
if (stored.settings && !stored.profiles) profiles[primary] = { model: stored.settings.model, baseUrl: stored.settings.baseUrl }; // older versions
fillForm(primary);
refreshChoices();
if (!isReady(primary)) $("settings").hidden = false;

function setStatus(text, cls = "") {
  $("status").textContent = text;
  $("status").className = `status ${cls}`;
}

async function readActivePage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || /^(chrome|edge|about|chrome-extension):/.test(tab.url || "")) throw new Error("Open a normal web page first.");
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const root = document.querySelector("article, main, [role=main]") || document.body;
      const text = root.innerText.replace(/\n{3,}/g, "\n\n").trim();
      return { title: document.title, url: location.href, wordCount: text.split(/\s+/).length, text: text.slice(0, 15000) };
    }
  });
  if (!result?.text || result.text.length < 50) throw new Error("This page has almost no readable text.");
  return result;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function cardHtml(d) {
  const li = (arr) => arr.map((x) => `<li>${esc(x)}</li>`).join("");
  return `
    <h2>${esc(d.title)}</h2>
    <div class="tags">
      <span class="tag">${esc(d.category)}</span>
      <span class="tag">${esc(d.sentiment)}</span>
      <span class="tag">${d.reading_time_minutes} min read</span>
    </div>
    <p>${esc(d.tldr)}</p>
    <h3>Key points</h3><ul>${li(d.key_points)}</ul>
    <h3>Ask next</h3><ul>${li(d.follow_up_questions)}</ul>`;
}

// One "lane" = one model run: heading, status, live stream, card, metrics.
function makeLane(cfg) {
  const el = document.createElement("section");
  el.className = "lane";
  el.innerHTML = `
    <h4>${esc(PROVIDERS[cfg.provider].label)} <small>${esc(cfg.model)}</small></h4>
    <div class="laneStatus"></div>
    <details open><summary>Live model output</summary><pre></pre></details>
    <article class="card" hidden></article>
    <div class="metrics"></div>`;
  $("lanes").append(el);
  const q = (s) => el.querySelector(s);
  return {
    status: (text, cls = "") => { q(".laneStatus").textContent = text; q(".laneStatus").className = `laneStatus ${cls}`; },
    append: (node) => { q("pre").append(node); q("pre").scrollTop = q("pre").scrollHeight; },
    card: (d) => { q(".card").innerHTML = cardHtml(d); q(".card").hidden = false; },
    metrics: (t) => (q(".metrics").textContent = t)
  };
}

async function runLane(cfg, page, signal) {
  const lane = makeLane(cfg);
  lane.status("Waiting for first token…");
  try {
    const r = await getPageCard({
      settings: cfg,
      page,
      signal,
      demoForceRetry: $("demoRetry").checked,
      onBusy: (e, ms) => lane.status(`Model busy (${e.message.match(/HTTP \d+/)?.[0] || "network"}), retrying in ${ms / 1000}s…`, "bad"),
      onToken: (t) => {
        lane.append(t);
        lane.status("Streaming…");
      },
      onAttempt: (n, prevErrors) => {
        if (n === 1) return;
        const div = document.createElement("span");
        div.className = "divider";
        div.textContent = `\n\n✗ Validation failed:\n  - ${prevErrors.join("\n  - ")}\n↻ Retrying with the errors…\n\n`;
        lane.append(div);
        lane.status("Validation failed, retrying once…", "bad");
      }
    });
    const usd = costUsd(cfg.model, r.inputTokens, r.outputTokens);
    lane.metrics(
      `Attempts ${r.attempts.length} · first token ${Math.round(r.ttftMs)} ms · total ${(r.latencyMs / 1000).toFixed(2)} s · ` +
        `tokens ${r.inputTokens} in / ${r.outputTokens} out · ${costLabel(cfg.provider, cfg.model, usd)}`
    );
    if (r.ok) {
      lane.card(r.data);
      lane.status(r.attempts.length === 1 ? "✓ Valid JSON on the first try" : "✓ Valid JSON after one retry", "ok");
    } else {
      lane.status(`✗ Still invalid after retry: ${r.attempts.at(-1).errors.slice(0, 3).join("; ")}`, "bad");
    }
    return { cfg, ...r, usd };
  } catch (e) {
    const msg = e.name === "AbortError" ? "Stopped." : e.message;
    lane.status(`Error: ${msg}`, "bad");
    return { cfg, ok: false, error: msg, attempts: [] };
  }
}

function renderCompareTable(results) {
  const done = results.filter((r) => r.attempts.length);
  const best = (key, pick) => {
    const vals = done.filter((r) => r.ok).map((r) => r[key]);
    return vals.length > 1 ? pick(...vals) : null;
  };
  const fastest = best("latencyMs", Math.min), firstTok = best("ttftMs", Math.min), cheapest = best("usd", Math.min);
  const cell = (r, key, text, bestVal) => `<td class="${bestVal !== null && r.ok && r[key] === bestVal ? "best" : ""}">${text}</td>`;
  const rows = results.map((r) => r.error
    ? `<tr><td>${esc(r.cfg.model)}</td><td colspan="5">Error: ${esc(r.error)}</td></tr>`
    : `<tr>
        <td>${esc(r.cfg.model)}</td>
        <td>${r.ok ? (r.firstTryValid ? "✓ 1st try" : "✓ after retry") : "✗"}</td>
        ${cell(r, "ttftMs", `${(r.ttftMs / 1000).toFixed(2)} s`, firstTok)}
        ${cell(r, "latencyMs", `${(r.latencyMs / 1000).toFixed(2)} s`, fastest)}
        <td>${r.inputTokens} / ${r.outputTokens}</td>
        ${cell(r, "usd", costLabel(r.cfg.provider, r.cfg.model, r.usd), cheapest)}
      </tr>`).join("");
  const cats = results.filter((r) => r.ok).map((r) => r.data.category);
  const agree = cats.length === 2
    ? `<p class="agree">${cats[0] === cats[1] ? `Both models chose category “${esc(cats[0])}”.` : `Models disagree on category: “${esc(cats[0])}” vs “${esc(cats[1])}”.`}</p>`
    : "";
  $("compareTable").innerHTML = `
    <table>
      <thead><tr><th>Model</th><th>Valid JSON</th><th>First token</th><th>Total</th><th>Tokens in / out</th><th>Cost</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>${agree}`;
}

async function start(compare) {
  $("lanes").replaceChildren();
  $("lanes").className = compare ? "lanes-2" : "";
  $("compareTable").innerHTML = "";
  $("run").disabled = $("compare").disabled = true;
  $("stop").hidden = false;
  controller = new AbortController();
  try {
    setStatus("Reading page…");
    const page = await readActivePage();
    const cfgs = [configFor(primary)];
    if (compare) cfgs.push(configFor($("compareProvider").value));
    setStatus(compare ? `Comparing ${cfgs.map((c) => c.model).join(" vs ")} on the same page…` : `Summarising with ${cfgs[0].model}…`);
    const results = await Promise.all(cfgs.map((c) => runLane(c, page, controller.signal)));
    if (compare) renderCompareTable(results);
    const okCount = results.filter((r) => r.ok).length;
    setStatus(compare ? `Done: ${okCount} of 2 models returned valid JSON.` : results[0].ok ? "Done." : "Finished with errors.", okCount === results.length ? "ok" : "bad");
  } catch (e) {
    setStatus(`Error: ${e.message}`, "bad");
  } finally {
    $("run").disabled = false;
    $("stop").hidden = true;
    refreshChoices();
  }
}

$("run").addEventListener("click", () => start(false));
$("compare").addEventListener("click", () => start(true));
$("stop").addEventListener("click", () => controller?.abort());
