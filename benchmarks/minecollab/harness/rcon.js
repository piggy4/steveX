// Minimal Source-RCON client for the benchmark referee (Minecraft Java server).
// One TCP connection, requests serialized; responses matched by request id.
const net = require('node:net')

const TYPE_AUTH = 3, TYPE_COMMAND = 2

function packet(id, type, body) {
  const payload = Buffer.from(body, 'utf8')
  const buf = Buffer.alloc(14 + payload.length)
  buf.writeInt32LE(10 + payload.length, 0)
  buf.writeInt32LE(id, 4)
  buf.writeInt32LE(type, 8)
  payload.copy(buf, 12)
  return buf
}

class Rcon {
  constructor({ host = '127.0.0.1', port, password, timeoutMs = 10000 }) {
    Object.assign(this, { host, port, password, timeoutMs })
    this.socket = null
    this.nextId = 1
    this.pending = new Map()
    this.buffer = Buffer.alloc(0)
    this.chain = Promise.resolve()
  }

  async connect() {
    this.socket = await new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port }, () => resolve(socket))
      socket.once('error', reject)
    })
    this.socket.on('data', chunk => this.onData(chunk))
    this.socket.on('error', error => this.failAll(error))
    this.socket.on('close', () => this.failAll(new Error('RCON connection closed')))
    const id = this.nextId++
    const reply = this.await(id)
    this.socket.write(packet(id, TYPE_AUTH, this.password))
    const { id: replyId } = await reply
    if (replyId === -1) throw new Error('RCON authentication failed')
    return this
  }

  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (this.buffer.length >= 4) {
      const size = this.buffer.readInt32LE(0)
      if (this.buffer.length < size + 4) return
      const id = this.buffer.readInt32LE(4)
      const body = this.buffer.toString('utf8', 12, size + 2)
      this.buffer = this.buffer.subarray(size + 4)
      // Auth failure replies with id -1; route it to the single outstanding auth request.
      const key = id === -1 ? [...this.pending.keys()][0] : id
      const waiter = this.pending.get(key)
      if (waiter) { this.pending.delete(key); clearTimeout(waiter.timer); waiter.resolve({ id, body }) }
    }
  }

  await(id) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('RCON request timed out')) }, this.timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
    })
  }

  failAll(error) {
    for (const [id, waiter] of this.pending) { clearTimeout(waiter.timer); waiter.reject(error); this.pending.delete(id) }
  }

  /** Run one server command (no leading slash needed) and return its text output. */
  command(text) {
    const run = async () => {
      if (!this.socket) throw new Error('RCON not connected')
      const id = this.nextId++
      const reply = this.await(id)
      this.socket.write(packet(id, TYPE_COMMAND, text.replace(/^\//, '')))
      return (await reply).body
    }
    const result = this.chain.then(run, run)
    this.chain = result.catch(() => {})
    return result
  }

  close() { this.socket?.end(); this.socket = null }
}

async function connectRcon(options) { return new Rcon(options).connect() }

module.exports = { Rcon, connectRcon }
