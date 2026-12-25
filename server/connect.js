// Getting a phone connected: QR pairing, pairing code, manual connect, port finder, USB -> Wi-Fi.
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import QRCode from 'qrcode'
import { adb, needSerial } from './adb.js'

const SAVED = path.join(import.meta.dirname, '..', 'saved-devices.json')

const readSaved = () => { try { return JSON.parse(readFileSync(SAVED, 'utf8')) } catch { return [] } }
const saveHost = (host) => {
  const list = readSaved().filter((d) => d.host !== host)
  list.unshift({ host, at: Date.now() })
  writeFileSync(SAVED, JSON.stringify(list.slice(0, 8), null, 1))
}

// ---------- activity log ----------
let logs = []
const log = (msg) => { logs.push(`${new Date().toLocaleTimeString()}  ${msg}`); logs = logs.slice(-60) }

// ---------- port scan ----------
function probe(host, port, ms = 500) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port })
    const done = (ok) => { sock.destroy(); resolve(ok) }
    sock.setTimeout(ms, () => done(false))
    sock.once('connect', () => done(true))
    sock.once('error', () => done(false))
  })
}

async function scanRange(host, from, to, skip = []) {
  const open = []
  let i = from
  await Promise.all(Array.from({ length: 500 }, async () => {
    while (i <= to) { const p = i++; if (!skip.includes(p) && (await probe(host, p))) open.push(p) }
  }))
  return open
}

async function findAndConnect(host, skip = []) {
  log(`Scanning ${host} for the debugging port...`)
  let open = await scanRange(host, 30000, 50000, skip)
  if (!open.length) {
    log('Not in the usual range. Scanning all ports...')
    open = [...await scanRange(host, 1024, 29999, skip), ...await scanRange(host, 50001, 65535, skip)]
  }
  if (!open.length) {
    log('No open port found. Open the Wireless debugging screen on the phone, or enter its port manually.')
    return false
  }
  for (const p of open) {
    const res = await adb(['connect', `${host}:${p}`])
    log(res.out)
    if (/connected to/i.test(res.out)) { saveHost(host); return true }
  }
  return false
}

// ---------- QR pairing session ----------
function parseServices(text) {
  return text.split(/\r?\n/)
    .map((l) => l.trim().split(/\s+/))
    .filter((p) => p.length >= 3 && p[1]?.startsWith('_adb'))
    .map(([name, type, addr]) => ({ name, type, addr }))
}

let qr = null

async function ensureServer() {
  const check = await adb(['mdns', 'check'])
  if (/unavailable|error/i.test(check.out)) {
    await adb(['kill-server'])
    await adb(['start-server'], { timeout: 30000 })
  }
}

async function qrTick() {
  const s = qr
  if (!s || s.busy || ['done', 'failed', 'manual'].includes(s.state)) return
  s.busy = true
  try {
    if (Date.now() - s.started > 120000 && s.state === 'waiting') {
      s.state = 'failed'
      log('QR code expired. Create a new one.')
      return
    }
    const { out } = await adb(['mdns', 'services'])
    const services = parseServices(out)
    if (s.state === 'waiting') {
      const svc = services.find((x) => x.type.includes('pairing') && x.name === s.name)
      if (svc) {
        s.state = 'pairing'
        s.host = svc.addr.split(':')[0]
        s.pairPort = Number(svc.addr.split(':')[1])
        log(`Phone found at ${svc.addr}. Pairing...`)
        const res = await adb(['pair', svc.addr, s.password])
        log(res.out || '(no output)')
        if (/successfully paired/i.test(res.out)) {
          s.state = 'paired'
          s.waited = 0
          log('Paired. Looking for the connect port...')
        } else {
          s.state = 'failed'
          log('Pairing failed. Create a new QR code.')
        }
      }
    } else if (s.state === 'paired') {
      const svc = services.find((x) => x.type.includes('connect') && x.addr.startsWith(`${s.host}:`))
      let ok = false
      if (svc) {
        const r = await adb(['connect', svc.addr])
        log(r.out)
        ok = /connected to/i.test(r.out)
        if (ok) saveHost(s.host)
      } else if ((s.waited = (s.waited || 0) + 1) > 3) {
        ok = await findAndConnect(s.host, [s.pairPort])
        if (!ok) {
          s.state = 'manual'
          log('Enter the port shown on the phone\'s Wireless debugging screen (IP address & Port) and press Connect.')
        }
      }
      if (ok) { s.state = 'done'; log('Connected. The device is ready to use.') }
    }
  } finally {
    s.busy = false
  }
}

async function startQr() {
  if (qr?.timer) clearInterval(qr.timer)
  await ensureServer()
  const name = `studio-${randomBytes(4).toString('hex')}`
  const password = randomBytes(6).toString('hex')
  const svg = await QRCode.toString(`WIFI:T:ADB;S:${name};P:${password};;`, { type: 'svg', margin: 1, width: 260 })
  qr = { name, password, state: 'waiting', busy: false, svg, started: Date.now() }
  log('Waiting for the phone to scan the QR code...')
  qr.timer = setInterval(qrTick, 1500)
  return qr
}

// ---------- devices ----------
const infoCache = new Map()

async function deviceInfo(serial) {
  const hit = infoCache.get(serial)
  if (hit && Date.now() - hit.at < 20000) return hit.data
  const r = await adb(['-s', serial, 'shell', 'getprop ro.product.model; getprop ro.build.version.release; getprop ro.product.manufacturer; getprop ro.serialno; dumpsys battery | grep level'], { timeout: 6000 })
  if (!r.ok) return {}
  const lines = r.out.split(/\r?\n/).map((l) => l.trim())
  const level = lines.find((l) => l.startsWith('level'))?.split(':')[1]?.trim()
  const data = { model: lines[0] || '', android: lines[1] || '', brand: lines[2] || '', hardware: lines[3] || '', battery: level ? Number(level) : null }
  infoCache.set(serial, { at: Date.now(), data })
  return data
}

// Wireless serials can contain spaces, so split on the state word rather than on whitespace.
const DEVICE_LINE = /^(.+?)\s+(device|offline|unauthorized|authorizing|connecting|recovery|sideload|rescue|bootloader|host|no permissions)\b/

async function listDevices() {
  const r = await adb(['devices', '-l'])
  const rows = r.out.split(/\r?\n/).map((l) => l.trim().match(DEVICE_LINE)).filter(Boolean).map(([, serial, state]) => ({
    serial,
    state,
    wifi: serial.includes(':') || serial.includes('._adb-tls'),
  }))
  const devices = await Promise.all(rows.map(async (d) => (d.state === 'device' ? { ...d, ...(await deviceInfo(d.serial)) } : d)))
  return mergeWireless(devices)
}

// adb lists a phone twice when it is connected by IP and also auto-connected through mDNS.
function mergeWireless(devices) {
  const byName = (d) => Number(d.serial.includes('._adb-tls'))
  const seen = new Map()
  const merged = []
  for (const d of [...devices].sort((a, b) => byName(a) - byName(b))) {
    const first = d.wifi && d.hardware ? seen.get(d.hardware) : undefined
    if (first) first.aliases.push(d.serial)
    else {
      const entry = { ...d, aliases: [] }
      if (d.wifi && d.hardware) seen.set(d.hardware, entry)
      merged.push(entry)
    }
  }
  return merged
}

const validAddr = (a) => /^(?!-)[\w.\-]+:\d{2,5}$/.test(a || '')
const connected = () => { if (qr?.state === 'manual') qr.state = 'done' }

export const routes = {
  'GET /api/status': async () => {
    const mdns = await adb(['mdns', 'check'])
    return {
      adb: !mdns.missing,
      mdns: /version/i.test(mdns.out),
      qr: qr?.state ?? 'idle',
      log: logs,
      devices: await listDevices(),
      saved: readSaved(),
    }
  },
  'POST /api/qr/start': async () => ({ svg: (await startQr()).svg }),
  'GET /api/qr': async () => ({ svg: qr && qr.state !== 'failed' && qr.state !== 'done' ? qr.svg : null }),
  'POST /api/pair': async ({ body }) => {
    if (!validAddr(body.addr) || !/^\d{6}$/.test(body.code || '')) return { ok: false, error: 'Enter IP:port and the 6-digit code.' }
    const r = await adb(['pair', body.addr, body.code])
    log(r.out)
    return /successfully paired/i.test(r.out) ? { ok: true } : { ok: false, error: 'Pairing failed. Check the address and code.' }
  },
  'POST /api/connect': async ({ body }) => {
    if (!validAddr(body.addr)) return { ok: false, error: 'Enter IP:port.' }
    const r = await adb(['connect', body.addr])
    log(r.out)
    if (!/connected to/i.test(r.out)) return { ok: false, error: r.out || 'Could not connect.' }
    saveHost(body.addr.split(':')[0])
    connected()
    return { ok: true }
  },
  'POST /api/find': async ({ body }) => {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(body.host || '')) return { ok: false, error: 'Enter the phone IP address.' }
    if (!(await findAndConnect(body.host))) return { ok: false, error: 'No debugging port found. See the activity log.' }
    connected()
    return { ok: true }
  },
  'POST /api/disconnect': async ({ body }) => {
    const r = await adb(body.serial ? ['disconnect', needSerial(body.serial)] : ['disconnect'])
    log(r.out || 'Disconnected.')
    return { ok: true }
  },
  'POST /api/tcpip': async ({ body }) => {
    const serial = needSerial(body.serial)
    const route = await adb(['-s', serial, 'shell', 'ip route'], { timeout: 6000 })
    const lines = route.out.split(/\r?\n/)
    const line = lines.find((l) => l.includes('wlan') && l.includes(' src ')) || lines.find((l) => l.includes(' src '))
    const ip = line?.match(/src (\d+\.\d+\.\d+\.\d+)/)?.[1]
    if (!ip) return { ok: false, error: 'Could not read the phone IP. Is it on Wi-Fi?' }
    log((await adb(['-s', serial, 'tcpip', '5555'])).out)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const r = await adb(['connect', `${ip}:5555`])
    log(r.out)
    if (!/connected to/i.test(r.out)) return { ok: false, error: r.out || 'Could not connect.' }
    saveHost(ip)
    return { ok: true }
  },
  'POST /api/restart': async () => {
    await adb(['kill-server'])
    await adb(['start-server'], { timeout: 30000 })
    log('adb restarted.')
    return { ok: true }
  },
}
