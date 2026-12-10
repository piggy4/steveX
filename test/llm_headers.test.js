const test = require('node:test')
const assert = require('node:assert/strict')
const { DeepSeekClient, clientOptionsFromEnv } = require('../src/llm/deepseek_client')

function captureFetch(t) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) })
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'pos', reasoning_content: 'not a command' } }] }) }
  })
  return calls
}

test('default client sends only auth and content type', async t => {
  const calls = captureFetch(t)
  await new DeepSeekClient({ apiKey: 'test-only' }).chat([], { sessionId: 'task-1' })
  assert.deepEqual(Object.keys(calls[0].headers).sort(), ['Authorization', 'Content-Type'])
  assert.deepEqual(Object.keys(calls[0].body).sort(), ['messages', 'model'])
})

test('Qwen options preserve image messages and return only final content', async t => {
  const calls = captureFetch(t)
  const baseUrl = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'
  const client = new DeepSeekClient({ apiKey: 'test-only', baseUrl, model: 'qwen4-35b-a3b', enableThinking: true, reasoningEffort: 'low' })
  const messages = [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }] }]
  const reasoning = []
  assert.equal(await client.chat(messages, { onReasoning: value => reasoning.push(value) }), 'pos')
  assert.deepEqual(reasoning, ['not a command'])
  assert.deepEqual(calls[0].body, { model: 'qwen4-35b-a3b', messages, enable_thinking: true, reasoning_effort: 'low' })
  assert.equal(calls[0].url, baseUrl)
  await new DeepSeekClient({ apiKey: 'test-only', enableThinking: false }).chat([])
  assert.equal(calls[1].body.enable_thinking, false)
  assert.equal('reasoning_effort' in calls[1].body, false)
})

test('configured headers and session header reach the provider', async t => {
  const calls = captureFetch(t)
  const client = new DeepSeekClient({ apiKey: 'test-only', headers: { 'User-Agent': 'stevex/0.1' }, sessionHeader: 'x-opencode-session' })
  await client.chat([], { sessionId: 'task-1' })
  await client.chat([])
  assert.equal(calls[0].headers['User-Agent'], 'stevex/0.1')
  assert.equal(calls[0].headers['x-opencode-session'], 'task-1')
  assert.equal(calls[0].headers.Authorization, 'Bearer test-only')
  assert.equal('x-opencode-session' in calls[1].headers, false)
})

test('config cannot override auth or send non-string headers', () => {
  assert.throws(() => new DeepSeekClient({ headers: { authorization: 'x' } }), /may not set/)
  assert.throws(() => new DeepSeekClient({ headers: { 'User-Agent': 1 } }), /must be a string/)
  assert.throws(() => new DeepSeekClient({ headers: ['User-Agent'] }), /must be an object/)
})

test('acceptance scripts read provider extras from the environment', () => {
  const options = clientOptionsFromEnv({ DEEPSEEK_API_KEY: 'k', DEEPSEEK_SESSION_HEADER: 'x-opencode-session', DEEPSEEK_USER_AGENT: 'stevex/0.1' })
  assert.equal(options.sessionHeader, 'x-opencode-session')
  assert.deepEqual(options.headers, { 'User-Agent': 'stevex/0.1' })
  assert.equal(clientOptionsFromEnv({}).headers, undefined)
})
