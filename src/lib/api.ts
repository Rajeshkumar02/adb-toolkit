import { toast } from "sonner"

export type Params = Record<string, string | number | boolean | undefined>

/** Set by the server when the phone refused an action that its owner can allow. */
export type Permission = { kind: "security-settings" | "install" | "unauthorized"; serial?: string }

export class ApiError extends Error {
  permission?: Permission
  constructor(message: string, permission?: Permission) {
    super(message)
    this.permission = permission
  }
}

// The server refuses POSTs without this header, which other websites cannot send.
const HEADERS = { "X-Adb-Toolkit": "1" }

export function url(path: string, params: Params = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== false) query.set(key, value === true ? "1" : String(value))
  }
  return `/api/${path}${query.size ? `?${query}` : ""}`
}

export async function parse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => null)
  if (!res.ok || !data || data.ok === false) throw new ApiError(data?.error || `Request failed (${res.status}).`, data?.permission)
  return data as T
}

export const getUrl = <T>(target: string, signal?: AbortSignal) => fetch(target, { signal }).then((r) => parse<T>(r))

export const get = <T>(path: string, params?: Params, signal?: AbortSignal) => getUrl<T>(url(path, params), signal)

export const post = <T = { ok: boolean }>(path: string, body: object = {}, signal?: AbortSignal) =>
  fetch(url(path), {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  }).then((r) => parse<T>(r))

export const upload = (path: string, params: Params, file: File) =>
  fetch(url(path, params), { method: "POST", headers: HEADERS, body: file }).then((r) => parse<{ ok: boolean }>(r))

export function saveBlob(blob: Blob, name: string) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

// Fetch first, so a failure becomes a message instead of a broken file.
export const download = (path: string, params: Params, name: string) =>
  act(async () => {
    const res = await fetch(url(path, params))
    if (!res.ok) await parse(res)
    saveBlob(await res.blob(), name)
    return true
  }, `Saved ${name}`, `Preparing ${name}...`)

type AskPermission = (permission: Permission, detail: string) => Promise<boolean>
let askPermission: AskPermission = async () => false

/** The permission dialog registers itself here. */
export function setPermissionHandler(handler: AskPermission) {
  askPermission = handler
  return () => { askPermission = async () => false }
}

/**
 * Runs a request and reports the outcome as a toast. When the phone refuses permission,
 * asks the user to allow it and tries again. Resolves to undefined on failure.
 */
export async function act<T>(task: () => Promise<T>, success?: string, loading?: string): Promise<T | undefined> {
  for (;;) {
    const id = loading ? toast.loading(loading) : undefined
    try {
      const result = await task()
      if (success) toast.success(success, { id })
      else if (id !== undefined) toast.dismiss(id)
      return result
    } catch (e) {
      const error = e as ApiError
      if (!error.permission) {
        toast.error(error.message, { id })
        return undefined
      }
      if (id !== undefined) toast.dismiss(id)
      if (!(await askPermission(error.permission, error.message))) return undefined
    }
  }
}
