// Offline fake model for testing the pipeline: the first reply breaks the schema, the retry fixes it.
export async function mockChat({ messages, onToken }) {
  const isRetry = messages.length > 2;
  const cat = /Step 1|1\. Mix/.test(messages[1].content) ? "tutorial" : "news";
  const card = { title: "Mock title", tldr: "A mock summary that is long enough to pass.", category: cat, sentiment: "neutral",
    key_points: isRetry ? ["Point one", "Point two", "Point three"] : ["Only one"], reading_time_minutes: 1,
    follow_up_questions: ["What next?", "Why so?"] };
  const text = JSON.stringify(card);
  for (let i = 0; i < text.length; i += 12) onToken(text.slice(i, i + 12));
  return { text, ttftMs: 5, latencyMs: 20, inputTokens: 500, outputTokens: 120 };
}
