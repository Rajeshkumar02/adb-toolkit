// Live log streaming (server-sent events), clearing and exporting.
import { adb, adbSpawn, needPackage, needSerial, q, run, shell, failure } from './adb.js'

const bufferArgs = (buffer) => (buffer === 'crash' ? ['-b', 'crash'] : [])
const BATCH_LIMIT = 2000

async function stream({ query, req, res }) {
  const serial = needSerial(query.serial)
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)

  let pid
  if (query.pkg) {
    pid = (await shell(serial, `pidof -s ${q(needPackage(query.pkg))}`)).out.match(/^\d+$/)?.[0]
    if (!pid) {
      send('stopped', `${query.pkg} is not running. Launch it, then start the log again.`)
      return res.end()
    }
  }

  const child = adbSpawn(['-s', serial, 'logcat', '-v', 'threadtime', '-T', '500', ...bufferArgs(query.buffer), ...(pid ? [`--pid=${pid}`] : [])])
  let pending = []
  let rest = ''
  let errors = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    const lines = (rest + chunk).split(/\r?\n/)
    rest = lines.pop()
    pending = pending.concat(lines).slice(-BATCH_LIMIT)
  })
  child.stderr.on('data', (d) => (errors = `${errors}${d}`.slice(-500)))

  // Batching keeps a chatty phone from flooding the browser.
  const flush = () => {
    if (!pending.length) return
    send('lines', pending)
    pending = []
  }
  const timer = setInterval(flush, 250)
  const finish = (message) => {
    clearInterval(timer)
    if (res.writableEnded) return
    flush()
    send('stopped', message)
    res.end()
  }
  child.on('error', () => finish('adb was not found.'))
  child.on('close', () => finish(errors.trim() || 'The log stream ended.'))
  // `req` is already consumed, so the response is what reports a closed tab.
  res.on('close', () => { clearInterval(timer); child.kill() })
}

async function clear({ body }) {
  await run(needSerial(body.serial), 'logcat -b all -c')
  return { ok: true }
}

async function dump({ query, res }) {
  const r = await adb(['-s', needSerial(query.serial), 'logcat', '-d', '-v', 'threadtime', ...bufferArgs(query.buffer)], { timeout: 60000 })
  if (!r.ok) throw failure(r)
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="logcat-${Date.now()}.txt"` })
  res.end(r.out)
}

export const routes = {
  'GET /api/logcat/stream': stream,
  'GET /api/logcat/dump': dump,
  'POST /api/logcat/clear': clear,
}
