// End-to-end checks of the server against the pretend phone. Run with: npm test
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.join(import.meta.dirname, '..')
const PORT = 5199
const work = mkdtempSync(path.join(tmpdir(), 'adbtest-'))
const CALLS = path.join(work, 'calls.jsonl')
const component = path.join(work, 'scrcpy-server')
writeFileSync(CALLS, '')
writeFileSync(component, 'stand-in')
const temporaries = () => readdirSync(tmpdir()).filter((f) => f.startsWith('adbqr-')).length
const tempBefore = temporaries()

const fake = pathToFileURL(path.join(import.meta.dirname, 'fake-adb.mjs')).href
const server = spawn(process.execPath, ['--import', fake, 'server.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(PORT), NO_OPEN: '1', FAKE_CALLS: CALLS, SCRCPY_SERVER: component },
})
let serverErrors = ''
server.stderr.on('data', (d) => (serverErrors += d))
await new Promise((resolve, reject) => { server.stdout.once('data', resolve); server.once('exit', () => reject(new Error(`server did not start: ${serverErrors}`))) })

const base = `http://127.0.0.1:${PORT}`
const HEADERS = { 'x-adb-toolkit': '1' }
const get = (p, headers) => fetch(base + p, { headers })
const post = (p, body, headers = HEADERS) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
const entries = () => readFileSync(CALLS, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const calls = () => entries().filter(Array.isArray)
const shellCalls = () => calls().filter((c) => c[2] === 'shell').map((c) => c[3])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let pass = 0, failed = 0
const check = (name, ok, info = '') => {
  if (ok) pass++
  else { failed++; console.log('FAIL', name, String(info).slice(0, 300)) }
}
const json = async (p, name) => { const r = await get(p); const b = await r.json(); check(name, r.ok && b.ok !== false, JSON.stringify(b)); return b }
const act = async (p, body, name) => { const r = await post(p, body); const b = await r.json(); check(name, r.ok && b.ok !== false, JSON.stringify(b)); return b }
const serial = 'SERIAL123', S = `serial=${serial}`, pkg = 'com.example.notes'

try {
  // ---------- connecting ----------
  const status = await json('/api/status', 'status')
  check('devices parsed', status.devices.length === 2 && status.devices[0].model === 'Pixel 8' && status.devices[0].battery === 76 && status.devices[1].state === 'unauthorized', JSON.stringify(status.devices))
  const qr = await act('/api/qr/start', {}, 'qr start')
  check('qr svg', qr.svg?.startsWith('<svg'))
  const connect = await (await post('/api/connect', { addr: '192.168.1.9:4000' })).json()
  check('connect runs adb and reports failure', connect.ok === false && calls().some((c) => c.join(' ') === 'connect 192.168.1.9:4000'), JSON.stringify(connect))
  await act('/api/permission/reauthorize', {}, 'reauthorize')
  check('reauthorize reconnects', calls().some((c) => c.join(' ') === 'reconnect offline'))

  // ---------- device ----------
  const overview = await json(`/api/device/overview?${S}`, 'overview')
  check('overview values', overview.info.model === 'Pixel 8' && overview.battery.level === 76 && overview.battery.temperature === 31.2 && overview.cpu === 10 && overview.uptime === 93784 && overview.storage.length === 1 && overview.addresses.length === 1, JSON.stringify(overview))
  check('props parsed', (await json(`/api/device/props?${S}`, 'props')).props.length === 3)
  check('processes parsed', (await json(`/api/device/processes?${S}`, 'processes')).processes.length === 3)
  await json(`/api/device/report?${S}&name=meminfo`, 'report')
  check('unknown report refused', (await get(`/api/device/report?${S}&name=constructor`)).status === 400)
  const settings = await json(`/api/device/settings?${S}`, 'settings')
  check('settings parsed', settings.rotation === 'auto' && settings.animation === '1' && settings.toggles.showTouches === false, JSON.stringify(settings))
  await act('/api/device/display', { serial, size: '720x1600', density: '320' }, 'display')
  await act('/api/device/animations', { serial, scale: 0 }, 'animations')
  await act('/api/device/rotation', { serial, value: '1' }, 'rotation')
  await act('/api/device/toggle', { serial, name: 'showTouches', value: true }, 'toggle')
  await act('/api/device/power', { serial, mode: 'recovery' }, 'power')
  check('reboot args', calls().some((c) => c.join(' ') === '-s SERIAL123 reboot recovery'))
  await act('/api/device/ping', { serial, host: 'example.com' }, 'ping')

  // ---------- apps ----------
  const apps = await json(`/api/apps?${S}`, 'apps')
  check('apps parsed', apps.apps.length === 9 && apps.apps.find((a) => a.name === 'com.android.chrome').disabled)
  const details = await json(`/api/apps/details?${S}&pkg=${pkg}`, 'details')
  check('details parsed', details.version === '3.1.0' && details.targetSdk === '35' && details.permissions.length === 2 && details.activities.length === 2 && details.services[0] === `${pkg}/.SyncService`, JSON.stringify(details))
  await json(`/api/apps/appops?${S}&pkg=${pkg}`, 'appops')
  for (const action of ['launch', 'stop', 'clear', 'uninstall', 'disable', 'enable']) await act('/api/apps/action', { serial, pkg, action }, `action ${action}`)
  await act('/api/apps/action', { serial, action: 'trimCaches' }, 'trim')
  check('clearCache refused on old pm', (await post('/api/apps/action', { serial, pkg, action: 'clearCache' })).status === 400)
  check('clearCache never ran pm clear --cache-only', !shellCalls().some((c) => c.includes('--cache-only')))
  const install = await fetch(`${base}/api/apps/install?${S}&name=a.apk&replace=1`, { method: 'POST', headers: HEADERS, body: 'apkbytes' })
  check('install', install.ok)
  const apk = await get(`/api/apps/apk?${S}&pkg=${pkg}&path=/data/app/x/base.apk`)
  check('apk download', apk.ok && (await apk.text()) === 'fake apk')

  // ---------- permissions ----------
  const revoke = { serial, pkg, permission: 'android.permission.POST_NOTIFICATIONS', grant: false }
  const blocked = await (await post('/api/apps/permission', revoke)).json()
  check('blocked action asks for permission', blocked.permission?.kind === 'security-settings' && blocked.permission.serial === serial, JSON.stringify(blocked))
  await act('/api/permission/open', { serial }, 'open developer options')
  await act('/api/apps/permission', revoke, 'retry succeeds')
  const fixed = await (await post('/api/apps/permission', { serial, pkg, permission: 'android.permission.INTERNET', grant: true })).json()
  check('unfixable refusal does not ask', fixed.ok === false && !fixed.permission, JSON.stringify(fixed))
  const sandbox = await (await get(`/api/files?${S}&path=/data`)).json()
  check('sandbox refusal is explained', sandbox.ok === false && /rooted/.test(sandbox.error) && !sandbox.permission, JSON.stringify(sandbox))

  // ---------- files ----------
  const list = await json(`/api/files?${S}&path=/sdcard`, 'files')
  check('ls parsed', list.entries.find((e) => e.name === 'My trip (final).zip')?.size === 48213 && list.entries.find((e) => e.name === 'link')?.target === '/storage/self/primary', JSON.stringify(list))
  check('ls error', (await get(`/api/files?${S}&path=/nope`)).status === 502)
  await json(`/api/files/size?${S}&path=/sdcard/DCIM`, 'du')
  await act('/api/files/mkdir', { serial, path: "/sdcard/it's here" }, 'mkdir')
  check('mkdir quoted', shellCalls().includes(`mkdir '/sdcard/it'\\''s here'`), shellCalls().at(-1))
  await act('/api/files/delete', { serial, path: '/sdcard/x;reboot', directory: false }, 'delete')
  check('delete quoted', shellCalls().includes("rm -f '/sdcard/x;reboot'"))
  for (const p of ['/', '/sdcard', '//sdcard//', '/sdcard/Download/..', '/storage/emulated/0']) check(`protected ${p}`, (await post('/api/files/delete', { serial, path: p, directory: true })).status === 400)
  await act('/api/files/move', { serial, from: '/sdcard/a', to: '/sdcard/b' }, 'move')
  check('copy refuses overwrite', (await post('/api/files/copy', { serial, from: '/sdcard/a', to: '/sdcard/exists' })).status === 409)
  const download = await get(`/api/files/download?${S}&path=${encodeURIComponent('/sdcard/notes.txt')}`)
  check('download is an attachment', download.ok && download.headers.get('content-disposition').startsWith('attachment') && (await download.text()).startsWith('Shopping'))
  const upload = await fetch(`${base}/api/files/upload?${S}&dir=/sdcard/Download&name=${encodeURIComponent('new file.txt')}`, { method: 'POST', headers: HEADERS, body: 'hello' })
  check('upload', upload.ok && calls().some((c) => c[2] === 'push' && c[4] === '/sdcard/Download/new file.txt'))
  check('upload traversal refused', (await fetch(`${base}/api/files/upload?${S}&dir=/sdcard&name=..%2F..%2Fx`, { method: 'POST', headers: HEADERS, body: 'x' })).status === 400)

  // ---------- preview ----------
  const view = (name, headers) => get(`/api/files/preview?${S}&path=${encodeURIComponent(`/sdcard/${name}`)}`, headers)
  const photo = await view('sunset.jpg')
  const bytes = Buffer.from(await photo.arrayBuffer())
  check('preview is inline', photo.status === 200 && photo.headers.get('content-type') === 'image/jpeg' && photo.headers.get('content-disposition') === 'inline' && bytes.length === Number(photo.headers.get('content-length')) && bytes.equals(readFileSync(path.join(import.meta.dirname, 'fixtures', 'photo.jpg'))))
  const part = await view('sunset.jpg', { range: 'bytes=10-19' })
  check('preview range', part.status === 206 && part.headers.get('content-range') === `bytes 10-19/${bytes.length}` && Buffer.from(await part.arrayBuffer()).equals(bytes.subarray(10, 20)))
  const tail = await view('sunset.jpg', { range: 'bytes=-5' })
  check('preview suffix range', tail.status === 206 && Buffer.from(await tail.arrayBuffer()).equals(bytes.subarray(-5)))
  check('preview range past the end', (await view('sunset.jpg', { range: `bytes=${bytes.length}-` })).status === 416)
  const html = await view('page.html')
  check('html cannot run', html.headers.get('content-type').startsWith('text/plain') && html.headers.get('content-security-policy') === 'sandbox' && html.headers.get('x-content-type-options') === 'nosniff')
  check('unknown type refused', (await view('backup.zip')).status === 415)

  // ---------- screen ----------
  const shot = await get(`/api/shot?${S}`)
  check('screenshot', shot.ok && shot.headers.get('content-type') === 'image/png')
  await act('/api/screen/input', { serial, type: 'tap', x: 5, y: 6 }, 'tap')
  await act('/api/screen/input', { serial, type: 'swipe', x1: 1, y1: 2, x2: 3, y2: 4, duration: 200 }, 'swipe')
  await act('/api/screen/input', { serial, type: 'key', code: 4 }, 'key')
  await act('/api/screen/input', { serial, type: 'text', text: 'a b;$(reboot)' }, 'text')
  check('text quoted', shellCalls().includes("input text 'a%sb;$(reboot)'"))
  check('tap injection refused', (await post('/api/screen/input', { serial, type: 'tap', x: '1; reboot', y: 2 })).status === 400)
  await act('/api/screen/shade', { serial, which: 'quick' }, 'shade')

  // ---------- live view ----------
  check('live ready', (await json('/api/live', 'live state')).ready === true)
  const abort = new AbortController()
  const live = await fetch(`${base}/api/live/stream?${S}&quality=low&audio=1`, { signal: abort.signal })
  const seen = new Set()
  let buffer = Buffer.alloc(0)
  for await (const chunk of live.body) {
    buffer = Buffer.concat([buffer, chunk])
    while (buffer.length >= 6 && buffer.length >= 6 + buffer.readUInt32BE(2)) {
      seen.add(buffer[0])
      buffer = buffer.subarray(6 + buffer.readUInt32BE(2))
    }
    if ([1, 2, 3, 4, 5].every((type) => seen.has(type))) break
  }
  abort.abort()
  await sleep(400)
  check('live sends size, video and sound', [1, 2, 3, 4, 5].every((type) => seen.has(type)), [...seen])
  check('live reports the display size', live.headers.get('x-display-size') === '1080x2400')
  check('live options', calls().some((c) => String(c[3]).includes('com.genymobile.scrcpy.Server 5.2') && c[3].includes('control=false') && c[3].includes('max_size=960') && c[3].includes('audio=true')))
  check('live cleans up', calls().some((c) => c[2] === 'forward' && c[3] === '--remove') && entries().includes('KILLED'))

  // ---------- logs ----------
  const logAbort = new AbortController()
  const logs = await fetch(`${base}/api/logcat/stream?${S}&buffer=crash&pkg=${pkg}`, { signal: logAbort.signal })
  const { value } = await logs.body.getReader().read()
  check('logcat stream', new TextDecoder().decode(value).startsWith('event: lines'))
  logAbort.abort()
  await sleep(300)
  check('logcat args', calls().some((c) => c.includes('--pid=2345') && c.includes('crash')))
  await act('/api/logcat/clear', { serial }, 'logcat clear')
  check('logcat dump', (await get(`/api/logcat/dump?${S}`)).ok)

  // ---------- developer ----------
  await act('/api/dev/intent', { serial, kind: 'deeplink', url: 'myapp://a?b=1&c=2', extras: 'k=v w' }, 'deeplink')
  check('deeplink quoted', shellCalls().includes("am start -W -a android.intent.action.VIEW -d 'myapp://a?b=1&c=2' --es 'k' 'v w'"), shellCalls().at(-1))
  check('missing activity surfaces', (await post('/api/dev/intent', { serial, kind: 'activity', component: 'a.b/.Missing' })).status === 502)
  const timing = await act('/api/dev/launch-time', { serial, pkg, runs: 2 }, 'launch time')
  check('average', timing.average === 412 && timing.times.length === 2)
  const ports = await json(`/api/dev/ports?${S}`, 'ports')
  check('ports parsed', ports.forward[0].computer === '9000' && ports.reverse[0].device === '8081', JSON.stringify(ports))
  await act('/api/dev/ports', { serial, direction: 'reverse', computer: 3000, device: 4000 }, 'reverse')
  check('reverse order', calls().some((c) => c.join(' ') === '-s SERIAL123 reverse tcp:4000 tcp:3000'))
  check('cannot reverse onto this server', (await post('/api/dev/ports', { serial, direction: 'reverse', computer: PORT, device: 1234 })).status === 400)
  const script = await act('/api/dev/automate', { serial, script: '# c\ntap 1 2\nwait 10\nkey home\ntext hi there\nlaunch com.example.notes', repeat: 2 }, 'automate')
  check('steps', script.completed === 10)
  check('bad script line', (await (await post('/api/dev/automate', { serial, script: 'tap 1 2\nrm -rf /' })).json()).error.startsWith('Line 2'))
  const keysBefore = shellCalls().filter((c) => c.startsWith('input keyevent')).length
  const stop = new AbortController()
  fetch(`${base}/api/dev/automate`, { method: 'POST', signal: stop.signal, headers: HEADERS, body: JSON.stringify({ serial, script: 'key home\nwait 800\nkey back', repeat: 3 }) }).catch(() => {})
  await sleep(300)
  stop.abort()
  await sleep(1200)
  check('stopping a script halts it', shellCalls().filter((c) => c.startsWith('input keyevent')).length === keysBefore + 1)

  // ---------- who may call the API ----------
  const raw = (headers) => new Promise((resolve) => http.request({ host: '127.0.0.1', port: PORT, path: '/api/status', headers }, (r) => { r.resume(); resolve(r.statusCode) }).end())
  check('foreign Host refused', (await raw({ host: 'evil.example' })) === 403)
  check('foreign Origin refused', (await raw({ origin: 'http://evil.example' })) === 403)
  check('cross-site fetch refused', (await raw({ 'sec-fetch-site': 'cross-site' })) === 403)
  check('POST without header refused', (await post('/api/device/power', { serial, mode: 'system' }, {})).status === 403)
  check('same origin allowed', (await raw({ origin: base, 'sec-fetch-site': 'same-origin' })) === 200)
  check('no traversal', !(await (await get('/..%2Fserver.js')).text()).includes('createServer'))
  check('dash serial refused', (await get('/api/device/props?serial=-a')).status === 400)
  check('temporary folders cleaned', temporaries() === tempBefore, `${tempBefore} -> ${temporaries()}`)
} finally {
  server.kill()
  rmSync(work, { recursive: true, force: true })
  console.log(`${pass} passed, ${failed} failed`)
  if (serverErrors) console.log('server errors:', serverErrors.slice(0, 1500))
  process.exitCode = failed ? 1 : 0
}
