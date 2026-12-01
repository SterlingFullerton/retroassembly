import assert from 'node:assert/strict'
import { it } from 'node:test'
import { checkReceived, expectedSize } from '#@/utils/isomorphic/response-size.ts'

await it('expects the length a response gives, unless it is compressed', () => {
  assert.equal(expectedSize(new Response('abc', { headers: { 'Content-Length': '3' } })), 3)
  assert.equal(
    expectedSize(new Response('abc', { headers: { 'Content-Encoding': 'br', 'Content-Length': '2' } })),
    undefined,
  )
  assert.equal(expectedSize(new Response('abc')), undefined)
})

await it('refuses a download that ended short of its length', () => {
  assert.throws(() => checkReceived(2, 3), /Received 2 of 3 bytes/u)
  assert.doesNotThrow(() => checkReceived(3, 3))
  assert.doesNotThrow(() => checkReceived(2, undefined))
})
