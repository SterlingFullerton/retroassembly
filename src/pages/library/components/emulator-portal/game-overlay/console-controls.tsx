import { type ReactNode, type RefObject, useRef } from 'react'
import { ArcadeControls } from './arcade-controls.tsx'
import { Atari2600Controls } from './atari2600-controls.tsx'
import { Atari5200Controls } from './atari5200-controls.tsx'
import { Atari7800Controls } from './atari7800-controls.tsx'
import { ChannelFControls } from './channelf-controls.tsx'
import { ColecoVisionControls } from './colecovision-controls.tsx'
import { DSControls } from './ds-controls.tsx'
import { GbControls } from './gb-controls.tsx'
import { GbaControls } from './gba-controls.tsx'
import { GenericControls } from './generic-controls.tsx'
import { GenesisControls } from './genesis-controls.tsx'
import { GwControls } from './gw-controls.tsx'
import { LynxControls } from './lynx-controls.tsx'
import { N64Controls } from './n64-controls.tsx'
import { NesControls } from './nes-controls.tsx'
import { NgpControls } from './ngp-controls.tsx'
import { Odyssey2Controls } from './odyssey2-controls.tsx'
import { PcEngineControls } from './pce-controls.tsx'
import { PspControls } from './psp-controls.tsx'
import { PsxControls } from './psx-controls.tsx'
import { GameGearControls, MasterSystemControls } from './sms-controls.tsx'
import { SnesControls } from './snes-controls.tsx'
import { VbControls } from './vb-controls.tsx'
import { WonderSwanControls } from './wonderswan-controls.tsx'

interface ConsoleControlsProps {
  /** Whether Select inserts a coin, on the generic controls of an arcade emulator */
  coin?: boolean
  /** The game's emulator: the Disk System's flip button works its own way for each */
  core?: string
  /** Which console's controls: the name its setup gives them */
  kind: string
  /** Whether the ColecoVision's or Atari 5200's keypad is open, and what closes it */
  keypadOpen?: boolean
  onKeypadClose?: () => void
  /** Given the top of the controls where a game is kept above them in portrait: the DS's, Lynx's and WonderSwan's */
  top?: RefObject<HTMLDivElement | null>
  /** Hidden rather than taken away, while the player has the on-screen controls switched off */
  visible?: boolean
}

function ignore() {
  // No keypad to close
}

/**
 * One console's on-screen controls, by name, wherever a session is: a game being played, or a stand-in for one. The
 * generic RetroPad for 'generic', and for a name no console has, so a game can always be played by touch
 */
export function ConsoleControls({
  coin = false,
  core = 'fceumm',
  keypadOpen = false,
  kind,
  onKeypadClose = ignore,
  top: given,
  visible = true,
}: Readonly<ConsoleControlsProps>) {
  const own: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null)
  const top = given ?? own
  const keypad = { keypadOpen, onKeypadClose }
  const all: Record<string, ReactNode> = {
    arcade: <ArcadeControls visible={visible} />,
    atari2600: <Atari2600Controls visible={visible} />,
    atari5200: <Atari5200Controls {...keypad} visible={visible} />,
    atari7800: <Atari7800Controls visible={visible} />,
    channelf: <ChannelFControls visible={visible} />,
    colecovision: <ColecoVisionControls {...keypad} visible={visible} />,
    ds: <DSControls controls={top} visible={visible} />,
    fds: <NesControls diskCore={core} visible={visible} />,
    gamegear: <GameGearControls visible={visible} />,
    gb: <GbControls visible={visible} />,
    gba: <GbaControls visible={visible} />,
    genesis: <GenesisControls visible={visible} />,
    gw: <GwControls visible={visible} />,
    lynx: <LynxControls top={top} visible={visible} />,
    mastersystem: <MasterSystemControls visible={visible} />,
    n64: <N64Controls visible={visible} />,
    nes: <NesControls visible={visible} />,
    ngp: <NgpControls visible={visible} />,
    odyssey2: <Odyssey2Controls visible={visible} />,
    pcengine: <PcEngineControls visible={visible} />,
    psp: <PspControls visible={visible} />,
    psx: <PsxControls visible={visible} />,
    snes: <SnesControls visible={visible} />,
    vb: <VbControls visible={visible} />,
    wonderswan: <WonderSwanControls top={top} visible={visible} />,
  }
  return all[kind] ?? <GenericControls coin={coin} visible={visible} />
}

/** Whether a console's controls go by this name */
export function hasConsoleControls(kind: string) {
  return consoleControlKinds.has(kind)
}

const consoleControlKinds = new Set([
  'arcade',
  'atari2600',
  'atari5200',
  'atari7800',
  'channelf',
  'colecovision',
  'ds',
  'fds',
  'gamegear',
  'gb',
  'gba',
  'generic',
  'genesis',
  'gw',
  'lynx',
  'mastersystem',
  'n64',
  'nes',
  'ngp',
  'odyssey2',
  'pcengine',
  'psp',
  'psx',
  'snes',
  'vb',
  'wonderswan',
])
