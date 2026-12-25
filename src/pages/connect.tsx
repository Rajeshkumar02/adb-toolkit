import { useEffect, useState } from "react"
import { BatteryMediumIcon, CableIcon, CheckCircle2Icon, QrCodeIcon, RefreshCwIcon, SearchIcon, SmartphoneIcon, UnplugIcon, WifiIcon } from "lucide-react"
import { ActionButton } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { act, get, post } from "@/lib/api"
import type { Status } from "@/lib/types"
import developerOptions from "../../docs/images/guides/developer-options.svg"
import pairQr from "../../docs/images/guides/pair-qr.svg"
import wirelessDebugging from "../../docs/images/guides/wireless-debugging.svg"

const GUIDE = [
  { image: developerOptions, title: "1. Unlock Developer options", text: "Settings → About phone, then tap Build number 7 times." },
  { image: wirelessDebugging, title: "2. Turn on debugging", text: "In Developer options, turn on Wireless debugging (Android 11+) or USB debugging." },
  { image: pairQr, title: "3. Pair", text: "Open Wireless debugging, tap \"Pair device with QR code\" and scan." },
]

const QR_LABELS: Record<Status["qr"], string> = {
  idle: "Idle",
  waiting: "Waiting for scan",
  pairing: "Pairing...",
  paired: "Paired, finding port...",
  manual: "Paired. Port needed",
  done: "Connected",
  failed: "Failed or expired",
}

function QrPairing({ state }: { state: Status["qr"] }) {
  const [svg, setSvg] = useState<string>()
  const [port, setPort] = useState("")

  const create = () => act(async () => setSvg((await post<{ svg: string }>("qr/start")).svg))

  // Reuse a code that is still active, otherwise make one.
  useEffect(() => {
    let stale = false
    get<{ svg: string | null }>("qr").then(({ svg }) => {
      if (stale) return
      if (svg) setSvg(svg)
      else create()
    }, () => {})
    return () => { stale = true }
  }, [])

  return (
    <div className="flex flex-col items-center gap-4">
      {!svg ? (
        <Skeleton className="size-60" />
      ) : state === "done" || state === "failed" ? (
        <div className="flex size-60 flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-muted-foreground">
          {state === "done" ? <CheckCircle2Icon className="size-10 text-primary motion-safe:animate-in motion-safe:spin-in-45 motion-safe:zoom-in-0 motion-safe:duration-500" /> : <QrCodeIcon className="size-10" />}
          <span>{state === "done" ? "Device connected" : "This code no longer works"}</span>
        </div>
      ) : (
        // A QR code must stay dark-on-white to scan, in both themes.
        <img className="size-60 rounded-xl border bg-white p-1 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-500" src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} alt="Pairing QR code" />
      )}
      <Badge variant={state === "failed" ? "destructive" : state === "done" ? "default" : "secondary"}>
        {(state === "pairing" || state === "paired") && <Spinner data-icon="inline-start" />}
        {state === "waiting" && <span data-icon="inline-start" className="size-1.5 rounded-full bg-current motion-safe:animate-ping" />}
        {QR_LABELS[state]}
      </Badge>
      <ol className="list-decimal pl-5 text-muted-foreground">
        <li>Put the phone and this PC on the same Wi-Fi.</li>
        <li>Developer options → turn on Wireless debugging and stay on that screen.</li>
        <li>Tap "Pair device with QR code" and scan.</li>
      </ol>
      {state === "manual" && (
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="qr-port">Port from the phone (IP address &amp; Port)</FieldLabel>
            <Input id="qr-port" placeholder="192.168.1.20:41575" value={port} onChange={(e) => setPort(e.target.value)} />
          </Field>
          <ActionButton onClick={() => act(() => post("connect", { addr: port.trim() }), "Connected")}>Connect</ActionButton>
        </FieldGroup>
      )}
      <ActionButton variant="outline" icon={<RefreshCwIcon data-icon="inline-start" />} onClick={create}>
        New QR code
      </ActionButton>
    </div>
  )
}

function CodePairing() {
  const [pairAddr, setPairAddr] = useState("")
  const [code, setCode] = useState("")
  const [connectAddr, setConnectAddr] = useState("")
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="pair-addr">Pairing IP:port</FieldLabel>
        <Input id="pair-addr" placeholder="192.168.1.20:37687" value={pairAddr} onChange={(e) => setPairAddr(e.target.value)} />
        <FieldDescription>Wireless debugging → Pair device with pairing code.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="pair-code">Pairing code</FieldLabel>
        <InputOTP id="pair-code" maxLength={6} inputMode="numeric" value={code} onChange={setCode}>
          <InputOTPGroup>
            {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} />)}
          </InputOTPGroup>
        </InputOTP>
      </Field>
      <ActionButton onClick={() => act(() => post("pair", { addr: pairAddr.trim(), code }), "Paired. Now connect.")}>Pair</ActionButton>
      <Separator />
      <Field>
        <FieldLabel htmlFor="connect-addr">Connect IP:port</FieldLabel>
        <Input id="connect-addr" placeholder="192.168.1.20:41575" value={connectAddr} onChange={(e) => setConnectAddr(e.target.value)} />
        <FieldDescription>Shown on the main Wireless debugging screen.</FieldDescription>
      </Field>
      <ActionButton onClick={() => act(() => post("connect", { addr: connectAddr.trim() }), "Connected")}>Connect</ActionButton>
    </FieldGroup>
  )
}

function ManualConnect({ saved }: { saved: Status["saved"] }) {
  const [host, setHost] = useState("")
  const find = (target: string) =>
    act(() => post("find", { host: target }), "Connected", "Scanning, this can take about 30 seconds...")
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="host">Phone IP address</FieldLabel>
        <Input id="host" placeholder="192.168.1.20" value={host} onChange={(e) => setHost(e.target.value)} />
        <FieldDescription>Scans the phone for its debugging port. It must already be paired and show the Wireless debugging screen.</FieldDescription>
      </Field>
      <ActionButton icon={<SearchIcon data-icon="inline-start" />} onClick={() => find(host.trim())}>
        Find port and connect
      </ActionButton>
      {saved.length > 0 && (
        <Field>
          <FieldLabel>Recent devices</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {saved.map((d) => (
              <ActionButton key={d.host} variant="outline" size="sm" onClick={() => find(d.host)}>
                Reconnect {d.host}
              </ActionButton>
            ))}
          </div>
        </Field>
      )}
    </FieldGroup>
  )
}

export function ConnectPage({ status, serial, onSelect }: { status?: Status; serial?: string; onSelect: (serial: string) => void }) {
  const devices = status?.devices ?? []
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>Add a device</CardTitle>
          <CardDescription>Connect over Wi-Fi, or plug in USB and switch to Wi-Fi.</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="qr" className="gap-4">
            <TabsList className="w-full">
              <TabsTrigger value="qr">QR code</TabsTrigger>
              <TabsTrigger value="code">Pairing code</TabsTrigger>
              <TabsTrigger value="manual">Manual</TabsTrigger>
            </TabsList>
            <TabsContent value="qr"><QrPairing state={status?.qr ?? "idle"} /></TabsContent>
            <TabsContent value="code"><CodePairing /></TabsContent>
            <TabsContent value="manual"><ManualConnect saved={status?.saved ?? []} /></TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <div className="flex min-w-0 flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Devices</CardTitle>
            <CardDescription>USB phones appear here once you accept the debugging prompt.</CardDescription>
          </CardHeader>
          <CardContent>
            {devices.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon"><SmartphoneIcon /></EmptyMedia>
                  <EmptyTitle>No devices</EmptyTitle>
                  <EmptyDescription>Scan the QR code or plug in a phone with USB debugging on.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ItemGroup className="stagger">
                {devices.map((d) => (
                  <Item key={d.serial} variant="outline">
                    <ItemMedia variant="icon">{d.wifi ? <WifiIcon /> : <CableIcon />}</ItemMedia>
                    <ItemContent>
                      <ItemTitle>
                        {d.model || d.serial}
                        <Badge variant={d.state === "device" ? "secondary" : "destructive"}>{d.state === "device" ? "Online" : d.state}</Badge>
                        {d.battery != null && (
                          <Badge variant="outline"><BatteryMediumIcon data-icon="inline-start" />{d.battery}%</Badge>
                        )}
                      </ItemTitle>
                      <ItemDescription className="break-all">
                        {[d.model && d.serial, d.brand, d.android && `Android ${d.android}`].filter(Boolean).join(" · ")}
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      {d.state === "device" && (
                        <Button size="sm" variant={d.serial === serial ? "default" : "outline"} onClick={() => onSelect(d.serial)}>
                          {d.serial === serial ? "Selected" : "Select"}
                        </Button>
                      )}
                      {d.state === "device" && !d.wifi && (
                        <ActionButton size="sm" variant="outline" icon={<WifiIcon data-icon="inline-start" />} onClick={() => act(() => post("tcpip", { serial: d.serial }), "Connected over Wi-Fi. You can unplug USB.", "Switching to Wi-Fi...")}>
                          Switch to Wi-Fi
                        </ActionButton>
                      )}
                      {d.state === "unauthorized" && (
                        <ActionButton size="sm" onClick={() => act(() => post("permission/reauthorize"), "Check your phone")}>
                          Ask permission again
                        </ActionButton>
                      )}
                      {d.wifi && (
                        <ActionButton size="sm" variant="destructive" onClick={() => act(() => Promise.all([d.serial, ...(d.aliases ?? [])].map((serial) => post("disconnect", { serial }))), "Disconnected")}>
                          Disconnect
                        </ActionButton>
                      )}
                    </ItemActions>
                  </Item>
                ))}
              </ItemGroup>
            )}
          </CardContent>
          <CardFooter className="flex flex-wrap gap-2">
            <ActionButton variant="outline" icon={<UnplugIcon data-icon="inline-start" />} onClick={() => act(() => post("disconnect"), "Disconnected all")}>
              Disconnect all
            </ActionButton>
            <ActionButton variant="outline" icon={<RefreshCwIcon data-icon="inline-start" />} onClick={() => act(() => post("restart"), "adb restarted")}>
              Restart adb
            </ActionButton>
          </CardFooter>
        </Card>

        <Card>
          <CardHeader><CardTitle>Activity</CardTitle></CardHeader>
          <CardContent>
            {/* column-reverse keeps the newest line in view */}
            <div className="flex max-h-56 flex-col-reverse overflow-auto rounded-lg bg-muted p-3">
              <pre className="font-mono text-xs break-words whitespace-pre-wrap">{status?.log.join("\n") || "Nothing yet."}</pre>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>First time? Set up your phone</CardTitle>
          <CardDescription>Menu names differ a little between phone makers.</CardDescription>
        </CardHeader>
        {/* Swipe through the steps on narrow screens. */}
        <CardContent className="flex snap-x snap-mandatory gap-4 overflow-x-auto sm:grid sm:grid-cols-3">
          {GUIDE.map((step) => (
            <figure key={step.title} className="flex w-4/5 shrink-0 snap-center flex-col gap-2 sm:w-auto">
              <img src={step.image} alt={step.title} className="mx-auto w-full max-w-56" />
              <figcaption>
                <div className="font-medium">{step.title}</div>
                <div className="text-muted-foreground">{step.text}</div>
              </figcaption>
            </figure>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
