const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1/chat/completions'

// Headers the client always owns; config may not override them.
const RESERVED_HEADERS = new Set(['authorization', 'content-type'])

function extraHeaders(headers) {
  if (headers === undefined || headers === null) return {}
  if (typeof headers !== 'object' || Array.isArray(headers)) throw new Error('llm.headers must be an object of string values')
  const result = {}
  for (const [name, value] of Object.entries(headers)) {
    if (typeof value !== 'string') throw new Error(`llm.headers.${name} must be a string`)
    if (RESERVED_HEADERS.has(name.toLowerCase())) throw new Error(`llm.headers may not set ${name}`)
    result[name] = value
  }
  return result
}

/**
 * OpenAI-compatible chat-completions client (DeepSeek by default).
 *
 * Optional provider extras, all off unless configured:
 * - headers: fixed extra request headers, e.g. { "User-Agent": "stevex/0.1" }
 * - sessionHeader: header name that carries a per-conversation id, e.g. "x-opencode-session".
 *   The id comes from chat(..., { sessionId }); nothing is sent when either side is missing.
 */
class DeepSeekClient {
  constructor(options) {
    this.apiKey = options.apiKey || ''
    this.model = options.model || 'deepseek-v4-flash'
    this.baseUrl = options.baseUrl || DEFAULT_BASE_URL
    this.timeoutMs = options.timeoutMs || 20000
    this.headers = extraHeaders(options.headers)
    this.thinkingOptions = {}
    if (options.enableThinking !== undefined) {
      if (typeof options.enableThinking !== 'boolean') throw new Error('llm.enableThinking must be a boolean')
      this.thinkingOptions.enable_thinking = options.enableThinking
    }
    if (options.reasoningEffort !== undefined) {
      if (!['low', 'high', 'max'].includes(options.reasoningEffort)) throw new Error('llm.reasoningEffort must be low, high, or max')
      this.thinkingOptions.reasoning_effort = options.reasoningEffort
    }
    this.sessionHeader = options.sessionHeader || ''
    if (typeof this.sessionHeader !== 'string') throw new Error('llm.sessionHeader must be a header name')
  }

  async chat(messages, { signal, onUsage, onReasoning, sessionId } = {}) {
    signal?.throwIfAborted()
    if (!this.apiKey) {
      return 'LLM disabled: missing DEEPSEEK_API_KEY'
    }

    const controller = new AbortController()
    const abort = () => controller.abort(signal.reason)
    signal?.addEventListener('abort', abort, { once: true })
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs)

    try {
      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          ...this.headers,
          ...(this.sessionHeader && sessionId ? { [this.sessionHeader]: String(sessionId) } : {}),
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          ...this.thinkingOptions
        }),
        signal: controller.signal
      })

      if (!response.ok) {
        const errorText = await response.text()
        throw new Error(`LLM error ${response.status}: ${errorText}`)
      }

      const data = await response.json()
      onUsage?.(require('./usage').modelUsage(data.usage))
      const choice = data.choices && data.choices[0]
      const reasoning = choice?.message?.reasoning_content
      if (typeof reasoning === 'string' && reasoning.length) onReasoning?.(reasoning)
      const content = choice && choice.message && choice.message.content
      return content || ''
    } finally {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
    }
  }
}

/** Client options for acceptance scripts, read from DEEPSEEK_* environment variables. */
function clientOptionsFromEnv(env = process.env) {
  return {
    apiKey: env.DEEPSEEK_API_KEY,
    model: env.DEEPSEEK_MODEL,
    baseUrl: env.DEEPSEEK_BASE_URL,
    sessionHeader: env.DEEPSEEK_SESSION_HEADER,
    headers: env.DEEPSEEK_USER_AGENT ? { 'User-Agent': env.DEEPSEEK_USER_AGENT } : undefined
  }
}

module.exports = {
  DeepSeekClient,
  clientOptionsFromEnv
}
