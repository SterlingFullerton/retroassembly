// A game list's filters, as its address keeps them beside the sort and the search: `favorite=1`, `players=2` (3 or 4),
// `together=1`, and a `genre` and a `publisher` for each one chosen. Changing one goes back to the list's first page

/** Among a list's genres or publishers, the games without one */
export const unknownValue = '-'

export const playersChoices = ['2', '3', '4'] as const
export type PlayersChoice = (typeof playersChoices)[number] | ''

export interface ListFilters {
  favorite: boolean
  /** At least this many players; '' for any */
  players: PlayersChoice
  /** Only what that many can play together here. It narrows nothing without `players`, so it's off without it */
  together: boolean
  /** Games of any of these genres; none for every genre */
  genres: string[]
  /** Games from any of these publishers; none for every publisher */
  publishers: string[]
}

function chosen(params: URLSearchParams, name: string) {
  return [...new Set(params.getAll(name).filter(Boolean))]
}

function setChosen(params: URLSearchParams, name: string, values: string[]) {
  params.delete(name)
  for (const value of new Set(values)) {
    params.append(name, value)
  }
}

/** The values with one more chosen, or without it if it was */
export function toggleValue(values: string[], value: string) {
  return values.includes(value) ? values.filter((each) => each !== value) : [...values, value]
}

export function readListFilters(search: string | URLSearchParams): ListFilters {
  const params = new URLSearchParams(search)
  const players = playersChoices.find((choice) => choice === params.get('players')) ?? ''
  return {
    favorite: params.get('favorite') === '1',
    genres: chosen(params, 'genre'),
    players,
    publishers: chosen(params, 'publisher'),
    together: Boolean(players) && params.get('together') === '1',
  }
}

function setFlag(params: URLSearchParams, name: string, on: boolean) {
  if (on) {
    params.set(name, '1')
  } else {
    params.delete(name)
  }
}

/** The address's query with some filters changed, on the list's first page; the sort and the search are kept */
export function changeListFilters(search: string | URLSearchParams, change: Partial<ListFilters>) {
  const params = new URLSearchParams(search)
  const filters = { ...readListFilters(params), ...change }
  params.delete('page')
  setFlag(params, 'favorite', filters.favorite)
  if (filters.players) {
    params.set('players', filters.players)
  } else {
    params.delete('players')
  }
  setFlag(params, 'together', Boolean(filters.players) && filters.together)
  setChosen(params, 'genre', filters.genres)
  setChosen(params, 'publisher', filters.publishers)
  return params.toString()
}

/** The address's query with every filter off */
export function clearListFilters(search: string | URLSearchParams) {
  return changeListFilters(search, { favorite: false, genres: [], players: '', publishers: [], together: false })
}

/** The address's query sorted another way, on the list's first page; `direction` is left out for an order with one way */
export function changeListSort(search: string | URLSearchParams, { direction, sort }: Record<string, string>) {
  const params = new URLSearchParams(search)
  params.delete('page')
  params.set('sort', sort)
  if (direction) {
    params.set('direction', direction)
  } else {
    params.delete('direction')
  }
  return params.toString()
}

export function withQuery(pathname: string, query: string) {
  return query ? `${pathname}?${query}` : pathname
}
