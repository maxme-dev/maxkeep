/**
 * Cost extraction from Claude SDK result messages.
 */

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

export interface CostInfo {
  tokens: TokenUsage;
  costUsd: number;
  modelUsage: Record<string, { inputTokens: number; outputTokens: number; costUsd: number }>;
}

const ZERO_TOKENS: TokenUsage = {
  inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0,
};

export function extractCostFromResult(msg: any): CostInfo {
  const costUsd = msg.total_cost_usd ?? 0;
  let tokens: TokenUsage = { ...ZERO_TOKENS };
  const usage = msg.usage;
  if (usage) {
    tokens = {
      inputTokens: usage.input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      cacheCreationTokens: usage.cache_creation_input_tokens ?? 0,
    };
  }

  const modelUsage: Record<string, { inputTokens: number; outputTokens: number; costUsd: number }> = {};
  const mu = msg.modelUsage as Record<string, any> | undefined;
  if (mu) {
    for (const [modelId, data] of Object.entries(mu)) {
      modelUsage[modelId] = {
        inputTokens: data.inputTokens ?? 0,
        outputTokens: data.outputTokens ?? 0,
        costUsd: data.costUSD ?? 0,
      };
    }
  }
  return { tokens, costUsd, modelUsage };
}
