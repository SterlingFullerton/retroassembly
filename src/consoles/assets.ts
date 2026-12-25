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
  commit: '1bcde1dcda28ffc1f9bc434c503434cf921baf15',
  repository: 'cwmagnus/dolphin',
  sha256: '6d1b7cf33bc2dfb56e33d09a91436758891e18f053d89163d327a5b0eb25178b',
}
