import assert from 'node:assert/strict'
import { it } from 'node:test'
import { coreOptionsMap } from '#@/constants/core.ts'

await it('gives every listed emulator setting choices to pick from, its default among them', () => {
  for (const [core, options] of Object.entries(coreOptionsMap)) {
    for (const option of options) {
      assert.ok(option.options.length > 0, `${core}: ${option.name} has no choices`)
      if ('defaultOption' in option && option.defaultOption !== undefined) {
        assert.ok(
          option.options.includes(option.defaultOption),
          `${core}: ${option.name}'s default ${option.defaultOption} isn't a choice`,
        )
      }
    }
  }
})
