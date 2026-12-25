import { useEffect, useState } from "react"
import { ShieldQuestionIcon, SmartphoneIcon } from "lucide-react"
import { ActionButton } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { act, post, setPermissionHandler, type Permission } from "@/lib/api"
import type { Device } from "@/lib/types"
import allowChanges from "../../docs/images/guides/allow-changes.svg"

type Request = { permission: Permission; detail: string; resolve: (retry: boolean) => void }

// Vendors name the switch differently.
const BRANDS = [
  { match: /oppo|realme|oneplus/i, name: "Oppo, Realme, OnePlus", step: 'Scroll to the bottom of Developer options and turn on "Disable permission monitoring".' },
  { match: /xiaomi|redmi|poco/i, name: "Xiaomi, Redmi, POCO", step: 'Turn on "USB debugging (Security settings)". It may ask you to sign in to your Mi account.' },
  { match: /vivo|iqoo/i, name: "Vivo, iQOO", step: 'Turn on "USB debugging (Security settings)".' },
]

const TITLES: Record<Permission["kind"], [string, string]> = {
  "security-settings": ["Allow this on your phone", "The phone blocked the action. It needs one more switch in Developer options."],
  install: ["The phone blocked the install", "Allow installs from this computer, then try again."],
  unauthorized: ["This computer is not allowed yet", "The phone has to approve this computer before adb can do anything."],
}

export function PermissionDialog({ devices }: { devices: Device[] }) {
  const [queue, setQueue] = useState<Request[]>([])

  useEffect(
    () => setPermissionHandler((permission, detail) => new Promise((resolve) => setQueue((q) => [...q, { permission, detail, resolve }]))),
    [],
  )

  const current = queue[0]
  if (!current) return null

  const answer = (retry: boolean) => {
    current.resolve(retry)
    setQueue((q) => q.slice(1))
  }

  const { kind, serial } = current.permission
  const brand = devices.find((d) => d.serial === serial || d.aliases?.includes(serial ?? ""))?.brand ?? ""
  const matching = BRANDS.filter((b) => b.match.test(brand))
  const [title, description] = TITLES[kind]

  return (
    <Dialog open onOpenChange={(open) => !open && answer(false)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldQuestionIcon />{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {kind === "security-settings" && (
          <>
            <img src={allowChanges} alt="Developer options with the permission switch turned on" className="mx-auto max-h-64" />
            <ul className="flex flex-col gap-2">
              {(matching.length ? matching : BRANDS).map((b) => (
                <li key={b.name}><span className="font-medium">{b.name}:</span> {b.step}</li>
              ))}
            </ul>
          </>
        )}
        {kind === "install" && (
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>Look at the phone and accept the install prompt if one is showing.</li>
            <li>On Xiaomi, turn on "Install via USB" in Developer options.</li>
          </ul>
        )}
        {kind === "unauthorized" && (
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>Unlock the phone.</li>
            <li>Tap "Allow" on the "Allow USB debugging?" prompt, and tick "Always allow".</li>
          </ul>
        )}

        <p className="rounded-lg bg-muted p-2 font-mono text-xs break-words whitespace-pre-wrap text-muted-foreground">{current.detail}</p>

        <DialogFooter>
          <Button variant="ghost" onClick={() => answer(false)}>Cancel</Button>
          {kind === "unauthorized" ? (
            <ActionButton variant="outline" onClick={() => act(() => post("permission/reauthorize"), "Check your phone")}>Show the prompt again</ActionButton>
          ) : (
            <ActionButton
              variant="outline"
              icon={<SmartphoneIcon data-icon="inline-start" />}
              onClick={() => act(() => post("permission/open", { serial }), "Developer options opened on the phone")}
            >
              Open on phone
            </ActionButton>
          )}
          <Button onClick={() => answer(true)}>Try again</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
