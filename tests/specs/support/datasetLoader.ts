import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function loadSyntheticDataset<T>(fileName: string): T {
  const filePath = resolve(import.meta.dirname, '../../fixtures/synthetic', fileName)
  return JSON.parse(readFileSync(filePath, 'utf8')) as T
}
