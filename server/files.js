// Browsing and transferring files on the phone.
import path from 'node:path'
import { HttpError, adbSpawn, need, needPath, needSerial, q, run, runAdb, shell, failure } from './adb.js'
import { saveBody, sendDownload, withTempDir } from './http.js'

const ENTRY = /^([-dlcbps])([rwxsStT-]{9})\S?\s+\d+\s+(\S+)\s+(\S+)\s+(\d+(?:,\s*\d+)?)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) (.+)$/
const TYPES = { d: 'dir', l: 'link', '-': 'file' }
const TRANSFER = { timeout: 30 * 60 * 1000 }

// Folders that must never be deleted or moved as a whole.
const PROTECTED = new Set(['/', '/sdcard', '/storage', '/storage/emulated', '/storage/emulated/0', '/storage/self', '/storage/self/primary', '/data', '/data/local', '/data/local/tmp', '/system', '/vendor'])
const normalize = (p) => path.posix.normalize(needPath(p)).replace(/(.)\/+$/, '$1')
const needMovable = (p) => {
  const clean = normalize(p)
  return need(!PROTECTED.has(clean), clean, `${clean} is a system folder and is protected.`)
}
const needName = (n) => need(typeof n === 'string' && n !== '.' && n !== '..' && /^[^/\0\r\n]+$/.test(n), n, 'Invalid file name.')

async function list({ query }) {
  const dir = normalize(query.path)
  const r = await shell(needSerial(query.serial), `ls -lA ${q(dir === '/' ? '/' : `${dir}/`)}`, { timeout: 30000 })
  const entries = []
  const errors = []
  for (const line of r.out.split(/\r?\n/)) {
    const match = line.match(ENTRY)
    if (!match) {
      if (line.startsWith('ls:') || line.startsWith('adb:') || line.startsWith('error:')) errors.push(line)
      continue
    }
    const [, type, mode, owner, group, size, modified, rest] = match
    const [name, target] = type === 'l' ? rest.split(' -> ') : [rest]
    entries.push({ name, target, type: TYPES[type] || 'other', permissions: type + mode, owner, group, size: Number(size) || 0, modified })
  }
  if (!entries.length && (errors.length || !r.ok)) throw failure({ out: errors[0] || r.out }, query.serial)
  entries.sort((a, b) => Number(b.type !== 'file') - Number(a.type !== 'file') || a.name.localeCompare(b.name))
  return { ok: true, path: dir, entries, warnings: errors.slice(0, 3) }
}

async function mkdir({ body }) {
  await run(needSerial(body.serial), `mkdir ${q(normalize(body.path))}`)
  return { ok: true }
}

async function remove({ body }) {
  await run(needSerial(body.serial), `rm ${body.directory ? '-rf' : '-f'} ${q(needMovable(body.path))}`, { timeout: 120000 })
  return { ok: true }
}

async function transfer(body, command, from) {
  const to = normalize(body.to)
  const out = await run(needSerial(body.serial), `if [ -e ${q(to)} ]; then echo __exists__; else ${command} ${q(from)} ${q(to)}; fi`, TRANSFER)
  if (out.includes('__exists__')) throw new HttpError(409, `${to} already exists.`)
  return { ok: true }
}

async function du({ query }) {
  const r = await shell(needSerial(query.serial), `du -sh ${q(normalize(query.path))} 2>/dev/null`, { timeout: 120000 })
  const size = r.out.split(/\s+/)[0]
  if (!size) throw failure(r)
  return { ok: true, size }
}

async function download({ query, res }) {
  const serial = needSerial(query.serial)
  const remote = normalize(query.path)
  await withTempDir(async (dir) => {
    const file = path.join(dir, 'download')
    await runAdb(serial, ['pull', remote, file], TRANSFER)
    await sendDownload(res, file, path.posix.basename(remote))
  })
}

async function upload({ req, query }) {
  const serial = needSerial(query.serial)
  const remote = path.posix.join(normalize(query.dir), needName(query.name))
  await withTempDir(async (dir) => {
    const file = path.join(dir, 'upload')
    await saveBody(req, file)
    await runAdb(serial, ['push', file, remote], TRANSFER)
  })
  return { ok: true }
}

// Types the page may show. Anything that could run script (HTML, SVG) is sent as plain text.
const PREVIEW = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac',
  pdf: 'application/pdf',
}
const TEXT = /^(txt|log|md|json|xml|csv|yml|yaml|ini|conf|cfg|prop|properties|js|ts|html|htm|css|java|kt|py|sh|gradle|svg|srt|vtt)$/

// Streams a file from the phone for viewing. Nothing is written to this computer's disk.
async function preview({ query, req, res }) {
  const serial = needSerial(query.serial)
  const remote = normalize(query.path)
  const extension = path.posix.extname(remote).slice(1).toLowerCase()
  const type = Object.hasOwn(PREVIEW, extension) ? PREVIEW[extension] : TEXT.test(extension) ? 'text/plain; charset=utf-8' : null
  if (!type) throw new HttpError(415, 'This type of file cannot be previewed.')

  const stat = await shell(serial, `stat -L -c %s ${q(remote)}`)
  if (!/^\d+$/.test(stat.out)) throw failure(stat, serial)
  const size = Number(stat.out)

  // Video and audio players ask for byte ranges so they can seek.
  let [start, end] = [0, size - 1]
  const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
  const partial = Boolean(range && (range[1] || range[2]))
  if (partial) {
    if (range[1]) {
      start = Number(range[1])
      if (range[2]) end = Math.min(Number(range[2]), size - 1)
    } else start = Math.max(0, size - Number(range[2]))
    if (start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` })
      return res.end()
    }
  }
  res.writeHead(partial ? 206 : 200, {
    'Content-Type': type,
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
    ...(partial && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
    'Content-Disposition': 'inline',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    // Opened on its own, a file gets no scripts. (The built-in PDF viewer cannot run sandboxed.)
    ...(type !== 'application/pdf' && { 'Content-Security-Policy': 'sandbox' }),
  })
  if (!size) return res.end()

  const whole = start === 0 && end === size - 1
  const command = whole ? `cat ${q(remote)}` : `tail -c +${start + 1} ${q(remote)} | head -c ${end - start + 1}`
  const child = adbSpawn(['-s', serial, 'exec-out', command])
  child.on('error', () => res.destroy())
  child.stdout.pipe(res)
  res.on('close', () => child.kill())
}

export const routes = {
  'GET /api/files': list,
  'GET /api/files/preview': preview,
  'GET /api/files/size': du,
  'GET /api/files/download': download,
  'POST /api/files/upload': upload,
  'POST /api/files/mkdir': mkdir,
  'POST /api/files/delete': remove,
  'POST /api/files/move': ({ body }) => transfer(body, 'mv', needMovable(body.from)),
  'POST /api/files/copy': ({ body }) => transfer(body, 'cp -r', normalize(body.from)),
}
