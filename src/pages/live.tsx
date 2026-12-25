import { useEffect, useRef, useState } from "react"
import { ArrowLeftIcon, CameraIcon, CircleIcon, DownloadIcon, MaximizeIcon, PlayIcon, RotateCwIcon, SquareIcon, Volume1Icon, Volume2Icon, VideoIcon } from "lucide-react"
import { ActionButton, ErrorAlert } from "@/components/common"
import { PreviewDialog } from "@/components/preview-dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { useApi } from "@/hooks/use-api"
import { act, parse, post, saveBlob, url } from "@/lib/api"
import { useGesture } from "@/lib/gesture"
import { LivePlayer, liveSupported } from "@/lib/live"

const KEYS = [
  { label: "Back", code: 4, icon: ArrowLeftIcon },
  { label: "Home", code: 3, icon: CircleIcon },
  { label: "Recents", code: 187, icon: SquareIcon },
  { label: "Volume up", code: 24, icon: Volume2Icon },
  { label: "Volume down", code: 25, icon: Volume1Icon },
]

type Capture = { name: string; blob: Blob; url: string; kind: "image" | "video" }
type State = "stopped" | "starting" | "playing"

function Viewer({ serial }: { serial: string }) {
  const [state, setState] = useState<State>("stopped")
  const [quality, setQuality] = useState("medium")
  const [sound, setSound] = useState(true)
  const [muted, setMuted] = useState(false)
  const [control, setControl] = useState(true)
  const [recording, setRecording] = useState(false)
  const [notice, setNotice] = useState<string>()
  const [stats, setStats] = useState({ width: 0, height: 0, fps: 0, frames: 0 })
  const [capture, setCapture] = useState<Capture>()

  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const player = useRef<LivePlayer>(undefined)
  const abort = useRef<AbortController>(undefined)
  const recorder = useRef<MediaRecorder>(undefined)
  const frames = useRef(0)
  const display = useRef<[number, number]>([0, 0])

  const stop = () => {
    abort.current?.abort()
    abort.current = undefined
    if (recorder.current?.state === "recording") recorder.current.stop()
    player.current?.close()
    player.current = undefined
    setState("stopped")
  }

  // Leaving the page ends the stream.
  useEffect(() => stop, [])

  useEffect(() => { if (player.current) player.current.muted = muted }, [muted, state])

  useEffect(() => {
    if (state !== "playing") return
    let last = frames.current
    const timer = setInterval(() => {
      const total = frames.current
      setStats({ width: canvas.current?.width ?? 0, height: canvas.current?.height ?? 0, fps: total - last, frames: total })
      last = total
    }, 1000)
    return () => clearInterval(timer)
  }, [state])

  const start = async (options = { quality, sound }) => {
    stop()
    setNotice(undefined)
    setState("starting")
    frames.current = 0
    const controller = new AbortController()
    abort.current = controller
    // Created inside the click so the browser lets it play sound.
    const live = new LivePlayer({
      onFrame: (frame) => {
        const element = canvas.current
        if (!element) return
        if (element.width !== frame.displayWidth || element.height !== frame.displayHeight) {
          element.width = frame.displayWidth
          element.height = frame.displayHeight
        }
        element.getContext("2d")?.drawImage(frame, 0, 0)
        if (!frames.current++) setState("playing")
      },
      onNotice: setNotice,
    })
    live.muted = muted
    player.current = live

    const response = await act(async () => {
      const res = await fetch(url("live/stream", { serial, quality: options.quality, audio: options.sound }), { signal: controller.signal }).catch((e) => {
        if (controller.signal.aborted) return undefined
        throw e
      })
      if (res && !res.ok) await parse(res)
      return res
    })
    if (controller.signal.aborted) return
    if (!response?.body) return stop()

    const [width, height] = (response.headers.get("x-display-size") || "0x0").split("x").map(Number)
    display.current = [width, height]
    const reader = response.body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        live.feed(value)
      }
      setNotice("The live view ended. The phone may have locked or lost Wi-Fi.")
    } catch {
      if (controller.signal.aborted) return
      setNotice("Lost the connection to the live view.")
    }
    stop()
  }

  const input = (body: object) => act(() => post("screen/input", { serial, ...body }))

  // The video may be scaled down and rotated, so map to the phone's own pixels.
  const gesture = useGesture((element) => {
    const picture = element as HTMLCanvasElement
    const [a, b] = display.current
    if (!a) return [picture.width, picture.height]
    const [short, long] = [Math.min(a, b), Math.max(a, b)]
    return picture.width > picture.height ? [long, short] : [short, long]
  }, input)

  const snapshot = () => canvas.current?.toBlob((blob) => {
    if (blob) setCapture({ name: `screen-${Date.now()}.png`, blob, url: URL.createObjectURL(blob), kind: "image" })
  }, "image/png")

  const record = () => {
    if (recorder.current?.state === "recording") return recorder.current.stop()
    const stream = new MediaStream([...canvas.current!.captureStream(30).getVideoTracks(), ...(player.current?.audioTracks ?? [])])
    const type = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t))
    const chunks: Blob[] = []
    const media = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 })
    media.ondataavailable = (e) => chunks.push(e.data)
    media.onstop = () => {
      setRecording(false)
      const blob = new Blob(chunks, { type: "video/webm" })
      setCapture({ name: `recording-${Date.now()}.webm`, blob, url: URL.createObjectURL(blob), kind: "video" })
    }
    media.start(1000)
    recorder.current = media
    setRecording(true)
  }

  const closeCapture = () => {
    if (capture) URL.revokeObjectURL(capture.url)
    setCapture(undefined)
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
      <div className="flex min-w-0 flex-col gap-3">
        {notice && (
          <Alert>
            <AlertTitle>Live view</AlertTitle>
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}
        <div ref={stage} className="flex min-h-[45vh] items-center justify-center sm:min-h-[60vh] rounded-xl bg-muted p-2 fullscreen:rounded-none fullscreen:bg-black">
          {state === "stopped" && (
            <Button size="lg" onClick={() => start()}><PlayIcon data-icon="inline-start" />Start live view</Button>
          )}
          {state === "starting" && (
            <div className="flex items-center gap-2 text-muted-foreground"><Spinner />Starting. This can take up to 10 seconds.</div>
          )}
          <canvas
            ref={canvas}
            aria-label="Live phone screen"
            data-frames={stats.frames}
            className={state === "playing" ? `max-h-[75vh] max-w-full touch-none rounded-lg select-none in-fullscreen:max-h-screen ${control ? "cursor-crosshair" : ""}` : "hidden"}
            {...(control ? gesture : {})}
          />
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Playback</CardTitle>
            <CardDescription>
              {state === "playing" ? `${stats.width} × ${stats.height}, ${stats.fps} fps` : "Video and sound from the phone."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="quality">Quality</FieldLabel>
                <Select value={quality} onValueChange={(value) => { setQuality(value); if (state !== "stopped") start({ quality: value, sound }) }}>
                  <SelectTrigger id="quality" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="low">Low (slow Wi-Fi)</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                      <SelectItem value="high">High</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field orientation="horizontal">
                <FieldLabel htmlFor="sound">Send sound to this PC</FieldLabel>
                <Switch id="sound" checked={sound} onCheckedChange={(value) => { setSound(value); if (state !== "stopped") start({ quality, sound: value }) }} />
              </Field>
              <Field orientation="horizontal">
                <FieldLabel htmlFor="mute">Mute on this PC</FieldLabel>
                <Switch id="mute" checked={muted} onCheckedChange={setMuted} />
              </Field>
              <Field orientation="horizontal">
                <FieldLabel htmlFor="control">Control with the mouse</FieldLabel>
                <Switch id="control" checked={control} onCheckedChange={setControl} />
              </Field>
              <div className="flex flex-wrap gap-2">
                {state !== "stopped" && (
                  <>
                    <Button variant="outline" onClick={stop}><SquareIcon data-icon="inline-start" />Stop</Button>
                    <Button variant="outline" onClick={() => start()}><RotateCwIcon data-icon="inline-start" />Restart</Button>
                  </>
                )}
                <Button variant="outline" disabled={state !== "playing"} onClick={() => stage.current?.requestFullscreen()}>
                  <MaximizeIcon data-icon="inline-start" />Full screen
                </Button>
                <Button variant="outline" disabled={state !== "playing"} onClick={snapshot}><CameraIcon data-icon="inline-start" />Snapshot</Button>
                <Button variant={recording ? "destructive" : "outline"} disabled={state !== "playing"} onClick={record}>
                  <VideoIcon data-icon="inline-start" />{recording ? "Stop recording" : "Record"}
                </Button>
                {recording && <Badge variant="destructive" className="motion-safe:animate-pulse">Recording</Badge>}
              </div>
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Phone buttons</CardTitle>
            <CardDescription>Click the picture to tap, drag to swipe.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {KEYS.map(({ label, code, icon: Icon }) => (
              <Button key={label} variant="outline" size="sm" onClick={() => input({ type: "key", code })}>
                <Icon data-icon="inline-start" />{label}
              </Button>
            ))}
          </CardContent>
        </Card>
      </div>

      {capture && (
        <PreviewDialog
          name={capture.name}
          src={capture.url}
          kind={capture.kind}
          onClose={closeCapture}
          onDownload={() => saveBlob(capture.blob, capture.name)}
        />
      )}
    </div>
  )
}

export function LivePage({ serial }: { serial: string }) {
  const { data, error, reload } = useApi<{ ready: boolean; version: string }>("live")

  if (!liveSupported()) {
    return (
      <Alert variant="destructive">
        <AlertTitle>This browser cannot play the live view</AlertTitle>
        <AlertDescription>Open this page in a current version of Chrome or Edge. The Screen page works in any browser.</AlertDescription>
      </Alert>
    )
  }
  if (!data) return error ? <ErrorAlert message={error} /> : <Skeleton className="h-64" />
  if (!data.ready) {
    return (
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>One component is needed</CardTitle>
          <CardDescription>
            Live view uses the server part of scrcpy {data.version}, an open-source tool (Apache-2.0, under 1 MB). It is downloaded once from its
            official GitHub release, checked against a known checksum, and runs on your phone only while the live view is open.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionButton
            icon={<DownloadIcon data-icon="inline-start" />}
            onClick={async () => { if (await act(() => post("live/setup"), "Ready", "Downloading...")) reload() }}
          >
            Download and continue
          </ActionButton>
        </CardContent>
      </Card>
    )
  }
  return <Viewer serial={serial} />
}
