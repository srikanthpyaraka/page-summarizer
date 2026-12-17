// Streaming chat clients. Each streamChat() call returns
// { text, ttftMs, latencyMs, inputTokens, outputTokens } and calls onToken(chunk) as text arrives.
// Uses only fetch + ReadableStream, so it runs in a Chrome extension and in Node 18+.
import { PAGE_CARD_SCHEMA } from "./schema.js";
// Official Anthropic SDK, bundled by `npm run build:sdk` so it loads in the extension without a build step.
import { Anthropic } from "../vendor/anthropic-sdk.js";

export const PROVIDERS = {
  gemini: {
    label: "Google Gemini",
    defaultModel: "gemini-3.1-flash-lite",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    needsKey: true
  },
  anthropic: {
    label: "Anthropic Claude",
    defaultModel: "claude-haiku-5-5",
    defaultBaseUrl: "https://api.anthropic.com",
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
  // In Node the Anthropic SDK can also find credentials itself (ANTHROPIC_API_KEY or `ant auth login`).
  const inBrowser = typeof window !== "undefined";
  if (p.needsKey && !apiKey && (provider !== "anthropic" || inBrowser)) throw new Error(`${p.label} needs an API key.`);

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
  } else if (provider === "anthropic") {
    // The SDK retries 429/5xx/connection errors itself (maxRetries), so errors are rethrown
    // without "HTTP" in the message and streamChat() does not retry them a second time.
    const client = new Anthropic({
      apiKey: apiKey || undefined,
      baseURL: baseUrl,
      maxRetries: 2,
      dangerouslyAllowBrowser: true // the key is the user's own, kept in this extension's local storage
    });
    const system = messages.find((m) => m.role === "system")?.content;
    try {
      const stream = client.messages.stream(
        {
          model,
          max_tokens: 16000,
          system,
          messages: messages.filter((m) => m.role !== "system"),
          output_config: { effort: "low" } // short summarisation task: keep thinking light
        },
        { signal }
      );
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") emit(event.delta.text);
      }
      const final = await stream.finalMessage();
      inputTokens = final.usage.input_tokens;
      outputTokens = final.usage.output_tokens;
      if (final.stop_reason === "refusal") throw new Error("Claude declined to summarise this page (stop_reason: refusal).");
      if (final.stop_reason === "max_tokens") throw new Error("Claude hit max_tokens before finishing the JSON.");
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new Error("Anthropic: the API key was rejected (401). Check it in settings.");
      if (e instanceof Anthropic.NotFoundError) throw new Error(`Anthropic: model "${model}" not found (404).`);
      if (e instanceof Anthropic.RateLimitError) throw new Error("Anthropic: rate limited (429) after retries. Try again shortly.");
      if (e instanceof Anthropic.APIError) throw new Error(`Anthropic API error ${e.status ?? ""}: ${e.message}`);
      throw e;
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
