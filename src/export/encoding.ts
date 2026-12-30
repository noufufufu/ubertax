import type { ExportEncoding } from './types.ts'

let unicodeToSjisTable: Map<number, number[]> | null = null

function getShiftJisTable(): Map<number, number[]> {
  if (unicodeToSjisTable) return unicodeToSjisTable

  const decoder = new TextDecoder('shift_jis')
  const table = new Map<number, number[]>()

  // 1-byte ASCII & half-width katakana
  for (let b = 0x00; b <= 0x7f; b++) {
    table.set(b, [b])
  }
  for (let b = 0xa1; b <= 0xdf; b++) {
    const ch = decoder.decode(new Uint8Array([b]))
    if (ch.length === 1) {
      const cp = ch.codePointAt(0)!
      if (!table.has(cp)) table.set(cp, [b])
    }
  }

  // 2-byte Shift-JIS (MS932 / CP932)
  const leadRanges: readonly [number, number][] = [
    [0x81, 0x9f],
    [0xe0, 0xfc],
  ]
  const pair = new Uint8Array(2)
  for (const [start, end] of leadRanges) {
    for (let b1 = start; b1 <= end; b1++) {
      pair[0] = b1
      for (let b2 = 0x40; b2 <= 0xfc; b2++) {
        if (b2 === 0x7f) continue
        pair[1] = b2
        const decoded = decoder.decode(pair)
        if (decoded.length === 1 && decoded !== '\uFFFD') {
          const cp = decoded.codePointAt(0)!
          if (!table.has(cp)) table.set(cp, [b1, b2])
        }
      }
    }
  }

  // Common wave dash / full-width tilde normalization for Japanese Windows apps
  if (table.has(0xff5e) && !table.has(0x301c)) {
    table.set(0x301c, table.get(0xff5e)!)
  }
  if (table.has(0xff0d) && !table.has(0x2212)) {
    table.set(0x2212, table.get(0xff0d)!)
  }

  unicodeToSjisTable = table
  return table
}

export function findNonShiftJisChars(text: string): string[] {
  const table = getShiftJisTable()
  const invalid: string[] = []
  for (const ch of text) {
    const cp = ch.codePointAt(0)!
    if (!table.has(cp) && !invalid.includes(ch)) {
      invalid.push(ch)
    }
  }
  return invalid
}

export function encodeShiftJis(text: string): Uint8Array {
  const table = getShiftJisTable()
  const bytes: number[] = []
  for (const ch of text) {
    const cp = ch.codePointAt(0)!
    const mapped = table.get(cp)
    if (mapped) {
      for (const b of mapped) bytes.push(b)
    } else {
      bytes.push(0x3f) // '?'
    }
  }
  return new Uint8Array(bytes)
}

export function encodeCsvBytes(csv: string, encoding: ExportEncoding): Uint8Array {
  if (encoding === 'shift-jis') {
    return encodeShiftJis(csv)
  }
  const utf8 = new TextEncoder().encode(csv)
  const result = new Uint8Array(3 + utf8.length)
  result[0] = 0xef
  result[1] = 0xbb
  result[2] = 0xbf
  result.set(utf8, 3)
  return result
}
