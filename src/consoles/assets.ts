// The one copy of the versions of the files emulators need from the CDN. Emulator addresses, the offline cache's
// allowlist and the offline downloader all read from here, so they can't disagree

/**
 * RetroArch's official browser build, from libretro's build server. The emulators the app uses are packed from it into
 * public/cores (scripts/retroarch-cores.ts) and served by the app itself
 */
export const officialRetroArch = {
  sha256: '00e17fda8792ee15a9d9ea4fc769e9f937e525c722ae10dabba2c993941f55f4',
  url: 'https://buildbot.libretro.com/stable/1.22.2/emscripten/RetroArch.7z',
  version: '1.22.2',
}

/** Shaders, on GitHub */
export const shadersRepository = {
  repository: 'libretro/glsl-shaders',
  version: '468f67b6f6788e2719d1dd28dfb2c9b7c3db3cc7',
}

/**
 * The Dolphin web player, the GameCube's and Wii's emulator, shipped with the app as src/assets/cores/dolphin_player.zip
 * (scripts/cores/pack-dolphin.ts): the zip's fingerprint, which names the folder it's served from, and the commit of
 * the port it was built from
 */
export const dolphinPlayer = {
  commit: '7490602c86afde00566cac78b3d448695482cb4c',
  repository: 'cwmagnus/dolphin',
  sha256: '2cb4d320dfa9b20a4bc4217776f9a19cd1ae1928b5a065a0ae2f7ff8a2d63021',
}
