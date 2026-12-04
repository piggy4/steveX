// OpenAI tripwire (docs §2.1-8): during a match, OPENAI_BASE_URL / OPENAI_API_BASE / DEEPSEEK_API_BASE point here.
// Every model the experiment uses goes to OpenCode through an explicit base URL, so any request arriving here is a
// hidden dependency (Voyager's embeddings, curriculum or skill agents, a default gpt-* model). Requests are recorded
// (method, path, model, time; never headers, which carry keys) and refused with 403, so nothing silently succeeds.
const http = require('node:http')
const fs = require('node:fs')

function startTripwire(port) {
  let file = null
  let hits = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', chunk => { if (body.length < 20000) body += chunk })
    req.on('end', () => {
      let model = null
      try { model = JSON.parse(body).model ?? null } catch {}
      const hit = { at: new Date().toISOString(), method: req.method, path: req.url, model }
      hits.push(hit)
      if (file) { try { fs.appendFileSync(file, JSON.stringify(hit) + '\n') } catch {} }
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'Blocked by the PillagerBench tripwire: only the experiment model may be called.', type: 'tripwire' } }))
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${port}/v1`,
      /** Start recording into a match directory; returns the hits of the previous match. */
      arm(nextFile) { const previous = hits; hits = []; file = nextFile; return previous },
      hits: () => [...hits],
      close: () => new Promise(r => { server.close(() => r()); server.closeAllConnections() }),
    }))
  })
}

module.exports = { startTripwire }
