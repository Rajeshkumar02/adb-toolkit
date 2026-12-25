// A pretend phone. Preload it to run the app or the tests with no device:
//   node --import ./test/fake-adb.mjs server.js
import cp from 'node:child_process'
import { EventEmitter } from 'node:events'
import { appendFileSync, readFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { crc32, deflateSync } from 'node:zlib'

const CALLS = process.env.FAKE_CALLS
const SEP = '@@adbqr@@'
const PKG = 'com.example.notes'
const fixture = (name) => readFileSync(path.join(import.meta.dirname, 'fixtures', name))
const log = (entry) => CALLS && appendFileSync(CALLS, `${JSON.stringify(entry)}\n`)

// ---------- files that can be previewed ----------
function tone() {
  const rate = 8000, samples = rate * 2
  const wav = Buffer.alloc(44 + samples * 2)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + samples * 2, 4); wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34)
  wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 3000), 44 + i * 2)
  return wav
}
function pdf(message) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  const stream = `BT /F1 24 Tf 40 220 Td (${message}) Tj ET`
  objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  let out = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at })
  const table = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  return Buffer.from(`${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`)
}
const FILES = {
  'holiday-plan.pdf': pdf('Holiday plan'),
  'sunset.jpg': fixture('photo.jpg'),
  'hills.webm': fixture('clip.webm'),
  'tone.wav': tone(),
  'notes.txt': Buffer.from('Shopping list\n- milk\n- batteries\n\nMeeting moved to 4 pm.\n'),
  'page.html': Buffer.from('<script>alert(1)</script>\n'),
  'backup.zip': Buffer.from('not really a zip'),
}
const fileFor = (command) => FILES[Object.keys(FILES).find((name) => command.includes(name))] ?? Buffer.from('sample')

const LS_ROOT = `drwxrws--- 4 u0_a12 media_rw 3452 2026-05-01 12:34 Android
drwxrws--- 3 u0_a12 media_rw 3452 2026-11-02 08:10 DCIM
drwxrws--- 2 u0_a12 media_rw 3452 2026-12-20 19:44 Download
drwxrws--- 2 u0_a12 media_rw 3452 2026-12-01 09:02 Movies
drwxrws--- 2 u0_a12 media_rw 3452 2026-10-14 17:30 Music
drwxrws--- 2 u0_a12 media_rw 3452 2026-12-18 11:05 Pictures
lrw-r--r-- 1 root root 21 2009-01-01 00:00 link -> /storage/self/primary
${Object.entries(FILES).map(([name, data], i) => `-rw-rw---- 1 u0_a12 media_rw ${data.length} 2026-12-${24 - i} 10:00 ${name}`).join('\n')}
-rw-rw---- 1 u0_a12 media_rw 48213 2026-12-02 15:20 My trip (final).zip`

// ---------- screen ----------
function screenshot(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const column = x % (w / 4), row = y % 160
      const icon = y > 200 && y < 900 && column > 28 && column < w / 4 - 28 && row > 40 && row < 119
      const color = y < 60 ? [20, 20, 30] : icon ? [235, 235, 245] : [70, 90 + (y / h) * 80, 170]
      raw.set(color, y * (w * 3 + 1) + 1 + x * 3)
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const size = Buffer.alloc(4); size.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, crc])
  }
  const header = Buffer.alloc(13); header.writeUInt32BE(w, 0); header.writeUInt32BE(h, 4); header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// ---------- live view: the scrcpy server protocol, fed from a recorded sample ----------
function sample() {
  const data = fixture('live-stream.bin'), messages = []
  for (let at = 0; at < data.length; at += 6 + data.readUInt32BE(at + 2)) {
    messages.push({ type: data[at], key: data[at + 1] === 1, payload: data.subarray(at + 6, at + 6 + data.readUInt32BE(at + 2)) })
  }
  return messages
}

function packet({ payload, type, key }) {
  const header = Buffer.alloc(12)
  if (type === 2 || type === 4) header[0] = 0x40
  else if (key) header[0] = 0x20
  header.writeUInt32BE(payload.length, 8)
  return Buffer.concat([header, payload])
}

function play(socket, config, frames, interval) {
  socket.write(packet(config))
  let next = 0
  const timer = setInterval(() => socket.write(packet(frames[next++ % frames.length])), interval)
  socket.on('close', () => clearInterval(timer))
}

const tunnels = new Map()
function tunnel() {
  const messages = sample()
  const of = (type) => messages.filter((m) => m.type === type)
  let connections = 0
  const server = net.createServer((socket) => {
    socket.on('error', () => {})
    if (connections++ === 0) {
      socket.write(Buffer.from([0]))
      socket.write('h264')
      const session = Buffer.alloc(12); session[0] = 0x80; session.writeUInt32BE(360, 4); session.writeUInt32BE(800, 8)
      socket.write(session)
      play(socket, of(2)[0], of(3), 33)
    } else {
      socket.write('opus')
      play(socket, of(4)[0], of(5), 20)
    }
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    tunnels.set(String(server.address().port), server)
    resolve(String(server.address().port))
  }))
}

// ---------- shell commands ----------
const DUMP = `Activity Resolver Table:
  Non-Data Actions:
      android.intent.action.MAIN:
        1a2b3c ${PKG}/.MainActivity filter 4d5e6f
        1a2b3c ${PKG}/.ShareActivity filter 4d5e6f
Service Resolver Table:
  Non-Data Actions:
      x.SYNC:
        77 ${PKG}/.SyncService filter 88
Packages:
  Package [${PKG}] (abc):
    versionCode=42 minSdk=24 targetSdk=35
    versionName=3.1.0
    dataDir=/data/user/0/${PKG}
    firstInstallTime=2026-01-04 09:12:00
    lastUpdateTime=2026-11-20 18:00:00
    installerPackageName=com.android.vending
    User 0: ceDataInode=1
      runtime permissions:
        android.permission.CAMERA: granted=false, flags=[ USER_SET]
        android.permission.POST_NOTIFICATIONS: granted=true, flags=[]
`
const APPS = [PKG, 'host.exp.exponent', 'org.sample.player', 'org.sample.maps', 'com.example.weather', 'com.example.fitness']
const SYSTEM = ['android', 'com.android.settings', 'com.android.chrome']

// Revoking a permission stays blocked until Developer options has been opened,
// like a phone that needs an extra switch. It shows the permission dialog at work.
let allowed = false

function answer(cmd) {
  if (cmd.startsWith('getprop ro.product.manufacturer; getprop ro.product.model; getprop ro.build.version.release; getprop ro.build.version.sdk')) return 'Google\nPixel 8\n15\n35\nSERIAL123\narm64-v8a\nAP4A.250105\n2026-11-05'
  if (cmd.startsWith('getprop ro.product.model')) return 'Pixel 8\n15\nGoogle\nSERIAL123\n  level: 76'
  if (cmd === 'getprop') return '[ro.product.model]: [Pixel 8]\n[ro.build.version.release]: [15]\n[persist.sys.timezone]: [Europe/London]'
  if (cmd === 'dumpsys battery') return 'Current Battery Service state:\n  AC powered: false\n  USB powered: true\n  Wireless powered: false\n  status: 2\n  health: 2\n  level: 76\n  voltage: 4123\n  temperature: 312\n  technology: Li-ion'
  if (cmd === 'cat /proc/meminfo') return 'MemTotal:        7864320 kB\nMemFree: 200000 kB\nMemAvailable:    3145728 kB'
  if (cmd.startsWith('df -k')) return 'Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/block/dm-9 117000000 64000000 53000000 55% /data\n/dev/fuse 117000000 64000000 53000000 55% /storage/emulated'
  if (cmd === 'wm size; wm density') return 'Physical size: 1080x2400\nPhysical density: 420'
  if (cmd.startsWith('dumpsys window displays')) return '    init=1080x2400 420dpi cur=1080x2400 app=1080x2300'
  if (cmd.startsWith('cat /proc/uptime')) return '93784.12 500000.00'
  if (cmd.startsWith('top -b -n 1 2>')) return 'Tasks: 600 total\n  Mem: 7864320K total\n 800%cpu  40%user   0%nice  30%sys 720%idle'
  if (cmd.startsWith('ip -f inet')) return '1: lo: <LOOPBACK>\n    inet 127.0.0.1/8 scope host lo\n30: wlan0: <UP>\n    inet 192.168.1.20/24 brd 192.168.1.255 scope global wlan0'
  if (cmd.startsWith('ps -A')) return `PID USER %CPU RSS NAME\n1 root 0.0 12000 init\n2345 u0_a12 4.5 245000 ${PKG}\n1200 system 2.0 510000 system_server`
  if (cmd === 'pm list packages -3') return APPS.map((p) => `package:${p}`).join('\n')
  if (cmd === 'pm list packages -s') return SYSTEM.map((p) => `package:${p}`).join('\n')
  if (cmd === 'pm list packages -d') return 'package:com.android.chrome'
  if (cmd.startsWith('dumpsys package ')) return DUMP
  if (cmd.startsWith('pm path')) return `package:/data/app/~~x/${PKG}-1/base.apk`
  if (cmd.startsWith('pidof')) return '2345'
  if (cmd.startsWith('cmd package resolve-activity')) return `${PKG}/.MainActivity`
  if (cmd === 'pm help') return 'Package manager (package) commands:\n  clear [--user USER_ID] PACKAGE' // an older phone
  if (cmd.startsWith('appops get')) return 'CAMERA: ignore\nPOST_NOTIFICATION: allow'
  if (cmd.startsWith('ls -lA')) {
    if (cmd.includes('/nope')) return 'ls: /nope/: No such file or directory'
    if (cmd.includes("'/data/")) return 'ls: /data/: Permission denied'
    return LS_ROOT
  }
  if (cmd.startsWith('stat -L -c %s')) return String(fileFor(cmd).length)
  if (cmd.startsWith('du -sh')) return '1.2G\t/sdcard/DCIM'
  if (cmd.startsWith('if [ -e')) return cmd.includes('/sdcard/exists') ? '__exists__' : ''
  if (cmd.startsWith('settings get global window')) return '1.0'
  if (cmd.startsWith('settings get system accel')) return '1'
  if (cmd.startsWith('settings get')) return 'null'
  if (cmd.startsWith('am start -a android.settings.APPLICATION_DEVELOPMENT_SETTINGS')) { allowed = true; return 'Starting: Intent' }
  if (cmd.startsWith('am start -W')) return 'Status: ok\nLaunchState: COLD\nTotalTime: 412'
  if (cmd.startsWith('am force-stop') && cmd.includes('&& am start')) return 'Status: ok\nTotalTime: 412'
  if (cmd.startsWith('am start -n') && cmd.includes('Missing')) return 'Error: Activity class does not exist.'
  if (cmd.startsWith('monkey')) return 'Events injected: 1'
  if (cmd.startsWith('pm clear')) return 'Success'
  if (cmd.startsWith('pm revoke') && !allowed) return 'java.lang.SecurityException: revokeRuntimePermission: Neither user 2000 nor current process has android.permission.REVOKE_RUNTIME_PERMISSIONS.'
  if (cmd.startsWith('pm grant') && cmd.includes('INTERNET')) return 'java.lang.SecurityException: Permission INTERNET is not a changeable permission type'
  if (cmd.startsWith('dumpsys')) return `Applications Memory Usage (in Kilobytes):\n  Total PSS by process:\n    245,000K: ${PKG}`
  return ''
}

// ---------- the pretend adb ----------
function result(args) {
  log(args)
  const a = args[0] === '-s' ? args.slice(2) : args
  if (a[0] === 'devices') return 'List of devices attached\nSERIAL123              device product:shiba model:Pixel_8\n192.168.1.50:41575     unauthorized'
  if (a[0] === 'mdns') return a[1] === 'check' ? 'mdns daemon version [Openscreen discovery 0.0.0]' : 'List of discovered mdns services'
  if (a[0] === 'shell') {
    if (a[1].includes(SEP)) return a[1].split(`; echo ${SEP}; `).map(answer).join(`\n${SEP}\n`)
    return answer(a[1])
  }
  if (a[0] === 'exec-out') return screenshot(540, 1200)
  if (a[0] === 'install' || a[0] === 'uninstall') return 'Success'
  if (a[0] === 'logcat') return '12-25 10:00:00.000  2345  2345 I Tag: dumped line'
  if (a[0] === 'forward' && a[1] === 'tcp:0') return tunnel()
  if (a[0] === 'forward' && a[1] === '--remove') { const port = a[2].slice(4); tunnels.get(port)?.close(); tunnels.delete(port); return '' }
  if (a[0] === 'forward' && a[1] === '--list') return 'SERIAL123 tcp:9000 tcp:9001'
  if (a[0] === 'reverse' && a[1] === '--list') return 'UsbFfs tcp:8081 tcp:8081'
  return ''
}

const realExecFile = cp.execFile
cp.execFile = (file, args, options, callback) => {
  if (file !== 'adb') return realExecFile(file, args, options, callback)
  setImmediate(async () => {
    if (args.includes('pull')) {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(args.at(-1), args.at(-2).endsWith('.apk') ? 'fake apk' : fileFor(args.at(-2)))
    }
    const out = await result(args)
    const binary = options.encoding === 'buffer'
    callback(null, binary ? out : String(out), binary ? Buffer.alloc(0) : '')
  })
}

const LOG_LINES = ['I ActivityManager: Start proc 2345:com.example.notes', 'D Notes   : loaded 12 items', 'W Choreographer: Skipped 31 frames', 'E AndroidRuntime: FATAL EXCEPTION: main', 'V ReactNativeJS: hello']

const realSpawn = cp.spawn
cp.spawn = (file, args, options) => {
  if (file !== 'adb') return realSpawn(file, args, options)
  log(args)
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.exitCode = null
  let timer
  child.kill = () => {
    clearInterval(timer)
    log('KILLED')
    child.exitCode = 0
    setImmediate(() => child.emit('close', 0))
  }
  if (args.includes('logcat')) {
    let n = 0
    timer = setInterval(() => {
      if (n < 25) child.stdout.write(`12-25 10:00:${String(n).padStart(2, '0')}.000  2345  2345 ${LOG_LINES[n++ % 5]}\n`)
    }, 20)
  } else if (args.includes('exec-out')) {
    // A preview: the whole file, or the "tail -c +N | head -c M" range.
    const command = args.at(-1)
    const data = fileFor(command)
    const range = command.match(/^tail -c \+(\d+) .*head -c (\d+)$/)
    const start = range ? Number(range[1]) - 1 : 0
    setImmediate(() => child.stdout.end(range ? data.subarray(start, start + Number(range[2])) : data))
  }
  return child
}
syncBuiltinESMExports()
