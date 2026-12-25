import { useRef, type PointerEvent } from "react"

type Point = { x: number; y: number; at: number }
type Size = [width: number, height: number]

/** Turns clicks, drags and holds on a picture of the screen into taps and swipes in phone pixels. */
export function useGesture(sizeOf: (element: HTMLElement) => Size, send: (input: object) => void) {
  const down = useRef<Point>(undefined)

  const at = (e: PointerEvent<HTMLElement>): Point => {
    const box = e.currentTarget.getBoundingClientRect()
    const [width, height] = sizeOf(e.currentTarget)
    const clamp = (value: number, max: number) => Math.min(max - 1, Math.max(0, Math.round(value)))
    return {
      x: clamp(((e.clientX - box.left) / box.width) * width, width),
      y: clamp(((e.clientY - box.top) / box.height) * height, height),
      at: performance.now(),
    }
  }

  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      down.current = at(e)
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const from = down.current
      down.current = undefined
      if (!from) return
      const to = at(e)
      const held = Math.round(to.at - from.at)
      if (Math.hypot(to.x - from.x, to.y - from.y) < 20 && held < 500) send({ type: "tap", x: from.x, y: from.y })
      // A swipe that goes nowhere is how adb does a long press.
      else send({ type: "swipe", x1: from.x, y1: from.y, x2: to.x, y2: to.y, duration: Math.min(10000, Math.max(100, held)) })
    },
    onPointerCancel: () => { down.current = undefined },
  }
}
