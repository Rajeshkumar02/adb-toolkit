// ADB Toolkit: a local web app for managing Android phones. Runs on http://127.0.0.1:5177
import { exec } from 'node:child_process'
import { createReadStream, existsSync, statSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { HttpError } from './server/adb.js'
import { routes as apps } from './server/apps.js'
import { routes as connect } from './server/connect.js'
import { routes as developer } from './server/developer.js'
import { routes as device } from './server/device.js'
import { routes as files } from './server/files.js'
import { routes as live } from './server/live.js'
import { readJson, sendJson } from './server/http.js'
import { routes as logcat } from './server/logcat.js'
import { routes as screen } from './server/screen.js'

const PORT = Number(process.env.PORT) || 5177
const DIST = path.join(import.meta.dirname, 'dist')
const routes = { ...connect, ...device, ...apps, ...files, ...screen, ...live, ...logcat, ...developer }
// Routes that read the request body themselves.
const RAW_BODY = new Set(['POST /api/apps/install', 'POST /api/files/upload'])
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`])
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json' }

// This server can wipe apps and files, so no other website may drive it.
function trusted(req, pathname) {
  if (!HOSTS.has(req.headers.host)) return false // DNS rebinding
  const { origin, 'sec-fetch-site': site } = req.headers
  if (origin && !HOSTS.has(origin.replace(/^http:\/\//, ''))) return false
  if (!pathname.startsWith('/api/')) return true
  if (site && site !== 'same-origin' && site !== 'none') return false
  // A custom header cannot be sent cross-origin without a preflight, which is never approved.
  return req.method === 'GET' || req.headers['x-adb-toolkit'] === '1'
}

function serveStatic(res, pathname) {
  let file = path.join(DIST, path.normalize(decodeURIComponent(pathname)))
  if (file !== DIST && !file.startsWith(DIST + path.sep)) return false
  if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
  if (!existsSync(file)) {
    res.writeHead(500, { 'Content-Type': 'text/plain' })
    res.end('The app has not been built yet. Run: npm run build')
    return true
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' })
  createReadStream(file).pipe(res)
  return true
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x')
    if (!trusted(req, url.pathname)) return sendJson(res, 403, { ok: false, error: 'Request refused.' })
    const key = `${req.method} ${url.pathname}`
    const handler = routes[key]
    if (!handler) {
      if (req.method === 'GET' && !url.pathname.startsWith('/api/') && serveStatic(res, url.pathname)) return
      return sendJson(res, 404, { ok: false, error: 'Not found.' })
    }
    const result = await handler({
      req,
      res,
      serverPort: PORT,
      query: Object.fromEntries(url.searchParams),
      body: req.method === 'POST' && !RAW_BODY.has(key) ? await readJson(req) : {},
    })
    // Handlers that stream or download write the response themselves.
    if (result !== undefined && !res.headersSent) sendJson(res, 200, result)
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e)
    if (res.headersSent) return res.destroy()
    sendJson(res, e.status || 500, { ok: false, error: e.message || String(e), permission: e.permission })
  }
})

server.requestTimeout = 0 // large APK and file uploads

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Is the app already running?` : e.message)
  process.exit(1)
})

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}`
  console.log(`ADB Toolkit running at ${url}`)
  if (!process.env.NO_OPEN) exec(process.platform === 'win32' ? `start "" ${url}` : `${process.platform === 'darwin' ? 'open' : 'xdg-open'} ${url}`)
})
