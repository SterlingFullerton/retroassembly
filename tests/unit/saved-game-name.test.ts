import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { nameOf } from '#@/pages/library/settings/saves/saved-game-name.ts'

await describe('a saved game', async () => {
  await it('is named as the library names it', () => {
    const game = {
      fileName: 'Quest (USA) (Rev 1).nes',
      gameTitle: '',
      platform: 'nes',
      title: 'Quest (USA) (Rev 1).nes',
    }
    assert.equal(nameOf(game), 'Quest')
    // The name the player gave it wins
    assert.equal(nameOf({ ...game, gameTitle: 'My Quest' }), 'My Quest')
    // An arcade game goes by the name found for it, not its file's code
    const arcade = { fileName: 'gng.zip', gameTitle: '', platform: 'arcade', title: "Ghosts'n Goblins" }
    assert.equal(nameOf(arcade), "Ghosts'n Goblins")
    // With no name found, its file's
    assert.equal(nameOf({ ...arcade, title: 'gng.zip' }), 'gng')
  })
})
