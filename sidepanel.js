import { PROVIDERS } from "./lib/providers.js";
import { getPageCard } from "./lib/runner.js";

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

let settings = { provider: "gemini", model: "", apiKey: "", baseUrl: "" };
let keys = {}; // one saved key per provider
let controller = null;

for (const [id, p] of Object.entries(PROVIDERS)) $("provider").add(new Option(p.label, id));

function fillForm() {
  const p = PROVIDERS[settings.provider];
  $("provider").value = settings.provider;
  $("model").value = settings.model || p.defaultModel;
  $("baseUrl").value = settings.baseUrl || p.defaultBaseUrl;
  $("apiKey").value = keys[settings.provider] || "";
  $("keyRow").hidden = !p.needsKey;
  $("providerHint").textContent = HINTS[settings.provider];
  $("modelHints").replaceChildren(...MODEL_HINTS[settings.provider].map((m) => new Option(m)));
}

$("provider").addEventListener("change", () => {
  settings = { provider: $("provider").value, model: "", apiKey: "", baseUrl: "" };
  fillForm();
});
$("toggleSettings").addEventListener("click", () => ($("settings").hidden = !$("settings").hidden));
$("save").addEventListener("click", async () => {
  settings = { provider: $("provider").value, model: $("model").value.trim(), baseUrl: $("baseUrl").value.trim() };
  keys[settings.provider] = $("apiKey").value.trim();
  await chrome.storage.local.set({ settings, keys });
  setStatus("Settings saved.", "ok");
  $("settings").hidden = true;
});

const stored = await chrome.storage.local.get(["settings", "keys"]);
if (stored.settings) settings = stored.settings;
if (stored.keys) keys = stored.keys;
fillForm();
if (PROVIDERS[settings.provider].needsKey && !keys[settings.provider]) $("settings").hidden = false;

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

function renderCard(d) {
  const card = $("card");
  const li = (arr) => arr.map((x) => `<li>${esc(x)}</li>`).join("");
  card.innerHTML = `
    <h2>${esc(d.title)}</h2>
    <div class="tags">
      <span class="tag">${esc(d.category)}</span>
      <span class="tag">${esc(d.sentiment)}</span>
      <span class="tag">${d.reading_time_minutes} min read</span>
    </div>
    <p>${esc(d.tldr)}</p>
    <h3>Key points</h3><ul>${li(d.key_points)}</ul>
    <h3>Ask next</h3><ul>${li(d.follow_up_questions)}</ul>`;
  card.hidden = false;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

$("stop").addEventListener("click", () => controller?.abort());

$("run").addEventListener("click", async () => {
  $("card").hidden = true;
  $("metrics").textContent = "";
  $("stream").textContent = "";
  $("run").disabled = true;
  $("stop").hidden = false;
  controller = new AbortController();
  try {
    setStatus("Reading page…");
    const page = await readActivePage();
    const result = await getPageCard({
      settings: { ...settings, apiKey: keys[settings.provider] },
      page,
      signal: controller.signal,
      demoForceRetry: $("demoRetry").checked,
      onBusy: (e, ms) => setStatus(`Model busy (${e.message.match(/HTTP \d+/)?.[0] || 'network'}), retrying in ${ms / 1000}s…`, "bad"),
      onToken: (t) => {
        $("stream").append(t);
        $("stream").scrollTop = $("stream").scrollHeight;
      },
      onAttempt: (n, prevErrors) => {
        if (n === 1) return setStatus(`Streaming from ${settings.model || PROVIDERS[settings.provider].defaultModel}…`);
        const div = document.createElement("span");
        div.className = "divider";
        div.textContent = `\n\n✗ Validation failed:\n  - ${prevErrors.join("\n  - ")}\n↻ Retrying with the errors…\n\n`;
        $("stream").append(div);
        setStatus("Validation failed, retrying once…", "bad");
      }
    });
    const a = result.attempts;
    $("metrics").textContent =
      `Attempts ${a.length} · first token ${Math.round(result.ttftMs)} ms · total ${(result.latencyMs / 1000).toFixed(2)} s · ` +
      `tokens ${result.inputTokens} in / ${result.outputTokens} out`;
    if (result.ok) {
      renderCard(result.data);
      setStatus(a.length === 1 ? "✓ Valid JSON on the first try" : "✓ Valid JSON after one retry", "ok");
    } else {
      setStatus(`✗ Still invalid after retry: ${a.at(-1).errors.slice(0, 3).join("; ")}`, "bad");
    }
  } catch (e) {
    setStatus(e.name === "AbortError" ? "Stopped." : `Error: ${e.message}`, "bad");
  } finally {
    $("run").disabled = false;
    $("stop").hidden = true;
  }
});
