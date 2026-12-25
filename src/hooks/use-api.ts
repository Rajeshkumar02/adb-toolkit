import { useCallback, useEffect, useState } from "react"
import { getUrl, url, type Params } from "@/lib/api"

type State<T> = { key: string; data?: T; error?: string; loading: boolean }

/** GET with loading and error state. Pass null as the path to skip the request. */
export function useApi<T>(path: string | null, params?: Params) {
  const key = path ? url(path, params) : null
  const [state, setState] = useState<State<T>>()
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    // Keep showing the old data while the same request reloads.
    setState((s) => ({ key, data: s?.key === key ? s.data : undefined, loading: true }))
    getUrl<T>(key, controller.signal).then(
      (data) => setState({ key, data, loading: false }),
      (e: Error) => {
        if (!controller.signal.aborted) setState((s) => ({ key, data: s?.data, error: e.message, loading: false }))
      },
    )
    return () => controller.abort()
  }, [key, tick])

  const current = state?.key === key ? state : undefined
  return {
    data: current?.data,
    error: current?.error,
    loading: Boolean(key) && (current?.loading ?? true),
    reload: useCallback(() => setTick((t) => t + 1), []),
  }
}
