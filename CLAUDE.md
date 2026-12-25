# CLAUDE.md

ADB Toolkit: a local web app that drives Android phones through `adb`. A dependency-light Node server (`server.js`, `server/`) serves a React 19 + Vite + Tailwind v4 + shadcn/ui frontend (`src/`).

## Commands

```sh
npm start        # serve the built app at http://127.0.0.1:5177
npm run build    # tsc --noEmit && vite build (this is the lint and type check)
npm test         # end-to-end server tests against the pretend phone (port 5199)
npm run demo     # run the app with the pretend phone, no device needed
npm run server   # API only; pair with `npm run dev` for hot reload
```

`server.js` serves `dist/`, so rebuild after changing anything in `src/`. Restart the server after changing anything in `server/`.

## Layout

- `server.js`: routing, origin checks, static files. Each `server/*.js` module exports a `routes` object keyed by `"METHOD /api/path"`.
- A route handler returns an object (sent as JSON) or writes to `res` itself and returns nothing. POST bodies are parsed for it unless the route is listed in `RAW_BODY`.
- `server/adb.js`: the only place that runs `adb`. Use its helpers and validators.
- `server/permissions.js`: turns "not allowed" output into a request the UI can act on.
- `src/pages/`: one file per page, registered in `src/App.tsx`. Navigation is by URL hash.
- `src/lib/api.ts`: all requests. `src/lib/live.ts`: the live view player (WebCodecs).

## Rules that must hold

The server can wipe a phone, so:

- Keep it bound to `127.0.0.1`, keep the `trusted()` checks, and send the `X-Adb-Toolkit` header on every POST (`src/lib/api.ts` does).
- `adb shell` runs its command line in a shell on the phone. Quote every value with `q()` and validate it with `needSerial`, `needPackage`, `needPath` or `needInt`.
- Never let a phone file run script in the app's origin. A new preview type goes in the `PREVIEW` map in `server/files.js`; HTML and SVG stay `text/plain`.
- Previews stream from the phone without touching the PC's disk. Only the Download button saves.
- Destructive actions go through the `Confirm` component. Keep the protected folder list.
- Commands that change something use `run()` or `runAdb()`, which detect failures that exit 0.

## Conventions

- Run requests from the UI through `act()`. It shows the toast, and when the phone refuses permission it opens the dialog and retries.
- Use shadcn/ui components from `src/components/ui` before writing markup; add missing ones with `npx shadcn@latest add`. Base is `radix`, icons are `lucide`.
- `FieldGroup` and `Field` for forms, `ToggleGroup` for small option sets, `gap-*` rather than `space-*`, `data-icon` on button icons, semantic colors only.
- TypeScript is strict and unused locals fail the build.
- Guide drawings in `docs/images/guides/` are used by both the app and the website.

## Testing

`test/fake-adb.mjs` is preloaded with `node --import` and replaces `child_process`, including a small scrcpy protocol server. When you add an `adb` command, teach the fake to answer it and add a check to `test/api.test.mjs`.

The fake cannot show how a real phone behaves. Vendors differ: for example, some phones have no `screenrecord` binary, and Oppo and Xiaomi block input and settings until a developer option is turned on.

## Live view

- The protocol changes between scrcpy releases. `VERSION` and `SHA256` in `server/live.js` change together, and the framing in `server/live.js` and `src/lib/live.ts` needs checking against the new release.
- The component is downloaded at run time into `vendor/`. Do not commit it.

## Website

`docs/` is the website at <https://rajeshkumar02.github.io/adb-toolkit/>, published from the `gh-pages` branch. After committing a change to `docs/`, run `git subtree push --prefix docs origin gh-pages`.

- `index.html` is the landing page and `manual.html` the user guide. Both use `site.css` and `site.js`.
- The guide describes the UI in words and places numbered markers on the screenshots by percentage. When a page changes, update its text, retake the screenshot (1360 × 860) and move the markers.
- The logo is `images/logo.svg`; `images/apple-touch-icon.png` is the same drawing at 180 × 180.

## Do not commit

`dist/`, `vendor/`, `saved-devices.json` (holds the user's phone addresses).
