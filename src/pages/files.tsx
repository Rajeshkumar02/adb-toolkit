import { Fragment, useRef, useState } from "react"
import { CornerLeftUpIcon, EllipsisIcon, FileIcon, FolderIcon, FolderPlusIcon, LinkIcon, UploadIcon } from "lucide-react"
import { toast } from "sonner"
import { Confirm, ErrorAlert, RefreshButton } from "@/components/common"
import { PreviewDialog } from "@/components/preview-dialog"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useApi } from "@/hooks/use-api"
import { act, download, get, post, upload, url } from "@/lib/api"
import { bytes } from "@/lib/format"
import { mediaKind } from "@/lib/media"
import { cn } from "cn"

type Entry = { name: string; target?: string; type: "dir" | "file" | "link" | "other"; permissions: string; size: number; modified: string }
type Prompt = { title: string; description: string; label: string; initial: string; action: string; submit: (value: string) => Promise<unknown> }

const HOME = "/sdcard"
const SHORTCUTS = ["Download", "DCIM", "Pictures", "Movies", "Music", "Documents"]
const join = (dir: string, name: string) => `${dir === "/" ? "" : dir}/${name}`
const parent = (dir: string) => dir.slice(0, dir.lastIndexOf("/")) || "/"

function PromptDialog({ prompt, onClose }: { prompt: Prompt; onClose: () => void }) {
  const [value, setValue] = useState(prompt.initial)
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <form
          className="contents"
          onSubmit={async (e) => {
            e.preventDefault()
            if (await prompt.submit(value.trim())) onClose()
          }}
        >
          <DialogHeader>
            <DialogTitle>{prompt.title}</DialogTitle>
            <DialogDescription className="break-all">{prompt.description}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="prompt-value">{prompt.label}</FieldLabel>
            <Input id="prompt-value" autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={!value.trim()}>{prompt.action}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function FilesPage({ serial }: { serial: string }) {
  const [path, setPath] = useState(HOME)
  const [address, setAddress] = useState(HOME)
  const [prompt, setPrompt] = useState<Prompt>()
  const [doomed, setDoomed] = useState<Entry>()
  const [overwrite, setOverwrite] = useState<File[]>()
  const [dragging, setDragging] = useState(false)
  const [viewing, setViewing] = useState<string>()
  const picker = useRef<HTMLInputElement>(null)
  const { data, error, loading, reload } = useApi<{ path: string; entries: Entry[]; warnings: string[] }>("files", { serial, path })

  const open = (next: string) => { setPath(next); setAddress(next) }

  const change = async (task: () => Promise<unknown>, success: string) => {
    const ok = await act(task, success)
    reload()
    return ok
  }

  const send = async (files: File[]) => {
    for (const file of files) {
      const ok = await act(() => upload("files/upload", { serial, dir: path, name: file.name }, file), `Uploaded ${file.name}`, `Uploading ${file.name}...`)
      if (!ok) break
    }
    reload()
  }

  // adb push replaces files silently, so ask first.
  const offer = (files: File[]) => {
    const existing = new Set(data?.entries.map((e) => e.name))
    if (files.some((f) => existing.has(f.name))) setOverwrite(files)
    else send(files)
  }

  const ask = (entry: Entry, kind: "rename" | "move" | "copy") => {
    const from = join(path, entry.name)
    setPrompt({
      title: { rename: "Rename", move: "Move", copy: "Copy" }[kind],
      description: from,
      label: kind === "rename" ? "New name" : "Destination path",
      initial: kind === "rename" ? entry.name : from,
      action: { rename: "Rename", move: "Move", copy: "Copy" }[kind],
      submit: (value) => {
        const to = kind === "rename" ? join(path, value) : value
        return change(() => post(kind === "copy" ? "files/copy" : "files/move", { serial, from, to }), kind === "copy" ? "Copied" : "Done")
      },
    })
  }

  const newFolder = () => setPrompt({
    title: "New folder",
    description: `Inside ${path}`,
    label: "Folder name",
    initial: "",
    action: "Create",
    submit: (name) => change(() => post("files/mkdir", { serial, path: join(path, name) }), "Folder created"),
  })

  const showSize = (entry: Entry) =>
    act(async () => {
      const { size } = await get<{ size: string }>("files/size", { serial, path: join(path, entry.name) })
      toast.info(`${entry.name}: ${size}`)
    }, undefined, "Measuring folder...")

  const parts = path.split("/").filter(Boolean)

  const save = (name: string) => download("files/download", { serial, path: join(path, name) }, name)

  // Previous and next step through the files that can be shown.
  const viewable = data?.entries.filter((e) => e.type === "file" && mediaKind(e.name)) ?? []
  const position = viewable.findIndex((e) => e.name === viewing)
  const viewed = data?.entries.find((e) => e.name === viewing)

  return (
    <div
      className={cn("flex min-h-[60vh] flex-col gap-3 rounded-xl", dragging && "bg-muted ring-2 ring-ring")}
      onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false) }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); offer([...e.dataTransfer.files]) }}
    >
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="icon" aria-label="Up one folder" disabled={path === "/"} onClick={() => open(parent(path))}>
          <CornerLeftUpIcon />
        </Button>
        <form className="min-w-48 flex-1" onSubmit={(e) => { e.preventDefault(); if (address.startsWith("/")) open(address.replace(/(.)\/+$/, "$1")) }}>
          <Input aria-label="Path" value={address} onChange={(e) => setAddress(e.target.value)} />
        </form>
        <Button variant="outline" onClick={newFolder}><FolderPlusIcon data-icon="inline-start" />New folder</Button>
        <Button onClick={() => picker.current?.click()}><UploadIcon data-icon="inline-start" />Upload</Button>
        <input ref={picker} type="file" multiple hidden onChange={(e) => { offer([...(e.target.files ?? [])]); e.target.value = "" }} />
        <RefreshButton loading={loading} onClick={reload} />
      </div>

      {/* One swipeable row on narrow screens. */}
      <div className="-m-1 flex gap-2 overflow-x-auto p-1 [scrollbar-width:none] sm:flex-wrap">
        <Button variant="secondary" size="sm" onClick={() => open(HOME)}>Internal storage</Button>
        {SHORTCUTS.map((name) => (
          <Button key={name} variant="ghost" size="sm" onClick={() => open(`${HOME}/${name}`)}>{name}</Button>
        ))}
      </div>

      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild><button type="button" onClick={() => open("/")}>/</button></BreadcrumbLink>
          </BreadcrumbItem>
          {parts.map((part, i) => {
            const target = `/${parts.slice(0, i + 1).join("/")}`
            return (
              <Fragment key={target}>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  {i === parts.length - 1 ? (
                    <BreadcrumbPage>{part}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink asChild><button type="button" onClick={() => open(target)}>{part}</button></BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </Fragment>
            )
          })}
        </BreadcrumbList>
      </Breadcrumb>

      <ErrorAlert message={error || data?.warnings.join("\n")} />

      {!data && loading ? (
        <Skeleton className="h-64" />
      ) : data && data.entries.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Empty folder</EmptyTitle>
            <EmptyDescription>Drop files here to upload them.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : data && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead className="text-right">Size</TableHead>
              <TableHead className="max-md:hidden">Modified</TableHead>
              <TableHead className="max-lg:hidden">Permissions</TableHead>
              <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="stagger-rows">
            {data.entries.map((entry) => {
              const full = join(path, entry.name)
              const Icon = entry.type === "dir" ? FolderIcon : entry.type === "link" ? LinkIcon : FileIcon
              return (
                <TableRow key={entry.name}>
                  <TableCell className="whitespace-normal">
                    <button
                      type="button"
                      className="flex items-center gap-2 text-left break-all hover:underline"
                      onClick={() => (entry.type === "file" ? setViewing(entry.name) : open(full))}
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" />
                      {entry.name}
                    </button>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{entry.type === "file" ? bytes(entry.size) : "—"}</TableCell>
                  <TableCell className="max-md:hidden">{entry.modified}</TableCell>
                  <TableCell className="font-mono text-xs max-lg:hidden">{entry.permissions}</TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${entry.name}`}><EllipsisIcon /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuGroup>
                          {entry.type === "file" && <DropdownMenuItem onSelect={() => setViewing(entry.name)}>Preview</DropdownMenuItem>}
                          {entry.type === "file" && <DropdownMenuItem onSelect={() => save(entry.name)}>Download</DropdownMenuItem>}
                          {entry.type === "dir" && <DropdownMenuItem onSelect={() => showSize(entry)}>Folder size</DropdownMenuItem>}
                          <DropdownMenuItem onSelect={() => ask(entry, "rename")}>Rename</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => ask(entry, "move")}>Move to...</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => ask(entry, "copy")}>Copy to...</DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                          <DropdownMenuItem variant="destructive" onSelect={() => setDoomed(entry)}>Delete</DropdownMenuItem>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}

      {viewed && (
        <PreviewDialog
          name={viewed.name}
          src={url("files/preview", { serial, path: join(path, viewed.name) })}
          kind={mediaKind(viewed.name)}
          detail={`${bytes(viewed.size)} · ${viewed.modified} · nothing is saved until you press Download`}
          onClose={() => setViewing(undefined)}
          onDownload={() => save(viewed.name)}
          onPrevious={position > 0 ? () => setViewing(viewable[position - 1].name) : undefined}
          onNext={position >= 0 && position < viewable.length - 1 ? () => setViewing(viewable[position + 1].name) : undefined}
        />
      )}
      {prompt && <PromptDialog prompt={prompt} onClose={() => setPrompt(undefined)} />}
      <Confirm
        open={Boolean(doomed)}
        onOpenChange={(v) => !v && setDoomed(undefined)}
        title={doomed?.type === "dir" ? "Delete this folder and everything in it?" : "Delete this file?"}
        description={`${doomed ? join(path, doomed.name) : ""} will be deleted from the phone. This cannot be undone.`}
        action="Delete"
        onConfirm={() => doomed && change(() => post("files/delete", { serial, path: join(path, doomed.name), directory: doomed.type === "dir" }), "Deleted")}
      />
      <Confirm
        open={Boolean(overwrite)}
        onOpenChange={(v) => !v && setOverwrite(undefined)}
        title="Replace existing files?"
        description="Files with the same name in this folder will be overwritten."
        action="Replace"
        onConfirm={() => overwrite && send(overwrite)}
      />
    </div>
  )
}
