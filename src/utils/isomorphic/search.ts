// Game search runs on the server (server/internal/search): every word typed has to start a word of the game's name.
// The browser only highlights where a search matched a title, by the same rules: names are compared without accents,
// punctuation or case, and with "&" read as "and"

/** The longest search the app sends or the server reads, in UTF-16 code units; longer text is cut to this */
export const maxSearchLength = 100

/** Lowercase words without accents or punctuation: "Pokémon: Let's Go & Fly!" → "pokemon lets go and fly" */
function normalizeSearchText(text: string) {
  return text
    .normalize('NFKD')
    .replaceAll(/\p{Mark}/gu, '')
    .toLowerCase()
    .replaceAll('&', ' and ')
    .replaceAll(/['’`]/gu, '')
    .replaceAll(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim()
}

/** Where in `text` the words of a search match, as [start, end) ranges, for highlighting */
export function getSearchMatchRanges(text: string, query: string) {
  const queryWords = normalizeSearchText(query).split(' ').filter(Boolean)
  const ranges: [number, number][] = []
  for (const match of text.matchAll(/[\p{Letter}\p{Number}'’]+/gu)) {
    const word = normalizeSearchText(match[0]).replaceAll(' ', '')
    const queryWord = queryWords.find((candidate) => word.startsWith(candidate))
    if (queryWord) {
      // Count characters of the original word until as many letters as the search word has are covered
      let covered = 0
      let length = 0
      for (const char of match[0]) {
        if (covered >= queryWord.length) {
          break
        }
        covered += normalizeSearchText(char).length
        length += char.length
      }
      ranges.push([match.index, match.index + length])
    }
  }
  return ranges
}
