// Turns raw "not allowed" output into something the page can act on.

// The phone's owner can fix these, so the page asks them to and offers a retry.
const ASK = [
  ['unauthorized', /device unauthorized|device still authorizing/i],
  ['security-settings', /INJECT_EVENTS|WRITE_(SECURE_)?SETTINGS|(GRANT|REVOKE)_RUNTIME_PERMISSIONS|CLEAR_APP_USER_DATA|CHANGE_COMPONENT_ENABLED_STATE|FORCE_STOP_PACKAGES/],
  ['install', /INSTALL_FAILED_USER_RESTRICTED|INSTALL_FAILED_ABORTED/],
]

// Android never grants these to adb, so say why instead of offering a retry.
const EXPLAIN = [
  [/not exported from uid|Permission Denial: starting/i, 'This component is private to its app, so adb is not allowed to start it.'],
  [/protected package|Shell cannot change component state/i, 'Android protects this app, so adb cannot disable it.'],
  [/Permission denied|EACCES|Read-only file system/i, 'Android blocks access here. Only a rooted phone can allow it.'],
]

export function describe(text, detail) {
  const ask = ASK.find(([, pattern]) => pattern.test(text))
  if (ask) return { message: detail, permission: ask[0] }
  const explain = EXPLAIN.find(([pattern]) => pattern.test(text))
  return { message: explain ? `${explain[1]}\n${detail.split('\n')[0]}` : detail }
}
