import { useEffect, useState } from "react"
import { get } from "@/lib/api"
import type { Status } from "@/lib/types"

export function useStatus(interval = 1500) {
  const [status, setStatus] = useState<Status>()
  const [offline, setOffline] = useState(false)

  useEffect(() => {
    let timer: number
    let stopped = false
    // One request at a time, so a slow adb cannot pile them up.
    const tick = async () => {
      try {
        const next = await get<Status>("status")
        if (!stopped) { setStatus(next); setOffline(false) }
      } catch {
        if (!stopped) setOffline(true)
      }
      if (!stopped) timer = window.setTimeout(tick, interval)
    }
    tick()
    return () => { stopped = true; clearTimeout(timer) }
  }, [interval])

  return { status, offline }
}
