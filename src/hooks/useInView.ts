import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

// Reveals once and stays revealed — no re-hide on scroll-out, so scrolling
// back up never re-triggers a fade and feels calmer than a toggling reveal.
export default function useInView<T extends HTMLElement>(threshold = 0.15): {
  ref: RefObject<T | null>
  inView: boolean
} {
  const ref = useRef<T>(null)
  // Environments without IntersectionObserver start revealed rather than
  // stuck invisible forever (computed once at init, not via an effect).
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    const node = ref.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setInView(true)
          observer.disconnect()
        }
      },
      { threshold },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [threshold])

  return { ref, inView }
}
