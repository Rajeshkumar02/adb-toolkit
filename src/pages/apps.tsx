import { useState } from "react"
import { BrushCleaningIcon, DownloadIcon, PackagePlusIcon, PlayIcon, SquareIcon } from "lucide-react"
import { ActionButton, Confirm, ErrorAlert, Output, RefreshButton } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useApi } from "@/hooks/use-api"
import { act, download, post, upload } from "@/lib/api"

type App = { name: string; system: boolean; disabled: boolean }

type Details = {
  name: string
  version: string | null
  versionCode: string | null
  minSdk: string | null
  targetSdk: string | null
  installed: string | null
  updated: string | null
  installer: string | null
  dataDir: string | null
  pids: string[]
  launcher: string | null
  paths: string[]
  permissions: { name: string; granted: boolean }[]
  activities: string[]
  services: string[]
  receivers: string[]
}

function InstallDialog({ serial, onInstalled }: { serial: string; onInstalled: () => void }) {
  const [open, setOpen] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [replace, setReplace] = useState(true)
  const [downgrade, setDowngrade] = useState(false)
  const [grant, setGrant] = useState(false)

  const install = async () => {
    for (const file of files) {
      const ok = await act(() => upload("apps/install", { serial, name: file.name, replace, downgrade, grant }, file), `Installed ${file.name}`, `Installing ${file.name}...`)
      if (!ok) return
    }
    setOpen(false)
    setFiles([])
    onInstalled()
  }

  const options = [
    { id: "replace", label: "Update if already installed", checked: replace, set: setReplace },
    { id: "downgrade", label: "Allow downgrade (debuggable apps)", checked: downgrade, set: setDowngrade },
    { id: "grant", label: "Grant all runtime permissions", checked: grant, set: setGrant },
  ]

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><PackagePlusIcon data-icon="inline-start" />Install APK</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Install APK</DialogTitle>
          <DialogDescription>Some phones ask you to confirm the install on screen.</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="apk">APK files</FieldLabel>
            <Input id="apk" type="file" accept=".apk" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />
          </Field>
          {options.map((o) => (
            <Field key={o.id} orientation="horizontal">
              <Checkbox id={o.id} checked={o.checked} onCheckedChange={(v) => o.set(v === true)} />
              <FieldLabel htmlFor={o.id}>{o.label}</FieldLabel>
            </Field>
          ))}
        </FieldGroup>
        <DialogFooter>
          <ActionButton disabled={!files.length} onClick={install}>Install</ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AppOps({ serial, pkg }: { serial: string; pkg: string }) {
  const { data, error, loading } = useApi<{ output: string }>("apps/appops", { serial, pkg })
  if (loading) return <Spinner />
  return error ? <ErrorAlert message={error} /> : <Output>{data?.output || "No app operations recorded."}</Output>
}

function ComponentList({ title, items, onStart }: { title: string; items: string[]; onStart?: (component: string) => unknown }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="font-medium">{title} ({items.length})</h3>
      {items.map((component) => (
        <div key={component} className="flex items-center justify-between gap-2">
          <span className="min-w-0 font-mono text-xs break-all">{component}</span>
          {onStart && (
            <ActionButton size="icon-sm" variant="ghost" aria-label={`Start ${component}`} onClick={() => onStart(component)} icon={<PlayIcon />} />
          )}
        </div>
      ))}
    </div>
  )
}

function AppDetails({ serial, app, onChanged, onRemoved }: { serial: string; app: App; onChanged: () => void; onRemoved: () => void }) {
  const pkg = app.name
  const { data, error, loading, reload } = useApi<Details>("apps/details", { serial, pkg })

  const run = async (action: string, success: string) => {
    if (!(await act(() => post("apps/action", { serial, pkg, action }), success))) return
    if (action === "uninstall") onRemoved()
    else reload()
    onChanged()
  }

  const setPermission = async (permission: string, grant: boolean) => {
    await act(() => post("apps/permission", { serial, pkg, permission, grant }))
    reload()
  }

  const facts = data && ([
    ["Version", [data.version, data.versionCode && `(${data.versionCode})`].filter(Boolean).join(" ")],
    ["Min / target SDK", `${data.minSdk ?? "—"} / ${data.targetSdk ?? "—"}`],
    ["First installed", data.installed],
    ["Last updated", data.updated],
    ["Installed by", data.installer],
    ["Data folder", data.dataDir],
    ["Running processes", data.pids.join(", ") || "Not running"],
    ["Launcher activity", data.launcher],
  ] as [string, string | null][])

  return (
    <div className="flex flex-col gap-4 overflow-y-auto px-4 pb-4">
      <div className="flex flex-wrap gap-2">
        <ActionButton size="sm" icon={<PlayIcon data-icon="inline-start" />} onClick={() => run("launch", "Launched")}>Launch</ActionButton>
        <ActionButton size="sm" variant="outline" icon={<SquareIcon data-icon="inline-start" />} onClick={() => run("stop", "Stopped")}>Force stop</ActionButton>
        <ActionButton size="sm" variant="outline" onClick={() => run("clearCache", "Cache cleared")}>Clear cache</ActionButton>
        <Confirm
          trigger={<Button size="sm" variant="destructive">Clear data</Button>}
          title="Clear all app data?"
          description={`${pkg} will be reset: accounts, settings and saved files are deleted. This cannot be undone.`}
          action="Clear data"
          onConfirm={() => run("clear", "Data cleared")}
        />
        {app.disabled ? (
          <ActionButton size="sm" variant="outline" onClick={() => run("enable", "Enabled")}>Enable</ActionButton>
        ) : (
          <Confirm
            trigger={<Button size="sm" variant="outline">Disable</Button>}
            title="Disable this app?"
            description={app.system ? `${pkg} is a system app. Disabling the wrong one can leave the phone hard to use.` : `${pkg} will be hidden and cannot run until you enable it again.`}
            action="Disable"
            onConfirm={() => run("disable", "Disabled")}
          />
        )}
        {!app.system && (
          <Confirm
            trigger={<Button size="sm" variant="destructive">Uninstall</Button>}
            title="Uninstall this app?"
            description={`${pkg} and its data will be removed from the phone. This cannot be undone.`}
            action="Uninstall"
            onConfirm={() => run("uninstall", "Uninstalled")}
          />
        )}
      </div>

      <ErrorAlert message={error} />
      {!data && loading && <Skeleton className="h-48" />}
      {data && (
        <Tabs defaultValue="info" className="gap-4">
          <TabsList className="w-full">
            <TabsTrigger value="info">Info</TabsTrigger>
            <TabsTrigger value="permissions">Permissions</TabsTrigger>
            <TabsTrigger value="components">Components</TabsTrigger>
            <TabsTrigger value="appops">AppOps</TabsTrigger>
          </TabsList>
          <TabsContent value="info" className="flex flex-col gap-3">
            {facts?.map(([label, value]) => (
              <div key={label}>
                <div className="text-muted-foreground">{label}</div>
                <div className="font-medium break-all">{value || "—"}</div>
              </div>
            ))}
            <div className="flex flex-col gap-1">
              <div className="text-muted-foreground">APK files</div>
              {data.paths.map((path) => (
                <div key={path} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 font-mono text-xs break-all">{path}</span>
                  <ActionButton size="icon-sm" variant="ghost" aria-label="Download APK" icon={<DownloadIcon />} onClick={() => download("apps/apk", { serial, pkg, path }, `${pkg}-${path.split("/").pop()}`)} />
                </div>
              ))}
            </div>
          </TabsContent>
          <TabsContent value="permissions" className="flex flex-col gap-3">
            {data.permissions.length === 0 && <p className="text-muted-foreground">This app has no runtime permissions.</p>}
            {data.permissions.map((p) => (
              <Field key={p.name} orientation="horizontal">
                <FieldLabel htmlFor={p.name} className="min-w-0 break-all">{p.name.replace("android.permission.", "")}</FieldLabel>
                <Switch id={p.name} checked={p.granted} onCheckedChange={(v) => setPermission(p.name, v)} />
              </Field>
            ))}
          </TabsContent>
          <TabsContent value="components" className="flex flex-col gap-4">
            <p className="text-muted-foreground">Components that declare intent filters.</p>
            <ComponentList title="Activities" items={data.activities} onStart={(component) => act(() => post("dev/intent", { serial, kind: "activity", component }), "Started")} />
            <ComponentList title="Services" items={data.services} onStart={(component) => act(() => post("dev/intent", { serial, kind: "service", component }), "Service started")} />
            <ComponentList title="Receivers" items={data.receivers} />
          </TabsContent>
          <TabsContent value="appops">
            <AppOps serial={serial} pkg={pkg} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}

const FILTERS: Record<string, (a: App) => boolean> = {
  user: (a) => !a.system,
  system: (a) => a.system,
  disabled: (a) => a.disabled,
  all: () => true,
}

export function AppsPage({ serial }: { serial: string }) {
  const { data, error, loading, reload } = useApi<{ apps: App[] }>("apps", { serial })
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState("user")
  const [open, setOpen] = useState<string>()

  const apps = data?.apps ?? []
  const rows = apps.filter((a) => FILTERS[filter](a) && a.name.toLowerCase().includes(query.toLowerCase()))
  const current = apps.find((a) => a.name === open)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="sm:max-w-72" placeholder="Find a package" value={query} onChange={(e) => setQuery(e.target.value)} />
        <ToggleGroup type="single" variant="outline" spacing={0} value={filter} onValueChange={(v) => v && setFilter(v)}>
          <ToggleGroupItem value="user">Installed</ToggleGroupItem>
          <ToggleGroupItem value="system">System</ToggleGroupItem>
          <ToggleGroupItem value="disabled">Disabled</ToggleGroupItem>
          <ToggleGroupItem value="all">All</ToggleGroupItem>
        </ToggleGroup>
        <div className="ml-auto flex gap-2">
          <Confirm
            trigger={<Button variant="outline"><BrushCleaningIcon data-icon="inline-start" />Trim all caches</Button>}
            title="Trim every app's cache?"
            description="Cached files of all apps are removed. App data and accounts are kept."
            action="Trim caches"
            destructive={false}
            onConfirm={() => act(() => post("apps/action", { serial, action: "trimCaches" }), "Caches trimmed", "Trimming caches...")}
          />
          <InstallDialog serial={serial} onInstalled={reload} />
          <RefreshButton loading={loading} onClick={reload} />
        </div>
      </div>

      <ErrorAlert message={error} />
      {!data && loading ? (
        <Skeleton className="h-64" />
      ) : rows.length === 0 ? (
        <Empty><EmptyHeader><EmptyTitle>No apps match</EmptyTitle></EmptyHeader></Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Package ({rows.length})</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="stagger-rows">
            {rows.map((a) => (
              <TableRow key={a.name}>
                <TableCell className="whitespace-normal">
                  <button type="button" className="text-left font-medium break-all hover:underline" onClick={() => setOpen(a.name)}>{a.name}</button>
                  {a.system && <Badge variant="outline" className="ml-2">System</Badge>}
                  {a.disabled && <Badge variant="destructive" className="ml-2">Disabled</Badge>}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <Button size="icon-sm" variant="ghost" aria-label={`Launch ${a.name}`} onClick={() => act(() => post("apps/action", { serial, pkg: a.name, action: "launch" }), "Launched")}>
                      <PlayIcon />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setOpen(a.name)}>Details</Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Sheet open={Boolean(current)} onOpenChange={(v) => !v && setOpen(undefined)}>
        <SheetContent className="data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
          <SheetHeader>
            <SheetTitle className="pr-8 break-all">{current?.name}</SheetTitle>
            <SheetDescription>{current?.system ? "System app" : "Installed app"}</SheetDescription>
          </SheetHeader>
          {current && (
            <AppDetails key={current.name} serial={serial} app={current} onChanged={reload} onRemoved={() => setOpen(undefined)} />
          )}
        </SheetContent>
      </Sheet>
    </div>
  )
}
