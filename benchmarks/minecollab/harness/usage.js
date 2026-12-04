// LLM usage totals from the JSONL log written by the patched mindcraft gpt.js (and the steveX arm).
const fs = require('node:fs')

/** Totals from the patched gpt.js usage log: calls, failures, tokens, OpenCode list cost. */
function summarizeUsage(file) {
  const sum = { chatCalls: 0, chatFailed: 0, embedCalls: 0, embedFailed: 0, rateLimited: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, listCost: 0 }
  let lines = []
  try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) } catch { return sum }
  for (const line of lines) {
    const r = JSON.parse(line)
    const kind = r.kind === 'embed' ? 'embed' : 'chat'
    sum[`${kind}Calls`]++
    if (!r.ok) { sum[`${kind}Failed`]++; if (r.status === 429) sum.rateLimited++; continue }
    const u = r.usage || {}
    if (kind === 'chat') {
      sum.promptTokens += u.prompt_tokens || 0
      sum.completionTokens += u.completion_tokens || 0
      sum.cachedTokens += u.prompt_tokens_details?.cached_tokens || 0
    }
    sum.listCost += u.opencode?.list_cost || 0
  }
  return sum
}

module.exports = { summarizeUsage }
