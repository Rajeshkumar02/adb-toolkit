import { useRef, useState } from "react"
import { PlayIcon, SendIcon, SquareIcon, XIcon } from "lucide-react"
import { ActionButton, ErrorAlert, Output, PackageOptions, RefreshButton } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useApi } from "@/hooks/use-api"
import { act, post } from "@/lib/api"

type TextFieldProps = { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; list?: string; hint?: string }

function TextField({ id, label, value, onChange, hint, ...props }: TextFieldProps) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  )
}

function Intents({ serial }: { serial: string }) {
  const [kind, setKind] = useState("deeplink")
  const [url, setUrl] = useState("https://example.com")
  const [pkg, setPkg] = useState("")
  const [component, setComponent] = useState("")
  const [action, setAction] = useState("")
  const [extras, setExtras] = useState("")
  const [result, setResult] = useState<{ command: string; output: string }>()

  const send = () => act(async () => {
    setResult(undefined)
    setResult(await post<{ ok: boolean; command: string; output: string }>("dev/intent", { serial, kind, url: url.trim(), pkg: pkg.trim(), component: component.trim(), action: action.trim(), extras }))
  })

  return (
    <FieldGroup>
      <ToggleGroup type="single" variant="outline" spacing={0} value={kind} onValueChange={(v) => v && setKind(v)}>
        <ToggleGroupItem value="deeplink">Deep link</ToggleGroupItem>
        <ToggleGroupItem value="activity">Activity</ToggleGroupItem>
        <ToggleGroupItem value="service">Service</ToggleGroupItem>
        <ToggleGroupItem value="broadcast">Broadcast</ToggleGroupItem>
      </ToggleGroup>
      {kind === "deeplink" && (
        <>
          <TextField id="url" label="Link" value={url} onChange={setUrl} placeholder="myapp://screen/42" />
          <TextField id="link-pkg" label="Open with package (optional)" value={pkg} onChange={setPkg} list="packages" />
        </>
      )}
      {kind === "broadcast" && <TextField id="action" label="Action" value={action} onChange={setAction} placeholder="com.example.ACTION" hint="Android reserves some system actions, such as BOOT_COMPLETED, for itself." />}
      {kind !== "deeplink" && (
        <TextField
          id="component"
          label={kind === "broadcast" ? "Receiver component (optional)" : "Component"}
          value={component}
          onChange={setComponent}
          placeholder={kind === "service" ? "com.example/.MyService" : "com.example/.MainActivity"}
          hint="Only exported components can be started from adb."
        />
      )}
      <Field>
        <FieldLabel htmlFor="extras">String extras (optional)</FieldLabel>
        <Textarea id="extras" value={extras} onChange={(e) => setExtras(e.target.value)} placeholder={"key=value\nanother=value"} />
      </Field>
      <ActionButton className="self-start" icon={<SendIcon data-icon="inline-start" />} onClick={send}>Send</ActionButton>
      {result && <Output>{`$ adb shell ${result.command}\n${result.output}`}</Output>}
    </FieldGroup>
  )
}

function LaunchTime({ serial }: { serial: string }) {
  const [pkg, setPkg] = useState("")
  const [runs, setRuns] = useState("3")
  const [result, setResult] = useState<{ component: string; times: number[]; average: number }>()
  const measure = () => act(async () => {
    setResult(undefined)
    setResult(await post<{ ok: boolean; component: string; times: number[]; average: number }>("dev/launch-time", { serial, pkg: pkg.trim(), runs: Number(runs) }))
  })
  return (
    <FieldGroup>
      <TextField id="lt-pkg" label="Package" value={pkg} onChange={setPkg} list="packages" placeholder="com.example.app" hint="The app is force-stopped before each run to measure a cold start." />
      <TextField id="lt-runs" label="Runs (1 to 10)" value={runs} onChange={setRuns} />
      <ActionButton className="self-start" icon={<PlayIcon data-icon="inline-start" />} onClick={measure}>Measure</ActionButton>
      {result && <Output>{`${result.component}\n${result.times.map((t, i) => `Run ${i + 1}: ${t} ms`).join("\n")}\nAverage: ${result.average} ms`}</Output>}
    </FieldGroup>
  )
}

type Ports = { forward: { computer: string; device: string }[]; reverse: { computer: string; device: string }[] }

function PortForwarding({ serial }: { serial: string }) {
  const { data, error, loading, reload } = useApi<Ports>("dev/ports", { serial })
  const [direction, setDirection] = useState("reverse")
  const [computer, setComputer] = useState("8081")
  const [device, setDevice] = useState("8081")
  const [host, setHost] = useState("google.com")
  const [ping, setPing] = useState<string>()

  const change = async (body: object, success: string) => {
    await act(() => post("dev/ports", { serial, ...body }), success)
    reload()
  }

  return (
    <FieldGroup>
      <ToggleGroup type="single" variant="outline" spacing={0} value={direction} onValueChange={(v) => v && setDirection(v)}>
        <ToggleGroupItem value="reverse">Reverse (phone → PC)</ToggleGroupItem>
        <ToggleGroupItem value="forward">Forward (PC → phone)</ToggleGroupItem>
      </ToggleGroup>
      <p className="text-muted-foreground">
        {direction === "reverse" ? "Apps on the phone reach a server on this PC through localhost. Use 8081 for Metro (Expo, React Native)." : "Programs on this PC reach a server running on the phone."}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Field className="w-32">
          <FieldLabel htmlFor="pc-port">PC port</FieldLabel>
          <Input id="pc-port" inputMode="numeric" value={computer} onChange={(e) => setComputer(e.target.value)} />
        </Field>
        <Field className="w-32">
          <FieldLabel htmlFor="phone-port">Phone port</FieldLabel>
          <Input id="phone-port" inputMode="numeric" value={device} onChange={(e) => setDevice(e.target.value)} />
        </Field>
        <ActionButton onClick={() => change({ direction, computer: Number(computer), device: Number(device) }, "Port added")}>Add</ActionButton>
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      <ErrorAlert message={error} />
      {(["reverse", "forward"] as const).map((dir) => data?.[dir].map((p) => (
        <div key={`${dir}-${p.computer}-${p.device}`} className="flex items-center gap-2">
          <span className="font-mono text-xs">{dir}: phone {p.device} {dir === "reverse" ? "→" : "←"} PC {p.computer}</span>
          <Button size="icon-xs" variant="ghost" aria-label="Remove" onClick={() => change({ direction: dir, computer: Number(p.computer), device: Number(p.device), remove: true }, "Removed")}>
            <XIcon />
          </Button>
        </div>
      )))}
      <div className="flex flex-wrap items-end gap-2">
        <Field className="w-64">
          <FieldLabel htmlFor="ping">Ping from the phone</FieldLabel>
          <Input id="ping" value={host} onChange={(e) => setHost(e.target.value)} />
        </Field>
        <ActionButton variant="outline" onClick={() => act(async () => setPing((await post<{ ok: boolean; output: string }>("device/ping", { serial, host: host.trim() })).output))}>Ping</ActionButton>
      </div>
      {ping && <Output>{ping}</Output>}
    </FieldGroup>
  )
}

const SAMPLE = `# One step per line
key wake
swipe 500 1500 500 500 300
wait 1000
key home`

function Automation({ serial }: { serial: string }) {
  const [script, setScript] = useState(SAMPLE)
  const [repeat, setRepeat] = useState("1")
  const [running, setRunning] = useState(false)
  const abort = useRef<AbortController>(undefined)

  const start = async () => {
    abort.current = new AbortController()
    setRunning(true)
    await act(async () => {
      try {
        return await post("dev/automate", { serial, script, repeat: Number(repeat) }, abort.current?.signal)
      } catch (e) {
        if (abort.current?.signal.aborted) throw new Error("Stopped.")
        throw e
      }
    }, "Script finished")
    setRunning(false)
  }

  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="script">Script</FieldLabel>
        <Textarea id="script" className="min-h-48 font-mono" value={script} onChange={(e) => setScript(e.target.value)} />
        <FieldDescription>
          tap x y · swipe x1 y1 x2 y2 [ms] · text hello · key home|back|enter|wake|... · wait ms · launch package · stop package
        </FieldDescription>
      </Field>
      <TextField id="repeat" label="Repeat (1 to 100)" value={repeat} onChange={setRepeat} />
      <div className="flex gap-2">
        <Button disabled={running} onClick={start}>
          {running ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
          Run script
        </Button>
        {running && (
          <Button variant="outline" onClick={() => abort.current?.abort()}><SquareIcon data-icon="inline-start" />Stop</Button>
        )}
      </div>
    </FieldGroup>
  )
}

export function DeveloperPage({ serial }: { serial: string }) {
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>Developer tools</CardTitle>
        <CardDescription>Send intents, time launches, share ports and script the screen.</CardDescription>
      </CardHeader>
      <CardContent>
        <PackageOptions serial={serial} />
        <Tabs defaultValue="intents" className="gap-4">
          <TabsList>
            <TabsTrigger value="intents">Intents</TabsTrigger>
            <TabsTrigger value="launch">Launch time</TabsTrigger>
            <TabsTrigger value="ports">Network</TabsTrigger>
            <TabsTrigger value="automation">Automation</TabsTrigger>
          </TabsList>
          <TabsContent value="intents"><Intents serial={serial} /></TabsContent>
          <TabsContent value="launch"><LaunchTime serial={serial} /></TabsContent>
          <TabsContent value="ports"><PortForwarding serial={serial} /></TabsContent>
          <TabsContent value="automation"><Automation serial={serial} /></TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  )
}
