// Intents, launch timing, port forwarding and simple automation scripts.
import { HttpError, adb, need, needInt, needPackage, needSerial, q, run, runAdb, failure } from './adb.js'

const needComponent = (v) => need(typeof v === 'string' && /^[A-Za-z]\w*(\.\w+)*\/[\w.$]+$/.test(v), v, 'Component must look like com.example/.MainActivity')

function extras(text = '') {
  return String(text).split(/\r?\n/).filter((l) => l.trim()).map((line) => {
    const at = line.indexOf('=')
    need(at > 0, line, `Extras must be key=value. Got: ${line}`)
    return ` --es ${q(line.slice(0, at).trim())} ${q(line.slice(at + 1))}`
  }).join('')
}

async function intent({ body }) {
  const serial = needSerial(body.serial)
  let command
  if (body.kind === 'activity') {
    command = `am start -n ${q(needComponent(body.component))}`
  } else if (body.kind === 'service') {
    command = `am startservice -n ${q(needComponent(body.component))}`
  } else if (body.kind === 'deeplink') {
    const url = need(typeof body.url === 'string' && /^[a-z][\w+.-]*:\S+$/i.test(body.url), body.url, 'Enter a link such as https://example.com or myapp://page')
    command = `am start -W -a android.intent.action.VIEW -d ${q(url)}`
    if (body.pkg) command += ` ${q(needPackage(body.pkg))}`
  } else if (body.kind === 'broadcast') {
    command = `am broadcast -a ${q(need(/^[\w.]+$/.test(body.action || ''), body.action, 'Enter a broadcast action.'))}`
    if (body.component) command += ` -n ${q(needComponent(body.component))}`
  } else {
    throw new HttpError(400, 'Unknown intent type.')
  }
  command += extras(body.extras)
  return { ok: true, command, output: await run(serial, command, { timeout: 30000 }) }
}

async function launchTime({ body }) {
  const serial = needSerial(body.serial)
  const pkg = needPackage(body.pkg)
  const count = needInt(body.runs ?? 3, 1, 10, 'Runs')
  const resolved = await run(serial, `cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${q(pkg)} | tail -n 1`)
  need(resolved.includes('/'), resolved, `${pkg} has no screen to launch.`)
  const times = []
  for (let i = 0; i < count; i++) {
    const out = await run(serial, `am force-stop ${q(pkg)} && am start -W -n ${q(resolved.trim())}`, { timeout: 30000 })
    const time = Number(out.match(/TotalTime: (\d+)/)?.[1])
    if (!time) throw new HttpError(502, out)
    times.push(time)
  }
  return { ok: true, component: resolved.trim(), times, average: Math.round(times.reduce((a, b) => a + b, 0) / times.length) }
}

const pairs = (text) => text.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 3)
const port = (spec) => spec.replace(/^tcp:/, '')

async function ports({ query }) {
  const serial = needSerial(query.serial)
  const [forward, reverse] = await Promise.all([adb(['forward', '--list']), adb(['-s', serial, 'reverse', '--list'])])
  if (!forward.ok) throw failure(forward)
  return {
    ok: true,
    // forward lines are "<serial> <computer> <device>", reverse lines are "<transport> <device> <computer>".
    forward: pairs(forward.out).filter((p) => p.slice(0, -2).join(' ') === serial).map((p) => ({ computer: port(p.at(-2)), device: port(p.at(-1)) })),
    reverse: pairs(reverse.out).map((p) => ({ device: port(p.at(-2)), computer: port(p.at(-1)) })),
  }
}

async function setPort({ body, serverPort }) {
  const serial = needSerial(body.serial)
  const direction = need(['forward', 'reverse'].includes(body.direction), body.direction, 'Unknown direction.')
  if (body.remove) {
    const side = direction === 'forward' ? body.computer : body.device
    await runAdb(serial, [direction, '--remove', `tcp:${needInt(side, 1, 65535, 'Port')}`])
    return { ok: true }
  }
  const computer = needInt(body.computer, 1, 65535, 'Computer port')
  const device = needInt(body.device, 1, 65535, 'Phone port')
  // Reversing onto this server would let any app on the phone control adb.
  need(direction === 'forward' || computer !== serverPort, computer, `Port ${serverPort} belongs to this app and cannot be shared with the phone.`)
  const ends = direction === 'forward' ? [computer, device] : [device, computer]
  await runAdb(serial, [direction, ...ends.map((p) => `tcp:${p}`)])
  return { ok: true }
}

// ---------- automation ----------
const KEYS = { home: 3, back: 4, up: 19, down: 20, left: 21, right: 22, volup: 24, voldown: 25, power: 26, tab: 61, enter: 66, delete: 67, menu: 82, recents: 187, sleep: 223, wake: 224 }
const MAX_STEPS = 200

function parseStep(line, number) {
  const [verb, ...args] = line.split(/\s+/)
  const fail = (why) => { throw new HttpError(400, `Line ${number}: ${why}`) }
  const ints = (count) => {
    if (args.length !== count || !args.every((a) => /^\d+$/.test(a))) fail(`"${verb}" needs ${count} number(s).`)
    return args.map(Number)
  }
  switch (verb.toLowerCase()) {
    case 'tap': return { command: `input tap ${ints(2).join(' ')}` }
    case 'swipe': return { command: `input swipe ${ints(args.length === 5 ? 5 : 4).join(' ')}` }
    case 'text': {
      const text = line.slice(line.indexOf(args[0] ?? ''))
      if (!args.length || !/^[\x20-\x7e]+$/.test(text)) fail('"text" needs plain English characters.')
      return { command: `input text ${q(text.replace(/ /g, '%s'))}` }
    }
    case 'key': {
      const code = KEYS[args[0]?.toLowerCase()] ?? (/^\d+$/.test(args[0]) ? Number(args[0]) : null)
      if (args.length !== 1 || code === null) fail(`"key" needs a code or one of: ${Object.keys(KEYS).join(', ')}.`)
      return { command: `input keyevent ${code}` }
    }
    case 'wait': {
      const [ms] = ints(1)
      if (ms > 60000) fail('the longest wait is 60000 ms.')
      return { wait: ms }
    }
    case 'launch': return { command: `monkey -p ${q(needPackage(args[0]))} -c android.intent.category.LAUNCHER 1` }
    case 'stop': return { command: `am force-stop ${q(needPackage(args[0]))}` }
    default: return fail(`unknown step "${verb}".`)
  }
}

async function automate({ body, res }) {
  const serial = needSerial(body.serial)
  const repeat = needInt(body.repeat ?? 1, 1, 100, 'Repeat')
  const steps = String(body.script || '').split(/\r?\n/)
    .map((text, i) => ({ text: text.trim(), number: i + 1 }))
    .filter((l) => l.text && !l.text.startsWith('#'))
    .map((l) => ({ ...l, ...parseStep(l.text, l.number) }))
  need(steps.length && steps.length <= MAX_STEPS, steps, `Write between 1 and ${MAX_STEPS} steps.`)

  let cancelled = false
  res.on('close', () => (cancelled = true))
  let completed = 0
  for (let round = 0; round < repeat && !cancelled; round++) {
    for (const step of steps) {
      if (cancelled) break
      if (step.wait !== undefined) await new Promise((resolve) => setTimeout(resolve, step.wait))
      else {
        try {
          await run(serial, step.command, { timeout: 30000 })
        } catch (e) {
          throw new HttpError(502, `Round ${round + 1}, line ${step.number} (${step.text}): ${e.message}`, e.permission)
        }
      }
      completed++
    }
  }
  return { ok: true, completed }
}

export const routes = {
  'POST /api/dev/intent': intent,
  'POST /api/dev/launch-time': launchTime,
  'GET /api/dev/ports': ports,
  'POST /api/dev/ports': setPort,
  'POST /api/dev/automate': automate,
}
