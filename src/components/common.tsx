import { useState, type ComponentProps, type ReactNode } from "react"
import { RefreshCwIcon, TriangleAlertIcon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useApi } from "@/hooks/use-api"

type ActionButtonProps = Omit<ComponentProps<typeof Button>, "onClick"> & {
  icon?: ReactNode
  onClick: () => unknown
}

/** A button that shows a spinner while its async work runs. */
export function ActionButton({ icon, onClick, disabled, children, ...props }: ActionButtonProps) {
  const [busy, setBusy] = useState(false)
  return (
    <Button
      {...props}
      disabled={busy || disabled}
      onClick={async () => {
        setBusy(true)
        try {
          await onClick()
        } finally {
          setBusy(false)
        }
      }}
    >
      {busy ? <Spinner data-icon="inline-start" /> : icon}
      {children}
    </Button>
  )
}

type ConfirmProps = {
  trigger?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  title: string
  description: ReactNode
  action: string
  destructive?: boolean
  onConfirm: () => unknown
}

export function Confirm({ trigger, open, onOpenChange, title, description, action, destructive = true, onConfirm }: ConfirmProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {trigger && <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>}
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription className="break-words">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant={destructive ? "destructive" : "default"} onClick={() => void onConfirm()}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function ErrorAlert({ message }: { message?: string }) {
  if (!message) return null
  return (
    <Alert variant="destructive">
      <TriangleAlertIcon />
      <AlertTitle>Something went wrong</AlertTitle>
      <AlertDescription className="break-words whitespace-pre-wrap">{message}</AlertDescription>
    </Alert>
  )
}

export function RefreshButton({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return (
    <Button variant="outline" size="icon" onClick={onClick} disabled={loading} aria-label="Refresh">
      {loading ? <Spinner /> : <RefreshCwIcon />}
    </Button>
  )
}

export function Output({ children }: { children: ReactNode }) {
  return (
    <pre className="max-h-96 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs break-words whitespace-pre-wrap">
      {children}
    </pre>
  )
}

/** Package name suggestions for any input with list="packages". */
export function PackageOptions({ serial }: { serial: string }) {
  const { data } = useApi<{ apps: { name: string; system: boolean }[] }>("apps", { serial })
  return (
    <datalist id="packages">
      {data?.apps.map((a) => <option key={a.name} value={a.name} />)}
    </datalist>
  )
}
