import { useEffect, useState, type KeyboardEvent } from "react"
import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Spinner } from "@/components/ui/spinner"
import type { MediaKind } from "@/lib/media"

const TEXT_LIMIT = 200_000

function NoPreview({ reason }: { reason: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>No preview</EmptyTitle>
        <EmptyDescription>{reason}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

// Reads only the start of the file.
function TextPreview({ src }: { src: string }) {
  const [text, setText] = useState<string>()
  useEffect(() => {
    const controller = new AbortController()
    fetch(src, { signal: controller.signal, headers: { Range: `bytes=0-${TEXT_LIMIT - 1}` } })
      .then(async (res) => {
        if (res.status === 416) return ""
        if (!res.ok) throw new Error((await res.json()).error)
        const total = Number(res.headers.get("content-range")?.split("/")[1] ?? 0)
        return (await res.text()) + (total > TEXT_LIMIT ? "\n\n[Only the first 200 KB are shown. Download to see the rest.]" : "")
      })
      .then(setText, (e: Error) => !controller.signal.aborted && setText(e.message))
    return () => controller.abort()
  }, [src])
  if (text === undefined) return <Spinner className="mx-auto" />
  return <pre className="max-h-[65vh] overflow-auto rounded-lg bg-muted p-3 font-mono text-xs break-words whitespace-pre-wrap">{text || "This file is empty."}</pre>
}

function Media({ name, src, kind }: { name: string; src: string; kind?: MediaKind }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const loaded = () => setState("ready")
  const failed = () => setState("failed")

  if (!kind) return <NoPreview reason="This type of file cannot be shown here. Download it to open it." />
  if (state === "failed") return <NoPreview reason="The browser cannot show this format. Download it to open it." />
  if (kind === "text") return <TextPreview src={src} />
  if (kind === "pdf") return <iframe src={src} title={name} className="h-[65vh] w-full rounded-lg border" />
  return (
    <div className="flex min-h-24 items-center justify-center">
      {state === "loading" && <Spinner className="absolute" />}
      {kind === "image" && <img src={src} alt={name} onLoad={loaded} onError={failed} className="max-h-[65vh] max-w-full rounded-lg object-contain" />}
      {kind === "video" && <video src={src} controls autoPlay playsInline onLoadedData={loaded} onError={failed} className="max-h-[65vh] w-full rounded-lg bg-black" />}
      {kind === "audio" && <audio src={src} controls autoPlay onLoadedData={loaded} onError={failed} className="w-full" />}
    </div>
  )
}

type Props = {
  name: string
  /** Where to stream it from. Not needed when there is no preview. */
  src: string
  kind?: MediaKind
  detail?: string
  onClose: () => void
  onDownload: () => void
  onPrevious?: () => void
  onNext?: () => void
}

/** Shows a file in the page. Nothing is saved until Download is pressed. */
export function PreviewDialog({ name, src, kind, detail, onClose, onDownload, onPrevious, onNext }: Props) {
  const keys = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("video, audio")) return // arrows seek there
    if (e.key === "ArrowLeft") onPrevious?.()
    if (e.key === "ArrowRight") onNext?.()
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[95vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-3xl" onKeyDown={keys}>
        <DialogHeader>
          <DialogTitle className="pr-8 break-all">{name}</DialogTitle>
          <DialogDescription>{detail ?? "Preview. Nothing is saved to this PC until you press Download."}</DialogDescription>
        </DialogHeader>
        <Media key={src} name={name} src={src} kind={kind} />
        <DialogFooter className="sm:justify-between">
          <div className="flex gap-2">
            {(onPrevious || onNext) && (
              <>
                <Button variant="outline" size="icon" aria-label="Previous file" disabled={!onPrevious} onClick={onPrevious}><ChevronLeftIcon /></Button>
                <Button variant="outline" size="icon" aria-label="Next file" disabled={!onNext} onClick={onNext}><ChevronRightIcon /></Button>
              </>
            )}
          </div>
          <Button onClick={onDownload}><DownloadIcon data-icon="inline-start" />Download</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
