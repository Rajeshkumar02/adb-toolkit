// Screenshots, touch and key input, and the notification shade.
import { HttpError, adb, need, needInt, needSerial, q, run } from './adb.js'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])

async function screenshot({ query, res }) {
  const serial = needSerial(query.serial)
  const r = await adb(['-s', serial, 'exec-out', 'screencap', '-p'], { binary: true, timeout: 20000 })
  // Phones with several displays print a warning before the image.
  const start = r.ok ? r.out.indexOf(PNG) : -1
  if (start < 0) throw new HttpError(502, 'Could not capture the screen.')
  const headers = { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }
  if (!query.inline) headers['Content-Disposition'] = `attachment; filename="screenshot-${Date.now()}.png"`
  res.writeHead(200, headers)
  res.end(r.out.subarray(start))
}

async function input({ body }) {
  const serial = needSerial(body.serial)
  const xy = (v, label) => needInt(v, 0, 20000, label)
  if (body.type === 'tap') {
    await run(serial, `input tap ${xy(body.x, 'X')} ${xy(body.y, 'Y')}`)
  } else if (body.type === 'swipe') {
    const duration = needInt(body.duration ?? 300, 1, 10000, 'Duration')
    await run(serial, `input swipe ${xy(body.x1, 'X1')} ${xy(body.y1, 'Y1')} ${xy(body.x2, 'X2')} ${xy(body.y2, 'Y2')} ${duration}`, { timeout: 20000 })
  } else if (body.type === 'text') {
    const text = need(typeof body.text === 'string' && /^[\x20-\x7e]{1,1000}$/.test(body.text), body.text, 'adb can only type plain English letters, digits and symbols (up to 1000).')
    await run(serial, `input text ${q(text.replace(/ /g, '%s'))}`, { timeout: 30000 })
  } else if (body.type === 'key') {
    await run(serial, `input keyevent ${needInt(body.code, 0, 400, 'Key code')}`)
  } else {
    throw new HttpError(400, 'Unknown input.')
  }
  return { ok: true }
}

const SHADE = { notifications: 'expand-notifications', quick: 'expand-settings', collapse: 'collapse' }

async function shade({ body }) {
  need(Object.hasOwn(SHADE, body.which), body.which, 'Unknown panel.')
  await run(needSerial(body.serial), `cmd statusbar ${SHADE[body.which]}`)
  return { ok: true }
}

export const routes = {
  'GET /api/shot': screenshot,
  'POST /api/screen/input': input,
  'POST /api/screen/shade': shade,
}
