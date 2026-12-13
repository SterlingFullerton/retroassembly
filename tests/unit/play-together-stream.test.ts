import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createFrameAllowance, getCopySize } from '#@/emulator/picture-copy.ts'
import { choosePicture, withGameSound, withStartingBitrate } from '#@/emulator/play-together.ts'

await describe('the copy of the game’s picture sent to a guest', async () => {
  await it('is the whole canvas while the picture’s place isn’t known', () => {
    assert.deepEqual(getCopySize(undefined, { height: 480, width: 640 }, { tallest: 720 }), {
      blocky: false,
      height: 480,
      sourceHeight: 480,
      sourceLeft: 0,
      sourceTop: 0,
      sourceWidth: 640,
      width: 640,
    })
  })

  await it('is the picture alone on a phone’s tall canvas', () => {
    // A picture across the top half of a 1080 by 2144 canvas
    const size = getCopySize(
      { aspect: 1080 / 1013, height: 1013 / 2144, left: 0, top: 0.05, width: 1 },
      { height: 2144, width: 1080 },
      { tallest: 720 },
    )
    assert.equal(size.sourceTop, 107)
    assert.equal(size.sourceWidth, 1080)
    assert.equal(size.sourceHeight, 1013)
    assert.equal(size.height, 720)
    assert.equal(size.width, 768)
  })

  await it('is no larger than the picture when it’s small, with no shortest', () => {
    const size = getCopySize(
      { aspect: 4 / 3, height: 0.5, left: 0.25, top: 0.25, width: 0.5 },
      { height: 480, width: 640 },
      { tallest: 720 },
    )
    assert.deepEqual([size.sourceLeft, size.sourceTop, size.width, size.height], [160, 120, 320, 240])
    assert.equal(size.blocky, false)
  })

  await it('is a small picture made a whole number of times larger, blocky, up to the shortest', () => {
    // A linked DS console's canvas, the picture all of it
    const console = getCopySize(undefined, { height: 384, width: 256 }, { shortest: 480, tallest: 720 })
    assert.deepEqual([console.width, console.height, console.blocky], [512, 768, true])
    // A Game Boy's 160 by 144, four times over
    const gameBoy = getCopySize(undefined, { height: 144, width: 160 }, { shortest: 480, tallest: 720 })
    assert.deepEqual([gameBoy.width, gameBoy.height, gameBoy.blocky], [640, 576, true])
    // One already tall enough is left as it is
    const tall = getCopySize(undefined, { height: 600, width: 800 }, { shortest: 480, tallest: 720 })
    assert.deepEqual([tall.width, tall.height, tall.blocky], [800, 600, false])
  })

  await it('is an even number of pixels each way', () => {
    const size = getCopySize(
      { aspect: 1, height: 0.5, left: 0, top: 0, width: 0.5 },
      { height: 3001, width: 1001 },
      { tallest: 720 },
    )
    assert.equal(size.width % 2, 0)
    assert.equal(size.height % 2, 0)
  })
})

await describe('a description marked to send the picture sharp from the start', async () => {
  const answer = [
    'v=0',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111',
    'a=rtpmap:111 opus/48000/2',
    'a=fmtp:111 minptime=10;useinbandfec=1',
    'm=video 9 UDP/TLS/RTP/SAVPF 96 97 102',
    'a=rtpmap:96 VP8/90000',
    'a=rtpmap:97 rtx/90000',
    'a=fmtp:97 apt=96',
    'a=rtpmap:102 H264/90000',
    'a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f',
    '',
  ].join('\r\n')
  const marked = withStartingBitrate(answer, 3000).split('\r\n')

  await it('marks each video format', () => {
    assert.ok(marked.includes('a=fmtp:96 x-google-start-bitrate=3000'))
    assert.ok(
      marked.includes(
        'a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f;x-google-start-bitrate=3000',
      ),
    )
    assert.equal(marked.indexOf('a=fmtp:96 x-google-start-bitrate=3000'), marked.indexOf('a=rtpmap:96 VP8/90000') + 1)
  })

  await it('leaves the sound and the resend format alone', () => {
    assert.ok(marked.includes('a=fmtp:111 minptime=10;useinbandfec=1'))
    assert.ok(marked.includes('a=fmtp:97 apt=96'))
  })

  await it('marks once, however often it’s asked', () => {
    assert.equal(withStartingBitrate(withStartingBitrate(answer, 3000), 3000), withStartingBitrate(answer, 3000))
  })
})

await describe('a description marked to send the game’s sound in stereo, at a rate for music', async () => {
  const answer = [
    'v=0',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111 63',
    'a=rtpmap:111 opus/48000/2',
    'a=fmtp:111 minptime=10;useinbandfec=1',
    'a=rtpmap:63 red/48000/2',
    'a=fmtp:63 111/111',
    'm=video 9 UDP/TLS/RTP/SAVPF 96',
    'a=rtpmap:96 VP8/90000',
    'a=fmtp:96 max-fs=12288',
    '',
  ].join('\r\n')
  const marked = withGameSound(answer).split('\r\n')

  await it('marks the Opus sound, as Chrome answers it', () => {
    assert.ok(marked.includes('a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000'))
  })

  await it('leaves other sound formats and the picture alone', () => {
    assert.ok(marked.includes('a=fmtp:63 111/111'))
    assert.ok(marked.includes('a=fmtp:96 max-fs=12288'))
  })

  await it('adds only what’s missing, as Firefox answers with stereo already', () => {
    const firefox = answer.replace('minptime=10;useinbandfec=1', 'maxplaybackrate=48000;stereo=1;useinbandfec=1')
    assert.ok(
      withGameSound(firefox)
        .split('\r\n')
        .includes('a=fmtp:111 maxplaybackrate=48000;stereo=1;useinbandfec=1;sprop-stereo=1;maxaveragebitrate=128000'),
    )
    assert.equal(withGameSound(withGameSound(answer)), withGameSound(answer))
  })
})

function sentIn(allowed: (time: number) => boolean, times: number[]) {
  return times.filter((time) => allowed(time)).length
}

await describe('how many frames a friend is sent', async () => {
  await it('sends every frame of a game at 60 a second, even when they come two at once', () => {
    const allowed = createFrameAllowance(0)
    const even = Array.from({ length: 600 }, (_, frame) => (frame * 1000) / 60)
    assert.equal(sentIn(allowed, even), 600)
    const paired = Array.from({ length: 600 }, (_, frame) => 10_000 + Math.floor(frame / 2) * (2000 / 60))
    assert.equal(sentIn(allowed, paired), 600)
  })

  await it('sends no more than about 62 a second of a paused emulator drawing 480', () => {
    const allowed = createFrameAllowance(0)
    const flood = Array.from({ length: 4800 }, (_, frame) => (frame * 1000) / 480)
    const sent = sentIn(allowed, flood)
    assert.ok(sent >= 615 && sent <= 625, `${sent} in 10 seconds`)
  })
})

await describe('what the picture keeps as the network falls short', async () => {
  await it('stays sharp while the browser can send plenty and keeps up', () => {
    const next = choosePicture()
    for (let check = 0; check < 20; check += 1) {
      assert.equal(next({ keptUp: 1, target: 2_500_000 }), 'maintain-resolution')
    }
  })

  await it('turns smooth after two checks running short of bitrate, not one', () => {
    const next = choosePicture()
    assert.equal(next({ target: 400_000 }), 'maintain-resolution')
    assert.equal(next({ target: 2_500_000 }), 'maintain-resolution')
    assert.equal(next({ target: 400_000 }), 'maintain-resolution')
    assert.equal(next({ target: 400_000 }), 'maintain-framerate')
  })

  await it('turns smooth when the encoder drops frames, whatever the estimate', () => {
    const next = choosePicture()
    next({ keptUp: 0.5, target: 2_500_000 })
    assert.equal(next({ keptUp: 0.6, target: 2_500_000 }), 'maintain-framerate')
  })

  await it('turns sharp again only after five checks of plenty, kept up with', () => {
    const next = choosePicture()
    next({ target: 300_000 })
    next({ target: 300_000 })
    for (let check = 0; check < 4; check += 1) {
      assert.equal(next({ keptUp: 1, target: 2_400_000 }), 'maintain-framerate')
    }
    assert.equal(next({ keptUp: 0.7, target: 2_400_000 }), 'maintain-framerate')
    for (let check = 0; check < 4; check += 1) {
      assert.equal(next({ keptUp: 1, target: 2_400_000 }), 'maintain-framerate')
    }
    assert.equal(next({ keptUp: 1, target: 2_400_000 }), 'maintain-resolution')
  })

  await it('stays smooth for good once the encoder fell behind with the network to spare', () => {
    const next = choosePicture()
    next({ keptUp: 0.6, target: 2_500_000 })
    assert.equal(next({ keptUp: 0.62, target: 2_500_000 }), 'maintain-framerate')
    for (let check = 0; check < 60; check += 1) {
      assert.equal(next({ keptUp: 1, target: 2_500_000 }), 'maintain-framerate')
    }
  })

  await it('is tried sharp again after twenty checks kept smooth with the estimate short', () => {
    const next = choosePicture()
    next({ keptUp: 1, target: 500_000 })
    assert.equal(next({ keptUp: 1, target: 500_000 }), 'maintain-framerate')
    for (let check = 0; check < 19; check += 1) {
      assert.equal(next({ keptUp: 1, target: 500_000 }), 'maintain-framerate')
    }
    assert.equal(next({ keptUp: 1, target: 500_000 }), 'maintain-resolution')
    // The estimate isn't looked at while it grows
    for (let check = 0; check < 3; check += 1) {
      assert.equal(next({ keptUp: 1, target: 600_000 }), 'maintain-resolution')
    }
    for (let check = 0; check < 30; check += 1) {
      assert.equal(next({ keptUp: 1, target: 2_500_000 }), 'maintain-resolution')
    }
  })

  await it('is not tried sharp on a network short of what a small picture is sent at', () => {
    const next = choosePicture()
    next({ keptUp: 1, target: 300_000 })
    for (let check = 0; check < 100; check += 1) {
      assert.equal(next({ keptUp: 1, target: 300_000 }), 'maintain-framerate')
    }
  })

  await it('waits twice as long to try again when a try fell short', () => {
    const next = choosePicture()
    function until(kept: string, target: number, keptUp = 1) {
      let checks = 1
      while (next({ keptUp, target }) !== kept) {
        checks += 1
      }
      return checks
    }
    until('maintain-framerate', 500_000)
    assert.equal(until('maintain-resolution', 500_000), 20)
    // Smaller till the next try, which waits twice as long
    assert.equal(until('smaller', 500_000), 5)
    assert.equal(until('maintain-resolution', 500_000), 40)
    // Falling behind while the estimate isn't looked at is a try that fell short too
    assert.equal(until('smaller', 500_000, 0.6), 2)
    assert.equal(until('maintain-resolution', 500_000), 80)
  })

  await it('is sharp again from smaller once a try holds', () => {
    const next = choosePicture()
    next({ keptUp: 1, target: 500_000 })
    for (let check = 0; check < 20; check += 1) {
      next({ keptUp: 1, target: 500_000 })
    }
    for (let check = 0; check < 5; check += 1) {
      next({ keptUp: 1, target: 500_000 })
    }
    assert.equal(next({ keptUp: 1, target: 500_000 }), 'smaller')
    for (let check = 0; check < 39; check += 1) {
      next({ keptUp: 1, target: 500_000 })
    }
    assert.equal(next({ keptUp: 1, target: 500_000 }), 'maintain-resolution')
    for (let check = 0; check < 30; check += 1) {
      assert.equal(next({ keptUp: 1, target: 2_500_000 }), 'maintain-resolution')
    }
  })

  await it('is tried sharp again even when the encoder had fallen behind', () => {
    const next = choosePicture()
    next({ keptUp: 0.6, target: 2_500_000 })
    assert.equal(next({ keptUp: 0.6, target: 2_500_000 }), 'maintain-framerate')
    for (let check = 0; check < 19; check += 1) {
      assert.equal(next({ keptUp: 1, target: 500_000 }), 'maintain-framerate')
    }
    assert.equal(next({ keptUp: 1, target: 500_000 }), 'maintain-resolution')
  })

  await it('gives the estimate a few checks to grow again once the network is plentiful', () => {
    const next = choosePicture()
    next({ keptUp: 1, target: 800_000 })
    assert.equal(next({ keptUp: 1, target: 800_000 }), 'maintain-framerate')
    for (let check = 0; check < 4; check += 1) {
      next({ keptUp: 1, target: 2_300_000 })
    }
    assert.equal(next({ keptUp: 1, target: 2_300_000 }), 'maintain-resolution')
    // Made sharp, Chrome's estimate falls for a moment
    for (let check = 0; check < 3; check += 1) {
      assert.equal(next({ keptUp: 1, target: 845_000 }), 'maintain-resolution')
    }
    for (let check = 0; check < 30; check += 1) {
      assert.equal(next({ keptUp: 1, target: 1_500_000 }), 'maintain-resolution')
    }
  })

  await it('waits twice as long for a plentiful network when it fell short soon after', () => {
    const next = choosePicture()
    function until(kept: string, target: number) {
      let checks = 1
      while (next({ keptUp: 1, target }) !== kept) {
        checks += 1
      }
      return checks
    }
    until('maintain-framerate', 800_000)
    assert.equal(until('maintain-resolution', 2_300_000), 5)
    assert.equal(until('maintain-framerate', 800_000), 5)
    assert.equal(until('maintain-resolution', 2_300_000), 10)
    assert.equal(until('maintain-framerate', 800_000), 5)
    assert.equal(until('maintain-resolution', 2_300_000), 20)
  })

  await it('stays as it is with nothing to go by', () => {
    const next = choosePicture()
    for (let check = 0; check < 10; check += 1) {
      assert.equal(next({}), 'maintain-resolution')
    }
  })
})
