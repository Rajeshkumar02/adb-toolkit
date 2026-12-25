// Live screen and sound, using the server component of scrcpy (Apache-2.0).
// https://github.com/Genymobile/scrcpy
import { createHash, randomInt } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import { HttpError, adb, adbSpawn, needSerial, runAdb, shell } from './adb.js'

// The protocol changes between releases, so the version and checksum are pinned together.
const VERSION = '5.2'
const SHA256 = '24c077cb675b72adfa759e9d46a561585201a999fba172e196de85c71aae7e56'
const SOURCE = `https://github.com/Genymobile/scrcpy/releases/download/v${VERSION}/scrcpy-server-v${VERSION}`
const JAR = process.env.SCRCPY_SERVER || path.join(import.meta.dirname, '..', 'vendor', `scrcpy-server-v${VERSION}`)
const REMOTE = '/data/local/tmp/adb-toolkit-scrcpy.jar'

const QUALITY = {
  low: { max_size: 960, video_bit_rate: 2_000_000 },
  medium: { max_size: 1280, video_bit_rate: 6_000_000 },
  high: { max_size: 1920, video_bit_rate: 16_000_000 },
}

// Message types sent to the page: [type u8][flags u8][length u32][payload]
const SESSION = 1
const VIDEO_CONFIG = 2
const VIDEO = 3
const AUDIO_CONFIG = 4
const AUDIO = 5
const NOTICE = 6

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function setup() {
  const res = await fetch(SOURCE).catch(() => null)
  if (!res?.ok) throw new HttpError(502, 'Could not download the component from GitHub. Check your internet connection.')
  const data = Buffer.from(await res.arrayBuffer())
  if (createHash('sha256').update(data).digest('hex') !== SHA256) throw new HttpError(502, 'The download did not match the expected checksum, so it was discarded.')
  await mkdir(path.dirname(JAR), { recursive: true })
  await writeFile(JAR, data)
  return { ok: true }
}

// Reads exact byte counts from a socket. Resolves to null once it closes.
function reader(socket) {
  const chunks = socket[Symbol.asyncIterator]()
  let buffer = Buffer.alloc(0)
  return async (length) => {
    while (buffer.length < length) {
      const next = await chunks.next().catch(() => ({ done: true }))
      if (next.done) return null
      buffer = buffer.length ? Buffer.concat([buffer, next.value]) : next.value
    }
    const out = buffer.subarray(0, length)
    buffer = buffer.subarray(length)
    return out
  }
}

function open(port) {
  const socket = net.connect(port, '127.0.0.1')
  socket.on('error', () => {})
  return { socket, read: reader(socket) }
}

// adb accepts the connection before the phone is listening, so wait for the hello byte.
async function openFirst(port, child) {
  for (let attempt = 0; attempt < 60 && child.exitCode === null; attempt++) {
    const link = open(port)
    if (await link.read(1)) return link
    link.socket.destroy()
    await sleep(100)
  }
  return null
}

async function stream({ query, res }) {
  const serial = needSerial(query.serial)
  if (!existsSync(JAR)) throw new HttpError(409, 'Download the live view component first.')
  const quality = Object.hasOwn(QUALITY, query.quality) ? QUALITY[query.quality] : QUALITY.medium
  const audio = Boolean(query.audio)

  const [display] = await Promise.all([
    shell(serial, "dumpsys window displays | grep -m 1 ' cur='"),
    runAdb(serial, ['push', JAR, REMOTE], { timeout: 60000 }),
  ])
  const size = display.out.match(/ cur=(\d+x\d+)/)?.[1] || ''

  const scid = randomInt(1, 0x7fffffff).toString(16).padStart(8, '0')
  const port = Number((await runAdb(serial, ['forward', 'tcp:0', `localabstract:scrcpy_${scid}`])).split(/\s+/).pop())
  if (!port) throw new HttpError(502, 'adb could not open a port for the video.')

  const options = { scid, tunnel_forward: true, control: false, send_device_meta: false, cleanup: true, audio, max_fps: 60, ...quality }
  const args = Object.entries(options).map(([key, value]) => `${key}=${value}`).join(' ')
  const child = adbSpawn(['-s', serial, 'shell', `CLASSPATH=${REMOTE} app_process / com.genymobile.scrcpy.Server ${VERSION} ${args}`])
  let output = ''
  const collect = (data) => (output = `${output}${data}`.slice(-2000))
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
  child.on('error', () => {})

  const links = []
  const stop = () => {
    for (const { socket } of links) socket.destroy()
    child.kill()
    adb(['-s', serial, 'forward', '--remove', `tcp:${port}`])
  }
  res.on('close', stop)

  const video = await openFirst(port, child)
  if (!video) {
    stop()
    const reason = output.split(/\r?\n/).filter((l) => /ERROR|Exception/.test(l)).slice(0, 3).join('\n')
    throw new HttpError(502, reason || 'The phone did not start the live view.')
  }
  links.push(video)
  const sound = audio ? open(port) : null
  if (sound) links.push(sound)

  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Display-Size': size })

  const send = async (type, payload, flags = 0) => {
    if (res.destroyed || res.writableEnded) return
    const head = Buffer.alloc(6)
    head[0] = type
    head[1] = flags
    head.writeUInt32BE(payload.length, 2)
    res.write(head)
    if (res.write(payload)) return
    // Wait for a slow page instead of buffering without limit.
    await new Promise((resolve) => {
      const done = () => { res.off('drain', done); res.off('close', done); resolve() }
      res.on('drain', done)
      res.on('close', done)
    })
  }

  // Both streams share the framing: a 4-byte codec id, then 12-byte headers with payloads.
  const forward = async ({ read }, configType, mediaType) => {
    const codec = await read(4)
    if (!codec) return
    // Codec id 0 or 1 means the phone could not capture this stream.
    if (codec.readUInt32BE(0) <= 1) {
      if (mediaType === AUDIO) await send(NOTICE, Buffer.from('No sound: this needs Android 11 or newer, and on Android 11 the phone must be unlocked when you press Start.'))
      return
    }
    for (;;) {
      const header = await read(12)
      if (!header) return
      if (header[0] & 0x80) {
        await send(SESSION, header.subarray(4)) // new size, for example after rotating
        continue
      }
      const payload = await read(header.readUInt32BE(8))
      if (!payload) return
      await send(header[0] & 0x40 ? configType : mediaType, payload, header[0] & 0x20 ? 1 : 0)
    }
  }

  if (sound) forward(sound, AUDIO_CONFIG, AUDIO).catch(() => {})
  await forward(video, VIDEO_CONFIG, VIDEO)
  stop()
  res.end()
}

export const routes = {
  'GET /api/live': () => ({ ok: true, ready: existsSync(JAR), version: VERSION }),
  'POST /api/live/setup': setup,
  'GET /api/live/stream': stream,
}
