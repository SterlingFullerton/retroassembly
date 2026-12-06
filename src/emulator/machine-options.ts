import { coreOptionsMap } from '#@/constants/core.ts'

// An emulator's options that decide which machine it emulates: the model, the region, the BIOS, what's plugged in. A
// snapshot is of that machine, and loaded into another it can hang the emulator (a Genesis snapshot made as an
// SG-1000 does, loaded as a Mega Drive) with the page along with it. So a snapshot is kept with these as they were,
// and loaded under them. Options that only change speed or the picture are left to each device
const machineOptionNames: Record<string, string[]> = {
  a5200: ['a5200_bios'],
  fbneo: ['fbneo-neogeo-mode'],
  fceumm: ['fceumm_region'],
  gambatte: ['gambatte_gb_hwmode'],
  gearboy: ['gearboy_model'],
  genesis_plus_gx: ['genesis_plus_gx_system_hw', 'genesis_plus_gx_region_detect', 'genesis_plus_gx_vdp_mode'],
  mame2003_plus: ['mame2003-plus_neogeo_bios', 'mame2003-plus_stv_bios'],
  mgba: ['mgba_gb_model', 'mgba_use_bios'],
  nestopia: ['nestopia_favored_system'],
  pcsx_rearmed: ['pcsx_rearmed_region', 'pcsx_rearmed_bios'],
  picodrive: ['picodrive_region', 'picodrive_smstype', 'picodrive_smsmapper', 'picodrive_ramcart'],
  ppsspp: ['ppsspp_psp_model'],
  snes9x: ['snes9x_region'],
  vba_next: ['vbanext_bios'],
}

export type MachineOptions = Record<string, string>

function defaultOf(core: string, name: string) {
  const option = coreOptionsMap[core]?.find((each) => each.name === name)
  return option?.defaultOption ?? option?.options[0]
}

/**
 * The machine an emulator emulates when started with `config`: each of its machine options with its value, the
 * default where `config` has none. Nothing for an emulator with no such options
 */
export function getMachineOptions(
  core: string,
  config: Record<string, unknown> | undefined,
): MachineOptions | undefined {
  const names = machineOptionNames[core]
  if (!names) {
    return
  }
  const machine: MachineOptions = {}
  for (const name of names) {
    const value = config?.[name] ?? defaultOf(core, name)
    if (typeof value === 'string') {
      machine[name] = value
    }
  }
  return machine
}

/**
 * The machine a snapshot was made on, from the options kept with it: nothing for a snapshot kept without them (one
 * from before they were), which is loaded as it always was
 */
export function getSnapshotMachine(
  core: string,
  kept: null | Record<string, string> | undefined,
): MachineOptions | undefined {
  return kept && Object.keys(kept).length > 0 ? getMachineOptions(core, kept) : undefined
}

export function isSameMachine(one: MachineOptions | undefined, other: MachineOptions | undefined) {
  const names = new Set([...Object.keys(one ?? {}), ...Object.keys(other ?? {})])
  return [...names].every((name) => one?.[name] === other?.[name])
}
