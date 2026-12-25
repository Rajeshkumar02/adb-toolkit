// Device information, monitoring, diagnostics, power and display settings.
import { adb, batch, need, needInt, needSerial, q, run, runAdb, shell, failure } from './adb.js'

const num = (v) => (v === undefined ? null : Number(v))

function parseBattery(text) {
  const get = (key) => text.match(new RegExp(`^\\s*${key}: (.+)$`, 'm'))?.[1]?.trim()
  const level = num(get('level'))
  if (level === null) return null
  const HEALTH = { 2: 'Good', 3: 'Overheating', 4: 'Dead', 5: 'Over voltage', 6: 'Failure', 7: 'Cold' }
  const STATUS = { 2: 'Charging', 3: 'Discharging', 4: 'Not charging', 5: 'Full' }
  const temp = num(get('temperature'))
  const voltage = num(get('voltage'))
  return {
    level,
    temperature: temp === null ? null : temp / 10,
    voltage: voltage === null ? null : voltage / 1000,
    health: HEALTH[get('health')] || 'Unknown',
    status: STATUS[get('status')] || 'Unknown',
    technology: get('technology') || '',
    power: ['AC', 'USB', 'Wireless'].filter((s) => get(`${s} powered`) === 'true'),
  }
}

function parseMemory(text) {
  const kb = (key) => Number(text.match(new RegExp(`^${key}:\\s+(\\d+)`, 'm'))?.[1] || 0)
  const total = kb('MemTotal') * 1024
  return total ? { total, used: total - kb('MemAvailable') * 1024 } : null
}

function parseStorage(text) {
  const seen = new Set()
  return text.split(/\r?\n/).map((l) => l.trim().split(/\s+/))
    .filter((c) => c.length >= 6 && /^\d+$/.test(c[1]))
    .map((c) => ({ mount: c[5], total: c[1] * 1024, used: c[2] * 1024 }))
    .filter((v) => !seen.has(`${v.total}:${v.used}`) && seen.add(`${v.total}:${v.used}`))
}

function parseDisplay(text) {
  const get = (label) => text.match(new RegExp(`${label}: (\\S+)`))?.[1] || null
  return {
    size: get('Physical size'),
    overrideSize: get('Override size'),
    density: get('Physical density'),
    overrideDensity: get('Override density'),
  }
}

function parseCpu(text) {
  const total = Number(text.match(/(\d+)%cpu/)?.[1])
  const idle = Number(text.match(/(\d+)%idle/)?.[1])
  return total && Number.isFinite(idle) ? Math.max(0, Math.round(((total - idle) / total) * 100)) : null
}

async function overview({ query }) {
  const serial = needSerial(query.serial)
  const props = ['ro.product.manufacturer', 'ro.product.model', 'ro.build.version.release', 'ro.build.version.sdk', 'ro.serialno', 'ro.product.cpu.abi', 'ro.build.display.id', 'ro.build.version.security_patch']
  const [info, battery, mem, df, wm, uptime, top, ip] = await batch(serial, [
    props.map((p) => `getprop ${p}`).join('; '),
    'dumpsys battery',
    'cat /proc/meminfo',
    'df -k /data /sdcard 2>/dev/null',
    'wm size; wm density',
    'cat /proc/uptime 2>/dev/null',
    'top -b -n 1 2>/dev/null | head -n 6',
    'ip -f inet addr show 2>/dev/null',
  ], { timeout: 20000 })
  const [manufacturer, model, android, sdk, serialNumber, abi, build, patch] = info.split(/\r?\n/).map((l) => l.trim())
  return {
    ok: true,
    info: { manufacturer, model, android, sdk, serialNumber, abi, build, patch },
    battery: parseBattery(battery),
    memory: parseMemory(mem),
    storage: parseStorage(df),
    display: parseDisplay(wm),
    uptime: uptime ? Math.floor(Number(uptime.split(' ')[0])) : null,
    cpu: parseCpu(top),
    addresses: [...ip.matchAll(/inet (\d+\.\d+\.\d+\.\d+)\/\d+.*?(\S+)\s*$/gm)].map(([, address, name]) => ({ name, address })).filter((a) => a.name !== 'lo'),
  }
}

async function props({ query }) {
  const r = await shell(needSerial(query.serial), 'getprop')
  if (!r.ok) throw failure(r)
  return { ok: true, props: [...r.out.matchAll(/^\[(.+?)\]: \[([\s\S]*?)\]\r?$/gm)].map(([, key, value]) => ({ key, value })) }
}

async function processes({ query }) {
  const r = await shell(needSerial(query.serial), 'ps -A -o PID,USER,PCPU,RSS,NAME')
  if (!r.ok) throw failure(r)
  const rows = r.out.split(/\r?\n/).map((l) => l.trim().match(/^(\d+)\s+(\S+)\s+([\d.]+)\s+(\d+)\s+(.+)$/)).filter(Boolean)
  return { ok: true, processes: rows.map(([, pid, user, cpu, rss, name]) => ({ pid: Number(pid), user, cpu: Number(cpu), memory: rss * 1024, name })) }
}

// A fixed list: the browser picks a name, never a command.
const REPORTS = {
  meminfo: 'dumpsys meminfo',
  cpuinfo: 'dumpsys cpuinfo',
  top: 'top -b -n 1',
  battery: 'dumpsys battery',
  activities: 'dumpsys activity activities',
  services: 'dumpsys activity services',
  packages: 'dumpsys package',
  diskstats: 'dumpsys diskstats',
  storage: 'df -h',
  wifi: 'dumpsys wifi',
  ip_addr: 'ip addr',
  ip_route: 'ip route',
  device_policy: 'dumpsys device_policy',
  encryption: 'getprop ro.crypto.state; getprop ro.crypto.type',
  users: 'am get-current-user; pm list users',
  permissions: 'pm list permissions -g',
  system_services: 'service list',
}
const REPORT_LIMIT = 1_000_000

async function report({ query }) {
  need(Object.hasOwn(REPORTS, query.name), query.name, 'Unknown report.')
  const r = await shell(needSerial(query.serial), REPORTS[query.name], { timeout: 60000 })
  if (!r.ok && !r.out) throw failure(r)
  const cut = r.out.length > REPORT_LIMIT
  return { ok: true, command: REPORTS[query.name], output: cut ? `${r.out.slice(0, REPORT_LIMIT)}\n\n[output cut at 1 MB]` : r.out }
}

async function power({ body }) {
  const serial = needSerial(body.serial)
  need(['system', 'recovery', 'bootloader'].includes(body.mode), body.mode, 'Unknown reboot mode.')
  await runAdb(serial, body.mode === 'system' ? ['reboot'] : ['reboot', body.mode])
  return { ok: true }
}

const ANIMATIONS = ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']
const TOGGLES = {
  stayAwake: { space: 'global', key: 'stay_on_while_plugged_in', on: 7 },
  showTouches: { space: 'system', key: 'show_touches', on: 1 },
  pointerLocation: { space: 'system', key: 'pointer_location', on: 1 },
}

async function getSettings({ query }) {
  const names = Object.keys(TOGGLES)
  const [animation, auto, rotation, wm, ...toggles] = await batch(needSerial(query.serial), [
    'settings get global window_animation_scale',
    'settings get system accelerometer_rotation',
    'settings get system user_rotation',
    'wm size; wm density',
    ...names.map((n) => `settings get ${TOGGLES[n].space} ${TOGGLES[n].key}`),
  ])
  return {
    ok: true,
    animation: animation === 'null' ? '1' : String(Number(animation)),
    rotation: auto === '1' ? 'auto' : String(Number(rotation) || 0),
    display: parseDisplay(wm),
    toggles: Object.fromEntries(names.map((n, i) => [n, Number(toggles[i]) > 0])),
  }
}

async function display({ body }) {
  const serial = needSerial(body.serial)
  const commands = []
  if (body.reset) commands.push('wm size reset', 'wm density reset')
  if (body.size) commands.push(`wm size ${need(/^\d{3,4}x\d{3,4}$/.test(body.size), body.size, 'Resolution must look like 1080x2400.')}`)
  if (body.density) commands.push(`wm density ${needInt(body.density, 72, 1000, 'Density')}`)
  need(commands.length, commands, 'Nothing to change.')
  await run(serial, commands.join(' && '))
  return { ok: true }
}

async function animations({ body }) {
  const scale = need([0, 0.5, 1, 1.5, 2].includes(Number(body.scale)), Number(body.scale), 'Unsupported animation scale.')
  await run(needSerial(body.serial), ANIMATIONS.map((k) => `settings put global ${k} ${scale}`).join(' && '))
  return { ok: true }
}

async function rotation({ body }) {
  const serial = needSerial(body.serial)
  if (body.value === 'auto') await run(serial, 'settings put system accelerometer_rotation 1')
  else await run(serial, `settings put system accelerometer_rotation 0 && settings put system user_rotation ${needInt(body.value, 0, 3, 'Rotation')}`)
  return { ok: true }
}

async function toggle({ body }) {
  need(Object.hasOwn(TOGGLES, body.name), body.name, 'Unknown setting.')
  const { space, key, on } = TOGGLES[body.name]
  await run(needSerial(body.serial), `settings put ${space} ${key} ${body.value ? on : 0}`)
  return { ok: true }
}

async function ping({ body }) {
  const host = need(/^(?!-)[\w.\-:]+$/.test(body.host || ''), body.host, 'Enter a host name or IP address.')
  const r = await shell(needSerial(body.serial), `ping -c 4 -W 2 ${q(host)}`, { timeout: 20000 })
  return { ok: true, output: r.out }
}

// Permission requests: only the person holding the phone can approve them.
async function openDeveloperOptions({ body }) {
  await run(needSerial(body.serial), 'am start -a android.settings.APPLICATION_DEVELOPMENT_SETTINGS')
  return { ok: true }
}

async function reauthorize() {
  // Reconnecting makes the phone show its "Allow debugging?" prompt again.
  await adb(['reconnect', 'offline'])
  return { ok: true }
}

export const routes = {
  'POST /api/permission/open': openDeveloperOptions,
  'POST /api/permission/reauthorize': reauthorize,
  'GET /api/device/overview': overview,
  'GET /api/device/props': props,
  'GET /api/device/processes': processes,
  'GET /api/device/report': report,
  'GET /api/device/settings': getSettings,
  'POST /api/device/power': power,
  'POST /api/device/display': display,
  'POST /api/device/animations': animations,
  'POST /api/device/rotation': rotation,
  'POST /api/device/toggle': toggle,
  'POST /api/device/ping': ping,
}
