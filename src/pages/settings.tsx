import { useState } from "react"
import { PowerIcon, RotateCcwIcon } from "lucide-react"
import { ActionButton, Confirm, ErrorAlert } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useApi } from "@/hooks/use-api"
import { act, post } from "@/lib/api"

type Settings = {
  animation: string
  rotation: string
  display: { size: string | null; overrideSize: string | null; density: string | null; overrideDensity: string | null }
  toggles: Record<"stayAwake" | "showTouches" | "pointerLocation", boolean>
}

const TOGGLES = [
  ["stayAwake", "Stay awake while charging"],
  ["showTouches", "Show touches"],
  ["pointerLocation", "Show pointer location"],
] as const

const REBOOTS = [
  { mode: "system", label: "Reboot", warning: "The phone restarts. Wireless debugging may need to be reconnected." },
  { mode: "recovery", label: "Recovery mode", warning: "The phone restarts into recovery. adb stops working until you leave recovery from the phone's buttons." },
  { mode: "bootloader", label: "Bootloader", warning: "The phone restarts into the bootloader. adb stops working there; use the phone's buttons to boot normally." },
]

function Display({ serial, settings, onChanged }: { serial: string; settings: Settings; onChanged: () => void }) {
  const { display } = settings
  const [size, setSize] = useState("")
  const [density, setDensity] = useState("")
  const apply = async (body: object, success: string) => {
    if (await act(() => post("device/display", { serial, ...body }), success)) onChanged()
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Resolution and density</CardTitle>
        <CardDescription>
          Physical: {display.size} at {display.density} dpi.
          {(display.overrideSize || display.overrideDensity) && ` Now: ${display.overrideSize ?? display.size} at ${display.overrideDensity ?? display.density} dpi.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="size">Resolution</FieldLabel>
            <Input id="size" placeholder={display.size ?? "1080x2400"} value={size} onChange={(e) => setSize(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="density">Density (dpi)</FieldLabel>
            <Input id="density" inputMode="numeric" placeholder={display.density ?? "420"} value={density} onChange={(e) => setDensity(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Confirm
              trigger={<Button disabled={!size && !density}>Apply</Button>}
              title="Change the phone's display?"
              description="An unusual value can make the screen hard to use. Reset below restores the original."
              action="Apply"
              destructive={false}
              onConfirm={() => apply({ size: size.trim(), density: density.trim() }, "Display updated")}
            />
            <ActionButton variant="outline" icon={<RotateCcwIcon data-icon="inline-start" />} onClick={() => apply({ reset: true }, "Display reset")}>Reset</ActionButton>
          </div>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

export function SettingsPage({ serial }: { serial: string }) {
  const { data, error, reload } = useApi<Settings>("device/settings", { serial })

  const change = async (path: string, body: object) => {
    await act(() => post(path, { serial, ...body }), "Saved")
    reload()
  }

  return (
    <div className="flex flex-col gap-4">
      <ErrorAlert message={error} />
      <div className="stagger grid items-start gap-4 lg:grid-cols-2">
        {data ? <Display serial={serial} settings={data} onChanged={reload} /> : !error && <Skeleton className="h-64" />}
        {data && (
          <Card>
            <CardHeader>
              <CardTitle>Behavior</CardTitle>
              <CardDescription>Some phones also need "USB debugging (Security settings)" for these.</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field>
                  <FieldLabel>Rotation</FieldLabel>
                  <ToggleGroup type="single" variant="outline" spacing={0} value={data.rotation} onValueChange={(v) => v && change("device/rotation", { value: v })}>
                    <ToggleGroupItem value="auto">Auto</ToggleGroupItem>
                    <ToggleGroupItem value="0">0°</ToggleGroupItem>
                    <ToggleGroupItem value="1">90°</ToggleGroupItem>
                    <ToggleGroupItem value="2">180°</ToggleGroupItem>
                    <ToggleGroupItem value="3">270°</ToggleGroupItem>
                  </ToggleGroup>
                </Field>
                <Field>
                  <FieldLabel>Animation speed scale</FieldLabel>
                  <ToggleGroup type="single" variant="outline" spacing={0} value={data.animation} onValueChange={(v) => v && change("device/animations", { scale: Number(v) })}>
                    <ToggleGroupItem value="0">Off</ToggleGroupItem>
                    <ToggleGroupItem value="0.5">0.5×</ToggleGroupItem>
                    <ToggleGroupItem value="1">1×</ToggleGroupItem>
                    <ToggleGroupItem value="1.5">1.5×</ToggleGroupItem>
                    <ToggleGroupItem value="2">2×</ToggleGroupItem>
                  </ToggleGroup>
                </Field>
                {TOGGLES.map(([name, label]) => (
                  <Field key={name} orientation="horizontal">
                    <FieldLabel htmlFor={name}>{label}</FieldLabel>
                    <Switch id={name} checked={data.toggles[name]} onCheckedChange={(value) => change("device/toggle", { name, value })} />
                  </Field>
                ))}
              </FieldGroup>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle>Power</CardTitle>
            <CardDescription>Restart the phone.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {REBOOTS.map(({ mode, label, warning }) => (
              <Confirm
                key={mode}
                trigger={<Button variant="outline"><PowerIcon data-icon="inline-start" />{label}</Button>}
                title={`${label}?`}
                description={warning}
                action={label}
                onConfirm={() => act(() => post("device/power", { serial, mode }), "Rebooting")}
              />
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
