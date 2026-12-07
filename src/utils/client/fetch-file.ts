// A file fetched whole: a failed fetch or an answer that isn't a success throws, naming what was downloading

export interface FetchFileOptions {
  signal?: AbortSignal
  /** What's downloading, for the error: the file's name, or by default its address */
  what?: string
}

async function fetchOk(url: string, { signal, what }: FetchFileOptions) {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`Downloading ${what ?? url} failed: ${response.status}`)
  }
  return response
}

export async function fetchBytes(url: string, options: FetchFileOptions = {}) {
  const response = await fetchOk(url, options)
  return new Uint8Array(await response.arrayBuffer())
}

export async function fetchBlob(url: string, options: FetchFileOptions = {}) {
  const response = await fetchOk(url, options)
  return await response.blob()
}

export async function fetchText(url: string, options: FetchFileOptions = {}) {
  const response = await fetchOk(url, options)
  return await response.text()
}
