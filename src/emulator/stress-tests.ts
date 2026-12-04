// The stress tests the app ships, one for each console it has one for (see benchmarks/README.md): a program that loads
// its console's emulator as heavily as a demanding game, steadily, so a few seconds of it measure how well a device
// runs that console. They're served from the app's own files

/** Each console's stress test, by the file's name under /stress-tests/. A console sold under two names shares one */
export const stressTests: Partial<Record<string, string>> = {
  atari2600: 'atari2600.a26',
  atari5200: 'atari5200.a52',
  atari7800: 'atari7800.a78',
  atarilynx: 'atarilynx.lnx',
  channelf: 'channelf.bin',
  colecovision: 'colecovision.col',
  famicom: 'nes.nes',
  fds: 'fds.fds',
  gamegear: 'gamegear.gg',
  gb: 'gb.gb',
  gba: 'gba.gba',
  gbc: 'gbc.gbc',
  genesis: 'genesis.md',
  megadrive: 'genesis.md',
  n64: 'n64.z64',
  nds: 'nds.nds',
  nes: 'nes.nes',
  ngp: 'ngp.ngp',
  ngpc: 'ngpc.ngc',
  odyssey2: 'odyssey2.bin',
  pcengine: 'pcengine.pce',
  psp: 'psp.iso',
  psx: 'psx.chd',
  sega32x: 'sega32x.32x',
  sfc: 'snes.sfc',
  'sg-1000': 'sg-1000.sg',
  sms: 'sms.sms',
  snes: 'snes.sfc',
  vb: 'vb.vb',
  videopac: 'odyssey2.bin',
  wonderswan: 'wonderswan.ws',
  wonderswancolor: 'wonderswancolor.wsc',
}

/** Where a console's stress test is served from, if it has one */
export function getStressTestUrl(platform: string) {
  const file = stressTests[platform]
  return file ? `/stress-tests/${file}` : undefined
}
