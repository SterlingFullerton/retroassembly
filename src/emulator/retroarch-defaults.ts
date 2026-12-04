import type { Nostalgist } from 'nostalgist'

type RetroarchConfig = Partial<NonNullable<Parameters<typeof Nostalgist.prepare>[0]['retroarchConfig']>>

// RetroArch's settings for every game the app starts, and for the device test's stress tests, which run as games do

export const defaultRetroarchConfig: RetroarchConfig = {
  fastforward_ratio: 10,
  // RetroArch would otherwise freeze while the page is hidden, before the game can be saved. The page pauses it then
  pause_nonactive: false,
  rewind_granularity: 4,
  rgui_menu_color_theme: 1,
  run_ahead_frames: 1,
  video_gpu_screenshot: true,
  // @ts-expect-error this option is not yet listed in types
  video_viewport_bias_y: 0.1,
}
