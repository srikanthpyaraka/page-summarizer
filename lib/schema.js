// The JSON Schema every model reply must satisfy. Shared by the extension and the benchmark.
export const CATEGORIES = ["news", "tutorial", "product", "research", "opinion", "documentation", "other"];

export const PAGE_CARD_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "tldr", "category", "sentiment", "key_points", "reading_time_minutes", "follow_up_questions"],
  properties: {
    title: { type: "string", minLength: 3, maxLength: 120 },
    tldr: { type: "string", minLength: 20, maxLength: 400 },
    category: { type: "string", enum: CATEGORIES },
    sentiment: { type: "string", enum: ["positive", "neutral", "negative", "mixed"] },
    key_points: { type: "array", minItems: 3, maxItems: 5, items: { type: "string", minLength: 5, maxLength: 200 } },
    reading_time_minutes: { type: "integer", minimum: 1, maximum: 120 },
    follow_up_questions: { type: "array", minItems: 2, maxItems: 3, items: { type: "string", minLength: 5 } }
  }
};

export const SYSTEM_PROMPT = `You analyse web pages and return a "page card".
Reply with ONLY one JSON object: no markdown fences, no comments, no text before or after it.
The object must validate against this JSON Schema:
${JSON.stringify(PAGE_CARD_SCHEMA, null, 2)}
Rules:
- "category" picks the closest value from the enum; use "other" only if nothing fits.
- "key_points" holds 3 to 5 short factual bullets taken from the page.
- "reading_time_minutes" is a whole number estimate for the original page (about 230 words per minute).
- "follow_up_questions" holds 2 or 3 questions a curious reader would ask next.`;

export function buildMessages(page) {
  const user = `Page title: ${page.title || "(none)"}\nURL: ${page.url || "(none)"}\nWord count: ${page.wordCount ?? "unknown"}\n\n--- PAGE TEXT ---\n${page.text}`;
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: user }
  ];
}

export function retryMessage(errors) {
  return `Your previous reply failed validation:\n- ${errors.join("\n- ")}\nReturn ONLY the corrected JSON object that satisfies the schema.`;
}
