// How much of a download to expect, and a check that it all came: a connection that drops mid-download can end the
// body early without an error, and a game cut short is worse than one that failed

/** The size of a response's body as it's read, when the server says it. A compressed response's length is of the
 * compressed bytes, not of what's read, so it's unknown */
export function expectedSize(response: Response) {
  const length = Number(response.headers.get('Content-Length'))
  return !response.headers.get('Content-Encoding') && length > 0 ? length : undefined
}

/** Throws if a download didn't receive the size it was said to be */
export function checkReceived(loaded: number, total: number | undefined) {
  if (total !== undefined && loaded !== total) {
    throw new Error(`Received ${loaded} of ${total} bytes`)
  }
}
