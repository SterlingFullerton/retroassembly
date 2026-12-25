import { usePerfOverlay } from '#@/pages/library/hooks/use-perf-overlay.ts'
import { Row, Section } from '../game-overlay/perf-readout.tsx'

// The performance overlay over a GameCube or Wii game: the numbers the Dolphin player sends every few seconds, in the
// style of every game's readout, in English as it is. In the top right corner, as the menu's button has the top left.
// It never takes a click
const readoutBox =
  'right-safe-offset-2 top-safe-offset-2 absolute w-44 rounded-md bg-black/80 px-2.5 py-2 font-mono text-[11px] leading-normal text-neutral-100'

export function DolphinPerfReadout({ stats }: Readonly<{ stats?: { fps: number; speed: number; vps: number } }>) {
  const [enabled] = usePerfOverlay()
  if (!enabled || !stats) {
    return null
  }
  return (
    <div className='pointer-events-none!'>
      <div className={readoutBox} data-testid='dolphin-perf-readout'>
        <Section title='Dolphin'>
          <Row label='fps'>{Math.round(stats.fps)}</Row>
          <Row label='vps'>{Math.round(stats.vps)}</Row>
          <Row label='speed'>{Math.round(stats.speed * 100)}%</Row>
        </Section>
      </div>
    </div>
  )
}
