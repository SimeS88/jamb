import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useI18n } from './i18n'
import { startFrost, startSnow } from './snow'

/** Christmas season: 20 November – 6 January (Sveta tri kralja). */
function inSeason(d = new Date()): boolean {
  const m = d.getMonth()
  const day = d.getDate()
  return (m === 10 && day >= 20) || m === 11 || (m === 0 && day <= 6)
}

function initialOn(): boolean {
  try {
    const stored = localStorage.getItem('jamb.christmas')
    if (stored === 'on') return true
    if (stored === 'off') return false
  } catch { /* storage blocked */ }
  return inSeason()
}

interface Xmas {
  on: boolean
  setOn: (v: boolean) => void
}

const XmasContext = createContext<Xmas>({ on: false, setOn: () => {} })

export function ChristmasProvider({ children }: { children: ReactNode }) {
  const [on, setOnState] = useState(initialOn)

  useEffect(() => {
    if (on) document.documentElement.dataset.xmas = ''
    else delete document.documentElement.dataset.xmas
  }, [on])

  const setOn = (v: boolean) => {
    setOnState(v)
    try { localStorage.setItem('jamb.christmas', v ? 'on' : 'off') } catch { /* ignore */ }
  }

  return (
    <XmasContext.Provider value={{ on, setOn }}>
      {children}
      {on && <Snowfall />}
      {on && <Frost />}
      {on && <FestiveBurst />}
    </XmasContext.Provider>
  )
}

export function useChristmas(): Xmas {
  return useContext(XmasContext)
}

/** Fired by the game when a roll lands five or more of a kind. */
export function celebrateJamb() {
  window.dispatchEvent(new CustomEvent('jamb:festive'))
}

const reducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Snowfall behind the page, settling into drifts on the panels' top edges. */
function Snowfall() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!ref.current || reducedMotion()) return
    return startSnow(ref.current)
  }, [])
  return <canvas ref={ref} className="snowfall" aria-hidden="true" />
}

/** Frosted window glass: ice ferns at the screen's edges and corners. */
function Frost() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!ref.current) return
    return startFrost(ref.current, !reducedMotion())
  }, [])
  return (
    <>
      <div className="frost-haze" aria-hidden="true" />
      <canvas ref={ref} className="frost" aria-hidden="true" />
    </>
  )
}

const BURST_ITEMS = ['🎁', '⭐', '❄️', '🔔', '🎄', '🍬', '❄️', '⭐', '🎁', '❄️', '🔔', '⭐']

/** "Ho ho ho!" moment when a roll shows a jamb. */
function FestiveBurst() {
  const { t } = useI18n()
  const [shot, setShot] = useState(0)

  useEffect(() => {
    let timer = 0
    const onFest = () => {
      setShot((s) => s + 1)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setShot(0), 2600)
    }
    window.addEventListener('jamb:festive', onFest)
    return () => {
      window.removeEventListener('jamb:festive', onFest)
      window.clearTimeout(timer)
    }
  }, [])

  if (!shot) return null
  return (
    <div className="festive-burst" key={shot} aria-live="polite">
      <div className="festive-text">🎅 {t('hohoho')}</div>
      {!reducedMotion() &&
        BURST_ITEMS.map((e, i) => (
          <span
            key={i}
            className="festive-bit"
            style={{
              ['--a' as string]: `${(360 / BURST_ITEMS.length) * i}deg`,
              ['--d' as string]: `${30 + (i % 3) * 9}vmin`,
            }}
          >
            {e}
          </span>
        ))}
    </div>
  )
}

/** Blinking string of fairy lights for the header. */
export function Garland() {
  return (
    <div className="garland" aria-hidden="true">
      {Array.from({ length: 18 }, (_, i) => (
        <span key={i} className={`bulb b${i % 4}`} />
      ))}
    </div>
  )
}
