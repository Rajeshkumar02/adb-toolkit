export type Device = {
  serial: string
  state: string
  wifi: boolean
  model?: string
  brand?: string
  android?: string
  battery?: number | null
  /** Other adb names for the same phone. */
  aliases?: string[]
}

export type Status = {
  adb: boolean
  mdns: boolean
  qr: "idle" | "waiting" | "pairing" | "paired" | "manual" | "done" | "failed"
  log: string[]
  devices: Device[]
  saved: { host: string; at: number }[]
}
