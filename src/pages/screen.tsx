import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeftIcon, CircleIcon, CornerDownLeftIcon, DeleteIcon, DownloadIcon, LockIcon, PowerIcon, SendIcon, SquareIcon, SunIcon, Volume1Icon, Volume2Icon } from "lucide-react"
import { ActionButton, ErrorAlert, RefreshButton } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { act, download, post, url } from "@/lib/api"
import { useGesture } from "@/lib/gesture"

const KEYS = [
  { label: "Back", code: 4, icon: ArrowLeftIcon },
  { label: "Home", code: 3, icon: CircleIcon },
  { label: "Recents", code: 187, icon: SquareIcon },
  { label: "Enter", code: 66, icon: CornerDownLeftIcon },
  { label: "Delete", code: 67, icon: DeleteIcon },
  { label: "Volume up", code: 24, icon: Volume2Icon },
  { label: "Volume down", code: 25, icon: Volume1Icon },
  { label: "Wake", code: 224, icon: SunIcon },
  { label: "Lock", code: 223, icon: LockIcon },
  { label: "Power", code: 26, icon: PowerIcon },
]

function useScreen(serial: string) {
  const [image, setImage] = useState<string>()
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const busy = useRef(false)
  const current = useRef<string>(undefined)

  const capture = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    setLoading(true)
    try {
      const res = await fetch(url("shot", { serial, inline: true }))
      if (!res.ok) throw new Error((await res.json()).error)
      const next = URL.createObjectURL(await res.blob())
      if (current.current) URL.revokeObjectURL(current.current)
      current.current = next
      setImage(next)
      setError(undefined)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      busy.current = false
      setLoading(false)
    }
  }, [serial])

  useEffect(() => { capture() }, [capture])
  useEffect(() => () => { if (current.current) URL.revokeObjectURL(current.current) }, [])

  return { image, error, loading, capture }
}

export function ScreenPage({ serial }: { serial: string }) {
  const { image, error, loading, capture } = useScreen(serial)
  const [text, setText] = useState("")

  // The phone needs a moment to redraw before the next picture.
  const input = async (body: object) => {
    const ok = await act(() => post("screen/input", { serial, ...body }))
    if (ok) setTimeout(capture, 350)
    return ok
  }

  const gesture = useGesture((element) => {
    const picture = element as HTMLImageElement
    return [picture.naturalWidth, picture.naturalHeight]
  }, input)

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <div className="flex flex-col items-center gap-3">
        <div className="flex w-full items-center justify-between gap-2">
          <Button variant="link" asChild><a href="#/live">Video and sound: Live view</a></Button>
          <div className="flex gap-2">
            <Button variant="outline" size="icon" aria-label="Save screenshot" onClick={() => download("shot", { serial }, `screenshot-${Date.now()}.png`)}>
              <DownloadIcon />
            </Button>
            <RefreshButton loading={loading} onClick={capture} />
          </div>
        </div>
        <ErrorAlert message={error} />
        {image ? (
          <img
            src={image}
            alt="Phone screen. Click to tap, drag to swipe, hold to long press."
            draggable={false}
            className="max-h-[75vh] w-auto max-w-full cursor-crosshair touch-none rounded-2xl border select-none motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-300"
            {...gesture}
          />
        ) : (
          !error && <Skeleton className="aspect-[9/19] w-full rounded-2xl" />
        )}
        <p className="text-muted-foreground">Click to tap, drag to swipe, hold to long press.</p>
      </div>

      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader><CardTitle>Buttons</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {KEYS.map(({ label, code, icon: Icon }) => (
              <Button key={label} variant="outline" onClick={() => input({ type: "key", code })}>
                <Icon data-icon="inline-start" />{label}
              </Button>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Type and navigate</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3">
            <form onSubmit={async (e) => { e.preventDefault(); if (text && (await input({ type: "text", text }))) setText("") }}>
              <InputGroup>
                <InputGroupInput aria-label="Text to type on the phone" placeholder="Type into the focused field on the phone" value={text} onChange={(e) => setText(e.target.value)} />
                <InputGroupAddon align="inline-end">
                  <InputGroupButton type="submit" size="icon-xs" aria-label="Send text"><SendIcon /></InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </form>
            <div className="flex flex-wrap gap-2">
              {([["notifications", "Notifications"], ["quick", "Quick settings"], ["collapse", "Close panel"]] as const).map(([which, label]) => (
                <ActionButton key={which} variant="outline" onClick={async () => { if (await act(() => post("screen/shade", { serial, which }))) setTimeout(capture, 500) }}>
                  {label}
                </ActionButton>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
