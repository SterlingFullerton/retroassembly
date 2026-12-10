import assert from 'node:assert/strict'
import { it } from 'node:test'
import { coreOptionsMap } from '#@/constants/core.ts'
import { platformMap } from '#@/constants/platform.ts'
import { defaultPreference } from '#@/constants/preference.ts'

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

await it("offers the screen layout for the DS's emulator by default, without the layouts that turn the picture", () => {
  const [core] = platformMap.nds.cores
  assert.equal(core, 'melondsds')
  const layout = coreOptionsMap[core].find(({ name }) => name === 'melonds_screen_layout1')
  assert.ok(layout)
  // The emulator's own default first, which is what's shown until the player picks another
  assert.equal(layout.options[0], 'top-bottom')
  for (const wanted of ['left-right', 'right-left', 'top', 'bottom']) {
    assert.ok(layout.options.includes(wanted), `no ${wanted} layout`)
  }
  // Every layout is shown by a name to read, not the emulator's own
  assert.deepEqual(Object.keys(layout.labels ?? {}).toSorted(), layout.options.toSorted())
  // And drawn, each screen inside the drawing's 28 by 20
  assert.deepEqual(Object.keys(layout.diagrams ?? {}).toSorted(), layout.options.toSorted())
  for (const [value, screens] of Object.entries(layout.diagrams ?? {})) {
    for (const { h, w, x, y } of screens) {
      assert.ok(x >= 0 && y >= 0 && x + w <= 28 && y + h <= 20, `${value} is drawn outside its box`)
    }
  }
  // The pause menu's Rotate turns the picture: a turned layout as well would turn it twice
  assert.deepEqual(
    layout.options.filter((each) => each.startsWith('rotate')),
    [],
  )
  // One layout only, so the emulator's button for the next layout can't swap the chosen one for another
  assert.equal(defaultPreference.emulator.core.melondsds?.melonds_number_of_screen_layouts, '1')
  assert.ok(!coreOptionsMap[core].some(({ name }) => name === 'melonds_number_of_screen_layouts'))
})

await it('a name given to an option value is for a value the option has', () => {
  for (const [core, options] of Object.entries(coreOptionsMap)) {
    for (const { labels, name, options: values } of options) {
      for (const value of Object.keys(labels ?? {})) {
        assert.ok(values.includes(value), `${core} ${name}: no value ${value}`)
      }
    }
  }
})
