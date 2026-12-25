// Thin wrappers around the adb executable, plus the input checks every route shares.
import { execFile, spawn } from 'node:child_process'
import { describe } from './permissions.js'

// Windows adb has no Bonjour by default.
const ENV = { ...process.env, ADB_MDNS_OPENSCREEN: '1' }

export class HttpError extends Error {
  constructor(status, message, permission) {
    super(message)
    this.status = status
    this.permission = permission
  }
}

export function adb(args, { timeout = 15000, binary = false } = {}) {
  return new Promise((resolve) => {
    const options = { env: ENV, timeout, windowsHide: true, encoding: binary ? 'buffer' : 'utf8', maxBuffer: 64 * 1024 * 1024 }
    execFile('adb', args, options, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        missing: err?.code === 'ENOENT',
        timedOut: Boolean(err?.killed),
        out: binary ? stdout : `${stdout || ''}${stderr || ''}`.trim(),
      })
    })
  })
}

export const adbSpawn = (args) => spawn('adb', args, { env: ENV, windowsHide: true })

// `adb shell` hands its command line to the shell on the phone, so every value must be quoted.
export const q = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`

export const shell = (serial, command, options) => adb(['-s', serial, 'shell', command], options)

const SEPARATOR = '@@adbqr@@'
// Several commands in one round trip, returned as one string per command.
export async function batch(serial, commands, options) {
  const r = await shell(serial, commands.join(`; echo ${SEPARATOR}; `), options)
  if (!r.ok && !r.out.includes(SEPARATOR)) throw failure(r, serial)
  return r.out.split(SEPARATOR).map((part) => part.trim())
}

export function failure(r, serial) {
  if (r.missing) return new HttpError(500, 'adb was not found. Install Android platform-tools and add it to PATH.')
  if (r.timedOut) return new HttpError(504, 'The device took too long to respond.')
  const detail = String(r.out).split(/\r?\n/).filter(Boolean).slice(0, 4).join('\n') || 'The command failed.'
  const { message, permission } = describe(String(r.out), detail)
  return new HttpError(502, message, permission && { kind: permission, serial })
}

// pm and am often exit 0 even when they fail, so the output is checked as well.
const FAILED = /^(error\b|failure\b|failed\b|exception occurred)|^java\.[\w.]+Exception|SecurityException/im

// For commands that change something: throws when the command did not work.
export async function run(serial, command, options) {
  const r = await shell(serial, command, options)
  if (!r.ok || FAILED.test(r.out)) throw failure(r, serial)
  return r.out
}

export async function runAdb(serial, args, options) {
  const r = await adb(['-s', serial, ...args], options)
  if (!r.ok || FAILED.test(r.out)) throw failure(r, serial)
  return r.out
}

const check = (ok, value, message) => {
  if (!ok) throw new HttpError(400, message)
  return value
}

export const needSerial = (v) => check(typeof v === 'string' && /^(?!-)[\w.:\-[\]() ]+$/.test(v), v, 'Select a device first.')
export const needPackage = (v) => check(typeof v === 'string' && /^[A-Za-z]\w*(\.\w+)*$/.test(v), v, 'Enter a valid package name.')
export const needPath = (v) => check(typeof v === 'string' && v.startsWith('/') && !/[\0\r\n]/.test(v), v, 'Enter an absolute path on the phone.')
export const needInt = (v, min, max, label) => {
  const n = Number(v)
  return check(v !== '' && v !== null && Number.isInteger(n) && n >= min && n <= max, n, `${label} must be a whole number from ${min} to ${max}.`)
}
export const need = check
