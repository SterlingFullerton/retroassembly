import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { failureWordsFor, isGameGone, isNASCode } from '#@/emulator/nas-games.ts'
import { standardButton } from '#@/input/guest-pad.ts'
import {
  getRotationKey,
  holdKey,
  holdsShortcut,
  isAway,
  remapController,
  serverGameTitle,
} from '#@/pages/library/join/controller.ts'

function pad(pressed: number[]) {
  return {
    axes: [0.5, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: pressed.includes(index) })),
  }
}

function heldIn(source: { buttons?: readonly { pressed: boolean }[] } | undefined) {
  return (source?.buttons ?? []).flatMap((button, index) => (button.pressed ? [index] : []))
}

await describe('the join page', async () => {
  await it('tells a game on the server by the zero its code starts with', () => {
    assert.ok(isNASCode('0K7M2P'))
    assert.ok(!isNASCode('K7M2PQ'))
  })

  await it('says what went wrong in the player’s words, by the server’s code', () => {
    assert.equal(failureWordsFor({ code: 'server_full', message: 'full' }), 'nasGames.full')
    assert.equal(failureWordsFor({ detail: { data: { code: 'server_one_game' } } }), 'join.gameLimit')
    assert.equal(failureWordsFor({ code: 'server_unreachable' }), 'join.serverUnavailable')
    assert.equal(failureWordsFor({ code: 'server_game_not_found' }), 'playTogether.notFound')
    assert.ok(isGameGone({ code: 'server_game_not_found' }))
    assert.equal(failureWordsFor(new TypeError('Failed to fetch')), 'join.serverUnreachable')
    assert.equal(failureWordsFor({ detail: { data: { code: 'together_joining' } } }), 'join.someoneJoining')
    assert.equal(failureWordsFor({ code: 'together_answered' }), 'join.alreadyJoined')
    assert.equal(failureWordsFor({ message: 'something new' }), undefined)
    assert.equal(failureWordsFor({ code: 'something_new' }), undefined)
  })

  await it('plays a controller as it is where the player hasn’t set its buttons', () => {
    const controller = pad([0, 12])
    assert.equal(remapController(controller, undefined), controller)
  })

  await it('moves a controller’s buttons to where the player set them in Settings', () => {
    // A pad whose bottom face button reports as 2 and whose top one as 0
    const mapping = {
      input_player1_b_btn: '2',
      input_player1_l1_btn: '6',
      input_player1_l2_btn: '4',
      input_player1_y_btn: '0',
    }
    const remapped = remapController(pad([2, 6]), mapping)
    assert.deepEqual(
      heldIn(remapped),
      [standardButton.b, standardButton.l].toSorted((a, b) => a - b),
    )
    assert.deepEqual(remapped?.axes, [0.5, 0, 0, 0])
  })

  await it('knows the pause buttons are held by the controller’s settings', () => {
    const mapping = { input_player1_l1_btn: '4', input_player1_r1_btn: '5' }
    assert.ok(holdsShortcut(pad([4, 5]).buttons, 'L1 + R1', mapping))
    assert.ok(!holdsShortcut(pad([4]).buttons, 'L1 + R1', mapping))
  })

  await it('names a game on the server as the library does, keeping a period in its name', () => {
    assert.equal(serverGameTitle('Dr. Kawashima’s Brain Training', 'nds'), 'Dr. Kawashima’s Brain Training')
    assert.equal(serverGameTitle('Mr. Driller - Drill Spirits (USA).nds', 'nds'), 'Mr. Driller - Drill Spirits')
    assert.equal(serverGameTitle('Mr. Driller - Drill Spirits (USA).nds'), 'Mr. Driller - Drill Spirits')
  })

  await it('keeps a DS game’s turning under the game in the library, where the invitation says which', () => {
    const game = { controls: 'ds', platform: 'nds', title: 'Brain Age' }
    // A game on the server, a linked console whose friend has the game, and one whose friend hasn't
    assert.equal(getRotationKey({ ...game, playRom: 'played', rom: 'hosted' }), 'played')
    assert.equal(getRotationKey({ ...game, rom: 'hosted', save: { rom: 'own' } }), 'own')
    assert.equal(getRotationKey({ ...game, rom: 'hosted', save: {} }), 'hosted')
  })

  await it('keeps the turning of a DS game shared by a person under its console and name', () => {
    assert.equal(getRotationKey({ controls: 'ds', platform: 'nds', title: 'Brain Age' }), 'nds:Brain Age')
    assert.equal(getRotationKey({ controls: 'ds', title: 'Brain Age' }), 'nds:Brain Age')
  })

  await it('turns no other console’s game', () => {
    assert.equal(getRotationKey({ controls: 'gba', platform: 'gba', playRom: 'played', title: 'Wario' }), undefined)
  })

  await it('plays nothing once the player has left the page', () => {
    assert.ok(!isAway({ hasFocus: () => true, visibilityState: 'visible' }))
    // Another window in front: a controller's buttons may read as they were when the player left
    assert.ok(isAway({ hasFocus: () => false, visibilityState: 'visible' }))
    assert.ok(isAway({ hasFocus: () => true, visibilityState: 'hidden' }))
  })

  await it('holds a key until it is let go, another key pressed meanwhile or not', () => {
    const inputs = {
      buttons: new Map([
        ['x', 'a' as const],
        ['left', 'left' as const],
      ]),
      sticks: new Map([['i', [1, -1] as [number, number]]]),
    }
    const held = new Set<'a' | 'left'>()
    const stickHeld = new Set<string>()
    assert.ok(holdKey({ down: true, keyName: 'x', menuOpen: false }, inputs, { held, stickHeld }))
    assert.ok(holdKey({ down: true, keyName: 'left', menuOpen: false }, inputs, { held, stickHeld }))
    assert.ok(holdKey({ down: true, keyName: 'i', menuOpen: false }, inputs, { held, stickHeld }))
    assert.deepEqual([...held], ['a', 'left'])
    assert.deepEqual([...stickHeld], ['i'])
    assert.ok(holdKey({ down: false, keyName: 'left', menuOpen: false }, inputs, { held, stickHeld }))
    assert.deepEqual([...held], ['a'])
    // A key that plays nothing is the page's
    assert.ok(!holdKey({ down: true, keyName: 'q', menuOpen: false }, inputs, { held, stickHeld }))
    assert.deepEqual([...held], ['a'])
  })

  await it('lets go of a key released with the menu open, and holds none pressed there', () => {
    const inputs = {
      buttons: new Map([
        ['x', 'a' as const],
        ['z', 'b' as const],
      ]),
      sticks: new Map([['i', [1, -1] as [number, number]]]),
    }
    const held = new Set<'a' | 'b'>(['a'])
    const stickHeld = new Set(['i'])
    assert.ok(!holdKey({ down: true, keyName: 'z', menuOpen: true }, inputs, { held, stickHeld }))
    assert.deepEqual([...held], ['a'])
    assert.ok(!holdKey({ down: false, keyName: 'x', menuOpen: true }, inputs, { held, stickHeld }))
    assert.ok(!holdKey({ down: false, keyName: 'i', menuOpen: true }, inputs, { held, stickHeld }))
    assert.equal(held.size, 0)
    assert.equal(stickHeld.size, 0)
  })
})
