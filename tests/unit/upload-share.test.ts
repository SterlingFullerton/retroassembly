import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { shareUpload } from '#@/emulator/upload-share.ts'

function inKbits(cap: number | undefined) {
  return cap === undefined ? undefined : cap / 1000
}

/** Each check's estimates for two guests, a and b, in kbit/s; gives back the caps each check said, in kbit/s */
function run(checks: [number, number][], next = shareUpload<string>()) {
  return checks.map(([a, b]) => {
    const caps = next(
      new Map([
        ['a', a * 1000],
        ['b', b * 1000],
      ]),
    )
    return { a: inKbits(caps.get('a')), b: inKbits(caps.get('b')) }
  })
}

function times<T>(count: number, each: T): T[] {
  return Array.from({ length: count }, () => each)
}

await describe('the host’s upload shared between guests', async () => {
  await it('isn’t capped while both pictures have enough', () => {
    const said = run(times<[number, number]>(20, [2500, 3000]))
    assert.ok(said.every(({ a, b }) => a === undefined && b === undefined))
  })

  await it('isn’t capped for one guest alone', () => {
    const next = shareUpload<string>()
    for (let check = 0; check < 20; check += 1) {
      assert.equal(next(new Map([['a', 200_000]])).size, 0)
    }
  })

  await it('caps every picture at an equal share after three checks of one starved', () => {
    const said = run(times<[number, number]>(3, [2800, 200]))
    assert.deepEqual(said.slice(0, 2), [
      { a: undefined, b: undefined },
      { a: undefined, b: undefined },
    ])
    // Short of half each of the 3 Mbit/s they're sent together
    assert.deepEqual(said[2], { a: 1275, b: 1275 })
  })

  await it('keeps the cap once the starved picture grows into it, and raises it while both are sent at it', () => {
    const next = shareUpload<string>()
    run(times<[number, number]>(3, [2800, 200]), next)
    run(
      [
        [1275, 400],
        [1275, 800],
      ],
      next,
    )
    const kept = run(times<[number, number]>(20, [1275, 1250]), next)
    assert.ok(kept.slice(0, 19).every(({ a, b }) => a === 1275 && b === 1275))
    assert.equal(kept[19].a, 1530)
  })

  await it('puts a raise back when it starves a picture again, and raises half as often', () => {
    const next = shareUpload<string>()
    run(times<[number, number]>(3, [2800, 200]), next)
    run([[1275, 800]], next)
    run(times<[number, number]>(20, [1275, 1250]), next)
    const back = run(times<[number, number]>(2, [1530, 500]), next)
    assert.deepEqual(back, [
      { a: 1530, b: 1530 },
      { a: 1275, b: 1275 },
    ])
    const kept = run(times<[number, number]>(40, [1275, 1250]), next)
    assert.ok(kept.slice(0, 39).every(({ a }) => a === 1275))
    assert.equal(kept[39].a, 1530)
  })

  await it('lowers a cap kept when a picture’s squeezed with no raise to put back', () => {
    const next = shareUpload<string>()
    run(times<[number, number]>(3, [2800, 200]), next)
    run([[1275, 800]], next)
    const said = run(times<[number, number]>(3, [1275, 400]), next)
    assert.deepEqual(
      said.map(({ a }) => a),
      [1275, 1275, 1020],
    )
  })

  await it('takes the cap off once it’s raised to 4 Mbit/s', () => {
    const next = shareUpload<string>()
    run(times<[number, number]>(3, [6000, 1000]), next)
    run([[2975, 2000]], next)
    const first = run(times<[number, number]>(20, [2975, 2900]), next)
    assert.equal(first[19].a, 3570)
    const second = run(times<[number, number]>(20, [3570, 3500]), next)
    assert.equal(second[18].a, 3570)
    assert.equal(second[19].a, undefined)
  })

  await it('tries lower once when the starved picture doesn’t grow, then takes the cap off and waits', () => {
    const next = shareUpload<string>()
    // Held at 500 kbit/s however much room there is, as Firefox's small picture is
    run(times<[number, number]>(3, [4500, 500]), next)
    const tried = run(times<[number, number]>(15, [2125, 500]), next)
    assert.ok(tried.slice(0, 14).every(({ a }) => a === 2125))
    assert.equal(tried[14].a, 1487.5)
    const lower = run(times<[number, number]>(15, [1487, 500]), next)
    assert.ok(lower.slice(0, 14).every(({ a }) => a === 1487.5))
    assert.equal(lower[14].a, undefined)
    const waited = run(times<[number, number]>(30, [4500, 500]), next)
    assert.ok(waited.slice(0, 29).every(({ a }) => a === undefined))
    assert.equal(waited[29].a, 2125)
  })

  await it('waits twice as long after each try that didn’t help', () => {
    const next = shareUpload<string>()
    run(times<[number, number]>(3, [4500, 500]), next)
    run(times<[number, number]>(30, [2125, 500]), next)
    run(times<[number, number]>(30, [4500, 500]), next)
    run(times<[number, number]>(30, [2125, 500]), next)
    const waited = run(times<[number, number]>(60, [4500, 500]), next)
    assert.ok(waited.slice(0, 59).every(({ a }) => a === undefined))
    assert.equal(waited[59].a, 2125)
  })

  await it('sees it afresh as another guest joins', () => {
    const next = shareUpload<string>()
    run(times<[number, number]>(3, [2800, 200]), next)
    const caps = next(
      new Map([
        ['a', 1_500_000],
        ['b', 400_000],
        ['c', 100_000],
      ]),
    )
    assert.equal(caps.size, 0)
  })

  await it('caps each picture at no less than 600 kbit/s', () => {
    const said = run(times<[number, number]>(3, [700, 100]))
    assert.equal(said[2].a, 600)
  })
})
