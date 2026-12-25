import { useEffect, useRef, useState } from "react"
import { DownloadIcon, EraserIcon, PlayIcon, SquareIcon, Trash2Icon } from "lucide-react"
import { Confirm, ErrorAlert, PackageOptions } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { act, download, post, saveBlob, url } from "@/lib/api"
import { cn } from "cn"

type Line = { id: number; text: string; level: number }

const LEVELS = ["V", "D", "I", "W", "E", "F"]
const KEEP = 5000
const SHOW = 1500
const PRESETS = [
  { label: "Crashes", text: "FATAL EXCEPTION|AndroidRuntime|Fatal signal" },
  { label: "ANRs", text: "ANR in|Input dispatching timed out" },
  { label: "React Native", text: "ReactNative|ReactNativeJS" },
]

// threadtime format: "07-01 12:00:00.000  1234  5678 E Tag: message"
const levelOf = (text: string) => LEVELS.indexOf(text.match(/^\d\d-\d\d \S+\s+\d+\s+\d+ ([VDIWEF]) /)?.[1] ?? "")

export function LogsPage({ serial }: { serial: string }) {
  const [running, setRunning] = useState(false)
  const [buffer, setBuffer] = useState("main")
  const [pkg, setPkg] = useState("")
  const [minimum, setMinimum] = useState("0")
  const [search, setSearch] = useState("")
  const [follow, setFollow] = useState(true)
  const [lines, setLines] = useState<Line[]>([])
  const [notice, setNotice] = useState<string>()
  const view = useRef<HTMLDivElement>(null)
  const nextId = useRef(0)

  // The package is read only when the log starts, so typing does not restart the stream.
  const [filterPkg, setFilterPkg] = useState("")

  useEffect(() => {
    if (!running) return
    const source = new EventSource(url("logcat/stream", { serial, buffer, pkg: filterPkg }))
    source.addEventListener("lines", (e) => {
      const incoming = (JSON.parse(e.data) as string[]).map((text) => ({ id: nextId.current++, text, level: levelOf(text) }))
      setLines((old) => old.concat(incoming).slice(-KEEP))
    })
    source.addEventListener("stopped", (e) => {
      setNotice(JSON.parse(e.data))
      setRunning(false)
      source.close()
    })
    source.onerror = () => {
      setNotice("Lost the connection to the log stream.")
      setRunning(false)
      source.close()
    }
    return () => source.close()
  }, [running, serial, buffer, filterPkg])

  const start = () => {
    setLines([])
    setNotice(undefined)
    setFilterPkg(pkg.trim())
    setRunning(true)
  }

  // "a|b" matches either word.
  const needles = search.toLowerCase().split("|").filter(Boolean)
  const threshold = Number(minimum)
  const shown = lines
    .filter((l) => (threshold === 0 || l.level >= threshold) && (!needles.length || needles.some((n) => l.text.toLowerCase().includes(n))))
    .slice(-SHOW)

  useEffect(() => {
    if (follow && view.current) view.current.scrollTop = view.current.scrollHeight
  }, [lines, follow, search, minimum])

  return (
    <div className="flex flex-col gap-3">
      <PackageOptions serial={serial} />
      <div className="flex flex-wrap gap-2">
        {running ? (
          <Button variant="outline" onClick={() => setRunning(false)}><SquareIcon data-icon="inline-start" />Stop</Button>
        ) : (
          <Button onClick={start}><PlayIcon data-icon="inline-start" />Start</Button>
        )}
        <Select value={buffer} onValueChange={(v) => { setLines([]); setBuffer(v) }}>
          <SelectTrigger aria-label="Log buffer"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="main">Main log</SelectItem>
              <SelectItem value="crash">Crash log</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Input className="sm:max-w-64" list="packages" placeholder="One app only (package)" value={pkg} disabled={running} onChange={(e) => setPkg(e.target.value)} />
        <ToggleGroup type="single" variant="outline" spacing={0} value={minimum} onValueChange={(v) => v && setMinimum(v)} aria-label="Lowest level shown">
          {LEVELS.map((level, i) => <ToggleGroupItem key={level} value={String(i)}>{level}</ToggleGroupItem>)}
        </ToggleGroup>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input className="grow basis-full sm:basis-48" placeholder="Search. Use | between alternatives." value={search} onChange={(e) => setSearch(e.target.value)} />
        {PRESETS.map((p) => (
          <Button key={p.label} size="sm" variant={search === p.text ? "secondary" : "ghost"} onClick={() => setSearch(search === p.text ? "" : p.text)}>
            {p.label}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Field orientation="horizontal" className="w-auto">
          <Switch id="follow" checked={follow} onCheckedChange={setFollow} />
          <FieldLabel htmlFor="follow">Follow newest</FieldLabel>
        </Field>
        <Badge variant="secondary">{shown.length} of {lines.length} lines</Badge>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setLines([])}><EraserIcon data-icon="inline-start" />Clear view</Button>
          <Button size="sm" variant="outline" disabled={!shown.length} onClick={() => saveBlob(new Blob([shown.map((l) => l.text).join("\n")], { type: "text/plain" }), "logcat-filtered.txt")}>
            <DownloadIcon data-icon="inline-start" />Save view
          </Button>
          <Button size="sm" variant="outline" onClick={() => download("logcat/dump", { serial, buffer }, "logcat.txt")}>
            <DownloadIcon data-icon="inline-start" />Full dump
          </Button>
          <Confirm
            trigger={<Button size="sm" variant="destructive"><Trash2Icon data-icon="inline-start" />Clear phone log</Button>}
            title="Clear the log on the phone?"
            description="All logcat buffers are erased, including past crashes."
            action="Clear log"
            onConfirm={async () => { if (await act(() => post("logcat/clear", { serial }), "Log cleared")) setLines([]) }}
          />
        </div>
      </div>

      <ErrorAlert message={notice} />
      <div ref={view} className="h-[60vh] overflow-auto rounded-lg bg-muted p-3 font-mono text-xs">
        {shown.length === 0 && <span className="text-muted-foreground">{running ? "Waiting for matching lines..." : "Press Start to read the log."}</span>}
        {shown.map((l) => (
          <div
            key={l.id}
            className={cn("break-all whitespace-pre-wrap", l.level >= 4 && "text-destructive", l.level === 3 && "font-semibold", l.level >= 0 && l.level < 2 && "text-muted-foreground")}
          >
            {l.text}
          </div>
        ))}
      </div>
    </div>
  )
}
