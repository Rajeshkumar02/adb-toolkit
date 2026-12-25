import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { HttpError } from './adb.js'

export const sendJson = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

export async function readJson(req) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 1024 * 1024) throw new HttpError(413, 'Request is too large.')
  }
  try {
    return JSON.parse(body || '{}')
  } catch {
    throw new HttpError(400, 'Invalid request.')
  }
}

// Runs fn with a private temporary folder and always removes it afterwards.
export async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'adbqr-'))
  try {
    return await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

export const saveBody = (req, file) => pipeline(req, createWriteStream(file))

export async function sendDownload(res, file, name, type = 'application/octet-stream') {
  const { size } = await stat(file)
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': size,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
  })
  await pipeline(createReadStream(file), res)
}
