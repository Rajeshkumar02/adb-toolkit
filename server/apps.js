// Installed applications: list, inspect, install, remove, permissions, APK extraction.
import path from 'node:path'
import { HttpError, batch, need, needPackage, needPath, needSerial, q, run, runAdb, shell, failure } from './adb.js'
import { saveBody, sendDownload, withTempDir } from './http.js'

const names = (text) => text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('package:')).map((l) => l.slice(8))

async function list({ query }) {
  const [third, system, disabled] = (await batch(needSerial(query.serial), ['pm list packages -3', 'pm list packages -s', 'pm list packages -d'], { timeout: 30000 })).map(names)
  const off = new Set(disabled)
  const apps = [
    ...third.map((name) => ({ name, system: false, disabled: off.has(name) })),
    ...system.map((name) => ({ name, system: true, disabled: off.has(name) })),
  ].sort((a, b) => a.name.localeCompare(b.name))
  return { ok: true, apps }
}

// The indented block that follows a heading in dumpsys output.
function section(lines, heading) {
  const start = lines.findIndex((l) => l.trim() === heading)
  if (start < 0) return []
  const indent = lines[start].search(/\S/)
  const out = []
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && line.search(/\S/) <= indent) break
    out.push(line.trim())
  }
  return out
}

async function details({ query }) {
  const serial = needSerial(query.serial)
  const pkg = needPackage(query.pkg)
  const [dump, paths, pid, launcher] = await batch(serial, [
    `dumpsys package ${q(pkg)}`,
    `pm path ${q(pkg)}`,
    `pidof ${q(pkg)}`,
    `cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${q(pkg)} | tail -n 1`,
  ], { timeout: 30000 })
  if (!paths) throw new HttpError(404, `${pkg} is not installed.`)
  const lines = dump.split(/\r?\n/)
  const get = (key) => dump.match(new RegExp(`\\b${key}=([^\\r\\n]*?)(?=\\s+\\w+=|\\r?$)`, 'm'))?.[1]?.trim() || null
  const component = new RegExp(`${pkg.replace(/\./g, '\\.')}/[\\w.$]+`, 'g')
  const components = (heading) => [...new Set(section(lines, heading).join('\n').match(component) || [])].sort()
  return {
    ok: true,
    name: pkg,
    version: get('versionName'),
    versionCode: get('versionCode'),
    minSdk: get('minSdk'),
    targetSdk: get('targetSdk'),
    installed: get('firstInstallTime'),
    updated: get('lastUpdateTime'),
    installer: get('installerPackageName'),
    dataDir: get('dataDir'),
    pids: pid ? pid.split(/\s+/) : [],
    launcher: launcher.includes('/') ? launcher : null,
    paths: names(paths),
    permissions: section(lines, 'runtime permissions:')
      .map((l) => l.match(/^([\w.]+): granted=(true|false)/))
      .filter(Boolean)
      .map(([, name, granted]) => ({ name, granted: granted === 'true' })),
    activities: components('Activity Resolver Table:'),
    services: components('Service Resolver Table:'),
    receivers: components('Receiver Resolver Table:'),
  }
}

async function appops({ query }) {
  const r = await shell(needSerial(query.serial), `appops get ${q(needPackage(query.pkg))}`)
  if (!r.ok) throw failure(r)
  return { ok: true, output: r.out }
}

async function action({ body }) {
  const serial = needSerial(body.serial)
  if (body.action === 'trimCaches') {
    await run(serial, 'pm trim-caches 999G', { timeout: 60000 })
    return { ok: true }
  }
  const pkg = needPackage(body.pkg)
  const name = q(pkg)
  switch (body.action) {
    case 'launch': {
      const out = await run(serial, `monkey -p ${name} -c android.intent.category.LAUNCHER 1`)
      if (/No activities found/i.test(out)) throw new HttpError(400, 'This app has no screen to launch.')
      break
    }
    case 'stop': await run(serial, `am force-stop ${name}`); break
    case 'clear': await run(serial, `pm clear ${name}`); break
    case 'clearCache': {
      // Older versions of pm skip the unknown flag and wipe ALL app data, so check first.
      const help = await shell(serial, 'pm help')
      if (!/\bclear\b[^\n]*--cache-only/.test(help.out)) throw new HttpError(400, 'This Android version cannot clear one app\'s cache from adb. Use "Trim all caches" instead.')
      await run(serial, `pm clear --cache-only ${name}`)
      break
    }
    case 'uninstall': await runAdb(serial, ['uninstall', pkg], { timeout: 60000 }); break
    case 'disable': await run(serial, `pm disable-user --user 0 ${name}`); break
    case 'enable': await run(serial, `pm enable ${name}`); break
    default: throw new HttpError(400, 'Unknown action.')
  }
  return { ok: true }
}

async function permission({ body }) {
  const permissionName = need(/^[A-Za-z][\w.]*$/.test(body.permission || ''), body.permission, 'Invalid permission.')
  await run(needSerial(body.serial), `pm ${body.grant ? 'grant' : 'revoke'} ${q(needPackage(body.pkg))} ${q(permissionName)}`)
  return { ok: true }
}

async function install({ req, query }) {
  const serial = needSerial(query.serial)
  need(/\.apk$/i.test(query.name || ''), query.name, 'Choose an .apk file.')
  await withTempDir(async (dir) => {
    const file = path.join(dir, 'upload.apk')
    await saveBody(req, file)
    const flags = [query.replace && '-r', query.downgrade && '-d', query.grant && '-g'].filter(Boolean)
    await runAdb(serial, ['install', ...flags, file], { timeout: 600000 })
  })
  return { ok: true }
}

async function apk({ query, res }) {
  const serial = needSerial(query.serial)
  const pkg = needPackage(query.pkg)
  const remote = needPath(query.path)
  need(remote.endsWith('.apk'), remote, 'Not an APK.')
  await withTempDir(async (dir) => {
    const file = path.join(dir, 'app.apk')
    await runAdb(serial, ['pull', remote, file], { timeout: 600000 })
    await sendDownload(res, file, `${pkg}-${path.posix.basename(remote)}`, 'application/vnd.android.package-archive')
  })
}

export const routes = {
  'GET /api/apps': list,
  'GET /api/apps/details': details,
  'GET /api/apps/appops': appops,
  'GET /api/apps/apk': apk,
  'POST /api/apps/action': action,
  'POST /api/apps/permission': permission,
  'POST /api/apps/install': install,
}
