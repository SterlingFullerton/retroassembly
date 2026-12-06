import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getMachineOptions, getSnapshotMachine, isSameMachine } from '#@/emulator/machine-options.ts'

await describe('machine options', async () => {
  await it("is each machine option with its value, the default where there's none", () => {
    const machine = getMachineOptions('genesis_plus_gx', { genesis_plus_gx_frameskip: 'auto' })
    assert.equal(machine?.genesis_plus_gx_system_hw, 'auto')
    assert.equal(machine?.genesis_plus_gx_frameskip, undefined)
    assert.equal(
      getMachineOptions('genesis_plus_gx', { genesis_plus_gx_system_hw: 'sg-1000' })?.genesis_plus_gx_system_hw,
      'sg-1000',
    )
  })

  await it('is nothing for an emulator with no machine options', () => {
    assert.equal(getMachineOptions('stella2014', {}), undefined)
  })

  await it('tells a snapshot made on another machine from one made on this', () => {
    const own = getMachineOptions('genesis_plus_gx', {})
    const made = getSnapshotMachine('genesis_plus_gx', { genesis_plus_gx_system_hw: 'sg-1000' })
    assert.equal(isSameMachine(made, own), false)
    // What's kept with a snapshot may be only some of the options: the rest are the defaults
    assert.equal(isSameMachine(getSnapshotMachine('genesis_plus_gx', { genesis_plus_gx_system_hw: 'auto' }), own), true)
  })

  await it('has no machine for a snapshot kept without options', () => {
    assert.equal(getSnapshotMachine('genesis_plus_gx', null), undefined)
    assert.equal(getSnapshotMachine('genesis_plus_gx', {}), undefined)
    assert.equal(isSameMachine(undefined, undefined), true)
  })

  await it('names only options the emulators have', async () => {
    const { coreOptionsMap } = await import('#@/constants/core.ts')
    for (const core of Object.keys(coreOptionsMap)) {
      for (const name of Object.keys(getMachineOptions(core, {}) ?? {})) {
        assert.ok(
          coreOptionsMap[core].some((option) => option.name === name),
          `${core}: ${name}`,
        )
      }
    }
  })
})
