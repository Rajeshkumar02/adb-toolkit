import { useEffect, useState, type ReactNode } from "react"
import { BatteryMediumIcon, CopyIcon, CpuIcon, DownloadIcon, HardDriveIcon, MemoryStickIcon, PlayIcon } from "lucide-react"
import { toast } from "sonner"
import { ErrorAlert, Output, RefreshButton } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useApi } from "@/hooks/use-api"
import { saveBlob } from "@/lib/api"
import { bytes, duration } from "@/lib/format"

type Overview = {
  info: Record<string, string>
  battery: { level: number; temperature: number | null; voltage: number | null; health: string; status: string; technology: string; power: string[] } | null
  memory: { total: number; used: number } | null
  storage: { mount: string; total: number; used: number }[]
  display: { size: string | null; overrideSize: string | null; density: string | null; overrideDensity: string | null }
  uptime: number | null
  cpu: number | null
  addresses: { name: string; address: string }[]
}

function Stat({ title, icon, value, percent, children }: { title: string; icon: ReactNode; value: string; percent: number | null; children?: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{title}</CardDescription>
        <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
        <CardAction className="text-muted-foreground">{icon}</CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-muted-foreground">
        {percent !== null && <Progress value={percent} aria-label={title} />}
        {children}
      </CardContent>
    </Card>
  )
}

function Stats({ data }: { data: Overview }) {
  const { battery, memory, storage, cpu } = data
  const disk = storage[0]
  return (
    <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <Stat title="Battery" icon={<BatteryMediumIcon />} value={battery ? `${battery.level}%` : "—"} percent={battery?.level ?? null}>
        {battery && (
          <div className="flex flex-wrap gap-1">
            <Badge variant="secondary">{battery.status}</Badge>
            {battery.temperature !== null && <Badge variant="outline">{battery.temperature.toFixed(1)} °C</Badge>}
            <Badge variant={battery.health === "Good" || battery.health === "Unknown" ? "outline" : "destructive"}>Health: {battery.health}</Badge>
          </div>
        )}
      </Stat>
      <Stat title="Memory in use" icon={<MemoryStickIcon />} value={memory ? bytes(memory.used) : "—"} percent={memory ? (memory.used / memory.total) * 100 : null}>
        {memory && <span>of {bytes(memory.total)}</span>}
      </Stat>
      <Stat title="Storage used" icon={<HardDriveIcon />} value={disk ? bytes(disk.used) : "—"} percent={disk ? (disk.used / disk.total) * 100 : null}>
        {disk && <span>of {bytes(disk.total)}, {bytes(disk.total - disk.used)} free</span>}
      </Stat>
      <Stat title="CPU load" icon={<CpuIcon />} value={cpu === null ? "—" : `${cpu}%`} percent={cpu} />
    </div>
  )
}

function DeviceFacts({ data }: { data: Overview }) {
  const { info, display, uptime, addresses, battery } = data
  const facts: [string, string | null | undefined][] = [
    ["Manufacturer", info.manufacturer],
    ["Model", info.model],
    ["Android version", info.android],
    ["SDK level", info.sdk],
    ["Security patch", info.patch],
    ["Build", info.build],
    ["Serial number", info.serialNumber],
    ["Architecture", info.abi],
    ["Resolution", [display.size, display.overrideSize && `now ${display.overrideSize}`].filter(Boolean).join(", ")],
    ["Density", [display.density, display.overrideDensity && `now ${display.overrideDensity}`].filter(Boolean).join(", ")],
    ["Uptime", uptime === null ? null : duration(uptime)],
    ["IP addresses", addresses.map((a) => `${a.address} (${a.name})`).join(", ")],
    ["Battery", battery && [battery.technology, battery.voltage && `${battery.voltage.toFixed(2)} V`, battery.power.length && `${battery.power.join(", ")} power`].filter(Boolean).join(", ")],
  ]
  return (
    <Card>
      <CardHeader><CardTitle>Device</CardTitle></CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:gap-x-6 xl:grid-cols-3">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium break-words">{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}

type Process = { pid: number; user: string; cpu: number; memory: number; name: string }

function Processes({ serial }: { serial: string }) {
  const { data, error, loading, reload } = useApi<{ processes: Process[] }>("device/processes", { serial })
  const [filter, setFilter] = useState("")
  const [sort, setSort] = useState<"memory" | "cpu">("memory")
  const rows = (data?.processes ?? [])
    .filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => b[sort] - a[sort])
    .slice(0, 100)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Input placeholder="Filter processes" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <Select value={sort} onValueChange={(v) => setSort(v as "memory" | "cpu")}>
          <SelectTrigger aria-label="Sort by"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="memory">By memory</SelectItem>
              <SelectItem value="cpu">By CPU</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      <ErrorAlert message={error} />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="max-sm:hidden">PID</TableHead>
            <TableHead>Name</TableHead>
            <TableHead className="max-sm:hidden">User</TableHead>
            <TableHead className="text-right">CPU %</TableHead>
            <TableHead className="text-right">Memory</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((p) => (
            <TableRow key={p.pid}>
              <TableCell className="tabular-nums max-sm:hidden">{p.pid}</TableCell>
              <TableCell className="max-w-36 truncate sm:max-w-80">{p.name}</TableCell>
              <TableCell className="max-sm:hidden">{p.user}</TableCell>
              <TableCell className="text-right tabular-nums">{p.cpu.toFixed(1)}</TableCell>
              <TableCell className="text-right tabular-nums">{bytes(p.memory)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function Properties({ serial }: { serial: string }) {
  const { data, error, loading, reload } = useApi<{ props: { key: string; value: string }[] }>("device/props", { serial })
  const [filter, setFilter] = useState("")
  const needle = filter.toLowerCase()
  const rows = (data?.props ?? []).filter((p) => `${p.key} ${p.value}`.toLowerCase().includes(needle))
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Input placeholder="Search properties, e.g. ro.product" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      <ErrorAlert message={error} />
      <div className="max-h-96 overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Property</TableHead>
              <TableHead>Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.key}>
                <TableCell className="font-mono text-xs">{p.key}</TableCell>
                <TableCell className="font-mono text-xs break-all whitespace-normal">{p.value}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

const REPORTS = {
  meminfo: "Memory",
  cpuinfo: "CPU",
  top: "Top processes",
  battery: "Battery",
  activities: "Activities",
  services: "Services",
  packages: "Packages",
  diskstats: "Disk statistics",
  storage: "Partitions",
  wifi: "Wi-Fi",
  ip_addr: "Network interfaces",
  ip_route: "Routes",
  device_policy: "Device policy",
  encryption: "Encryption",
  users: "User profiles",
  permissions: "Permissions",
  system_services: "System services",
}

function Reports({ serial }: { serial: string }) {
  const [name, setName] = useState("meminfo")
  const [requested, setRequested] = useState<string>()
  const [filter, setFilter] = useState("")
  const { data, error, loading, reload } = useApi<{ command: string; output: string }>(requested ? "device/report" : null, { serial, name: requested })

  const needle = filter.toLowerCase()
  const output = needle ? data?.output.split("\n").filter((l) => l.toLowerCase().includes(needle)).join("\n") : data?.output

  return (
    <FieldGroup>
      <div className="flex flex-wrap items-end gap-2">
        <Field className="w-56">
          <FieldLabel htmlFor="report">Report</FieldLabel>
          <Select value={name} onValueChange={setName}>
            <SelectTrigger id="report" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {Object.entries(REPORTS).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Button disabled={loading} onClick={() => (requested === name ? reload() : setRequested(name))}>
          {loading ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
          Run
        </Button>
      </div>
      <ErrorAlert message={error} />
      {data && (
        <>
          <div className="flex gap-2">
            <Input placeholder="Show only lines containing..." value={filter} onChange={(e) => setFilter(e.target.value)} />
            <Button variant="outline" size="icon" aria-label="Copy" onClick={() => navigator.clipboard.writeText(output ?? "").then(() => toast.success("Copied"))}>
              <CopyIcon />
            </Button>
            <Button variant="outline" size="icon" aria-label="Download" onClick={() => saveBlob(new Blob([data.output], { type: "text/plain" }), `${requested}.txt`)}>
              <DownloadIcon />
            </Button>
          </div>
          <p className="font-mono text-xs text-muted-foreground">adb shell {data.command}</p>
          <Output>{output}</Output>
        </>
      )}
    </FieldGroup>
  )
}

export function OverviewPage({ serial }: { serial: string }) {
  const { data, error, loading, reload } = useApi<Overview>("device/overview", { serial })
  const [live, setLive] = useState(true)

  // Schedule the next refresh only after the previous one has finished.
  useEffect(() => {
    if (!live || loading) return
    const timer = setTimeout(reload, 5000)
    return () => clearTimeout(timer)
  }, [live, loading, reload])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-end gap-3">
        <Field orientation="horizontal" className="w-auto">
          <Switch id="live" checked={live} onCheckedChange={setLive} />
          <FieldLabel htmlFor="live">Refresh every 5 s</FieldLabel>
        </Field>
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      <ErrorAlert message={error} />
      {data ? (
        <>
          <Stats data={data} />
          <DeviceFacts data={data} />
        </>
      ) : (
        !error && <Skeleton className="h-64" />
      )}
      <Card>
        <CardHeader>
          <CardTitle>Diagnostics</CardTitle>
          <CardDescription>Processes, system properties and dumpsys reports.</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="processes" className="gap-4">
            <TabsList>
              <TabsTrigger value="processes">Processes</TabsTrigger>
              <TabsTrigger value="props">Properties</TabsTrigger>
              <TabsTrigger value="reports">Reports</TabsTrigger>
            </TabsList>
            <TabsContent value="processes"><Processes serial={serial} /></TabsContent>
            <TabsContent value="props"><Properties serial={serial} /></TabsContent>
            <TabsContent value="reports"><Reports serial={serial} /></TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  )
}
