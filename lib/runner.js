// Ask for a page card, validate it, and retry ONCE with the validation errors.
import { PAGE_CARD_SCHEMA, DEMO_BREAK_INSTRUCTION, buildMessages, retryMessage } from "./schema.js";
import { parseAndValidate } from "./validate.js";
import { streamChat } from "./providers.js";

export const MAX_ATTEMPTS = 2;

export async function getPageCard({ settings, page, onToken = () => {}, onAttempt = () => {}, signal, onBusy, demoForceRetry = false, chat = streamChat }) {
  let messages = buildMessages(page);
  const attempts = [];
  for (let n = 1; n <= MAX_ATTEMPTS; n++) {
    onAttempt(n, attempts[attempts.length - 1]?.errors);
    const sent = n === 1 && demoForceRetry
      ? messages.map((m, i) => (i === messages.length - 1 ? { ...m, content: m.content + DEMO_BREAK_INSTRUCTION } : m))
      : messages;
    const res = await chat({ ...settings, messages: sent, onToken, signal, onBusy });
    const check = parseAndValidate(PAGE_CARD_SCHEMA, res.text);
    attempts.push({ n, ...res, parsed: check.parsed, valid: check.ok, errors: check.errors });
    if (check.ok) return summarise(true, check.data, attempts);
    messages = [...messages, { role: "assistant", content: res.text }, { role: "user", content: retryMessage(check.errors) }];
  }
  return summarise(false, null, attempts);
}

function summarise(ok, data, attempts) {
  const sum = (k) => attempts.reduce((a, x) => a + (x[k] || 0), 0);
  return {
    ok,
    data,
    attempts,
    firstTryValid: attempts[0].valid,
    ttftMs: attempts[0].ttftMs,
    latencyMs: sum("latencyMs"),
    inputTokens: sum("inputTokens"),
    outputTokens: sum("outputTokens")
  };
}
