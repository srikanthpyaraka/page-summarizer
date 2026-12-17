// Streaming chat clients. Each streamChat() call returns
// { text, ttftMs, latencyMs, inputTokens, outputTokens } and calls onToken(chunk) as text arrives.
// Uses only fetch + ReadableStream, so it runs in a Chrome extension and in Node 18+.
import { PAGE_CARD_SCHEMA } from "./schema.js";

export const PROVIDERS = {
  gemini: {
    label: "Google Gemini",
    defaultModel: "gemini-3.1-flash-lite",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    needsKey: true
  },
  ollama: {
    label: "Ollama (local)",
    defaultModel: "gemma4:e4b",
    defaultBaseUrl: "http://localhost:11434",
    needsKey: false
  },
  openai: {
    label: "OpenAI-compatible (Groq, OpenRouter…)",
    defaultModel: "llama-3.1-8b-instant",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    needsKey: true
  }
};

async function* lines(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      yield buf.slice(0, i).replace(/\r$/, "");
      buf = buf.slice(i + 1);
    }
  }
  if (buf.trim()) yield buf;
}

async function* sseData(response) {
  for await (const line of lines(response)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") return;
    if (data) yield JSON.parse(data);
  }
}

async function ensureOk(res, provider) {
  if (res.ok) return;
  let detail = "";
  try { detail = (await res.text()).slice(0, 400); } catch {}
  let hint = "";
  if (provider === "ollama" && res.status === 403)
    hint = " — start Ollama with OLLAMA_ORIGINS=\"chrome-extension://*\" so the extension may call it.";
  throw new Error(`${provider} HTTP ${res.status}: ${detail}${hint}`);
}

// Retries busy/rate-limited/network errors (before any token arrives) with backoff.
// This is separate from the single validation retry in runner.js.
const TRANSIENT = /HTTP (429|500|502|503|504)|fetch failed|network|ECONNRESET/i;
export async function streamChat(opts) {
  const waits = [2000, 5000, 12000];
  for (let i = 0; ; i++) {
    let started = false;
    try {
      return await streamOnce({ ...opts, onToken: (t) => { started = true; (opts.onToken || (() => {}))(t); } });
    } catch (e) {
      if (started || opts.signal?.aborted || i >= waits.length || !TRANSIENT.test(e.message)) throw e;
      opts.onBusy?.(e, waits[i]);
      await new Promise((r) => setTimeout(r, waits[i]));
    }
  }
}

async function streamOnce({ provider, model, apiKey, baseUrl, messages, onToken = () => {}, signal }) {
  const p = PROVIDERS[provider];
  if (!p) throw new Error(`Unknown provider: ${provider}`);
  model ||= p.defaultModel;
  baseUrl = (baseUrl || p.defaultBaseUrl).replace(/\/$/, "");
  if (p.needsKey && !apiKey) throw new Error(`${p.label} needs an API key.`);

  const t0 = performance.now();
  let ttftMs = null, text = "", inputTokens = 0, outputTokens = 0;
  const emit = (chunk) => {
    if (!chunk) return;
    if (ttftMs === null) ttftMs = performance.now() - t0;
    text += chunk;
    onToken(chunk);
  };

  if (provider === "gemini") {
    const system = messages.find((m) => m.role === "system")?.content;
    const contents = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
    const res = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        contents,
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" }
      })
    });
    await ensureOk(res, provider);
    for await (const ev of sseData(res)) {
      for (const part of ev.candidates?.[0]?.content?.parts || []) if (!part.thought) emit(part.text);
      if (ev.usageMetadata) {
        inputTokens = ev.usageMetadata.promptTokenCount ?? inputTokens;
        outputTokens = (ev.usageMetadata.candidatesTokenCount ?? 0) + (ev.usageMetadata.thoughtsTokenCount ?? 0);
      }
    }
  } else if (provider === "ollama") {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, stream: true, format: PAGE_CARD_SCHEMA, options: { temperature: 0.2 } })
    });
    await ensureOk(res, provider);
    for await (const line of lines(res)) {
      if (!line.trim()) continue;
      const ev = JSON.parse(line);
      if (ev.error) throw new Error(`ollama: ${ev.error}`);
      emit(ev.message?.content);
      if (ev.done) { inputTokens = ev.prompt_eval_count ?? 0; outputTokens = ev.eval_count ?? 0; }
    }
  } else {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model, messages, stream: true, temperature: 0.2,
        response_format: { type: "json_object" },
        stream_options: { include_usage: true }
      })
    });
    await ensureOk(res, provider);
    for await (const ev of sseData(res)) {
      emit(ev.choices?.[0]?.delta?.content);
      if (ev.usage) { inputTokens = ev.usage.prompt_tokens ?? 0; outputTokens = ev.usage.completion_tokens ?? 0; }
    }
  }

  return { text, ttftMs: ttftMs ?? performance.now() - t0, latencyMs: performance.now() - t0, inputTokens, outputTokens };
}
