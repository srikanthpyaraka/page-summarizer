// USD per 1M tokens [input, output] for paid models. Anything not listed is treated as $0
// (Gemini on the free AI Studio tier, local Ollama). Shared by the extension and the benchmark.
export const PRICES = {
  "claude-haiku-5-5": [0.10, 0.50],
  "claude-haiku-4-5": [1.00, 5.00]
};

export function costUsd(model, inputTokens, outputTokens, price = PRICES[model]) {
  if (!price) return 0;
  return (inputTokens * price[0] + outputTokens * price[1]) / 1e6;
}

export function costLabel(provider, model, usd) {
  if (usd > 0) return usd < 0.01 ? `$${usd.toFixed(5)}` : `$${usd.toFixed(4)}`;
  return provider === "ollama" ? "$0 (local)" : PRICES[model] ? "$0" : "$0 (free tier)";
}
