import { useEffect, useState } from "react"
import logo from "../docs/images/logo.svg"
import { useTheme } from "next-themes"
import { ActivityIcon, AppWindowIcon, CodeIcon, FolderIcon, MonitorPlayIcon, MoonIcon, PlugZapIcon, ScrollTextIcon, SlidersHorizontalIcon, SmartphoneIcon, SunIcon } from "lucide-react"
import { ActionButton } from "@/components/common"
import { PermissionDialog } from "@/components/permission-dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { useStatus } from "@/hooks/use-status"
import { act, post } from "@/lib/api"
import { AppsPage } from "@/pages/apps"
import { ConnectPage } from "@/pages/connect"
import { DeveloperPage } from "@/pages/developer"
import { FilesPage } from "@/pages/files"
import { LivePage } from "@/pages/live"
import { LogsPage } from "@/pages/logs"
import { OverviewPage } from "@/pages/overview"
import { ScreenPage } from "@/pages/screen"
import { SettingsPage } from "@/pages/settings"

const PAGES = [
  { id: "connect", title: "Connect", icon: PlugZapIcon, page: null },
  { id: "overview", title: "Overview", icon: ActivityIcon, page: OverviewPage },
  { id: "apps", title: "Apps", icon: AppWindowIcon, page: AppsPage },
  { id: "files", title: "Files", icon: FolderIcon, page: FilesPage },
  { id: "screen", title: "Screen", icon: SmartphoneIcon, page: ScreenPage },
  { id: "live", title: "Live view", icon: MonitorPlayIcon, page: LivePage },
  { id: "logs", title: "Logs", icon: ScrollTextIcon, page: LogsPage },
  { id: "developer", title: "Developer", icon: CodeIcon, page: DeveloperPage },
  { id: "settings", title: "Device settings", icon: SlidersHorizontalIcon, page: SettingsPage },
]

// The page lives in the URL hash, so reloading keeps you where you were.
function usePage() {
  const read = () => location.hash.replace("#/", "") || "connect"
  const [page, setPage] = useState(read)
  useEffect(() => {
    const update = () => setPage(read())
    window.addEventListener("hashchange", update)
    return () => window.removeEventListener("hashchange", update)
  }, [])
  return PAGES.find((p) => p.id === page) ?? PAGES[0]
}

function Navigation({ active }: { active: string }) {
  const { setOpenMobile } = useSidebar()
  return (
    <SidebarMenu>
      {PAGES.map(({ id, title, icon: Icon }) => (
        <SidebarMenuItem key={id}>
          <SidebarMenuButton asChild isActive={id === active} tooltip={title}>
            <a href={`#/${id}`} onClick={() => setOpenMobile(false)}>
              <Icon />
              <span>{title}</span>
            </a>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  )
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <Button variant="ghost" size="icon" aria-label="Switch theme" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
      {resolvedTheme === "dark" ? (
        <SunIcon key="sun" className="motion-safe:animate-in motion-safe:spin-in-90 motion-safe:zoom-in-50 motion-safe:duration-300" />
      ) : (
        <MoonIcon key="moon" className="motion-safe:animate-in motion-safe:spin-in-90 motion-safe:zoom-in-50 motion-safe:duration-300" />
      )}
    </Button>
  )
}

export function App() {
  const current = usePage()
  const { status, offline } = useStatus()
  const [chosen, setChosen] = useState(() => localStorage.getItem("device") ?? "")

  const devices = status?.devices ?? []
  const online = devices.filter((d) => d.state === "device")
  // Fall back to the first online phone when the chosen one is gone.
  const serial = online.find((d) => d.serial === chosen)?.serial ?? online[0]?.serial

  const select = (next: string) => {
    localStorage.setItem("device", next)
    setChosen(next)
  }

  const Page = current.page
  const waiting = devices.find((d) => d.state === "unauthorized")

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild>
                <a href="#/connect">
                  <img src={logo} alt="" className="size-8 shrink-0" />
                  <span className="font-semibold">ADB Toolkit</span>
                </a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent><Navigation active={current.id} /></SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarRail />
      </Sidebar>

      <SidebarInset className="min-w-0">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger />
          <Separator orientation="vertical" className="data-vertical:h-4 data-vertical:self-center" />
          <h1 key={current.id} className="enter truncate font-heading text-base font-semibold">{current.title}</h1>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {status && (
              <Badge variant={status.mdns ? "secondary" : "destructive"} className="max-md:hidden">
                {status.mdns ? "mDNS ready" : "mDNS unavailable"}
              </Badge>
            )}
            <Select value={serial ?? ""} onValueChange={select} disabled={!online.length}>
              <SelectTrigger className="max-w-36 sm:max-w-64" aria-label="Device"><SelectValue placeholder="No device" /></SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {online.map((d) => (
                    <SelectItem key={d.serial} value={d.serial}>{d.model || d.serial} {d.wifi ? "(Wi-Fi)" : "(USB)"}</SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <ThemeToggle />
          </div>
        </header>

        <div className="flex flex-col gap-4 p-4 md:p-6">
          {offline && (
            <Alert variant="destructive">
              <AlertTitle>The toolkit server is not responding</AlertTitle>
              <AlertDescription>Start it again with "Start ADB QR.bat" or npm start.</AlertDescription>
            </Alert>
          )}
          {status && !status.adb && (
            <Alert variant="destructive">
              <AlertTitle>adb was not found</AlertTitle>
              <AlertDescription>Install Android platform-tools, add it to PATH, then restart this app.</AlertDescription>
            </Alert>
          )}
          {/* Keyed by page so each one slides in. */}
          <div key={current.id} className="enter flex min-w-0 flex-col gap-4">
            {!Page ? (
              <ConnectPage status={status} serial={serial} onSelect={select} />
            ) : serial ? (
              // Keyed by device so no page keeps another phone's data.
              <Page key={serial} serial={serial} />
            ) : (
              status && (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><SmartphoneIcon /></EmptyMedia>
                    <EmptyTitle>No device connected</EmptyTitle>
                    <EmptyDescription>
                      {waiting ? "Accept the debugging prompt on your phone to continue." : "Connect a phone to use this page."}
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    {waiting && (
                      <ActionButton variant="outline" onClick={() => act(() => post("permission/reauthorize"), "Check your phone")}>
                        Ask permission again
                      </ActionButton>
                    )}
                    <Button asChild><a href="#/connect">Connect a device</a></Button>
                  </EmptyContent>
                </Empty>
              )
            )}
          </div>
        </div>
      </SidebarInset>
      <PermissionDialog devices={devices} />
    </SidebarProvider>
  )
}
