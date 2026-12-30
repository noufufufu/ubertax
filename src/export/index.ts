import { freeeFormat } from './formats/freee.ts'
import { freewayFormat } from './formats/freeway.ts'
import { moneyForwardFormat } from './formats/moneyforward.ts'
import { yayoiFormat } from './formats/yayoi.ts'
import type { ExportFormatDefinition, ExportFormatId } from './types.ts'

export { col, constCol, emptyCol, expanders, rowRules, rules, types } from './dsl.ts'
export { encodeCsvBytes, encodeShiftJis, findNonShiftJisChars } from './encoding.ts'
export {
  createExportContext,
  defaultFreewayAccountCodes,
  isBankJournalEntry,
  runExport,
  serializeRowsToCsv,
  validateExportRows,
} from './engine.ts'
export { freeeFormat } from './formats/freee.ts'
export { formatFreewayFilename, freewayFormat, freewayWarekiDate } from './formats/freeway.ts'
export { moneyForwardFormat } from './formats/moneyforward.ts'
export { yayoiFormat } from './formats/yayoi.ts'
export type {
  ColumnDef,
  EntryExpander,
  ExpandedLine,
  ExportAccountKey,
  ExportContext,
  ExportEncoding,
  ExportFilePart,
  ExportFormatDefinition,
  ExportFormatId,
  ExportLineEnding,
  ExportQuoting,
  ExportResult,
  ExportRow,
  ExportSubAccountMode,
  ExportTaxMode,
  ExportValidationIssue,
  FieldType,
  RowRule,
  SimplifiedClass,
  ValueRule,
} from './types.ts'

export const exportFormats: readonly ExportFormatDefinition[] = [
  yayoiFormat,
  freeeFormat,
  moneyForwardFormat,
  freewayFormat,
]

export function getExportFormat(id: ExportFormatId): ExportFormatDefinition {
  return exportFormats.find(f => f.id === id) ?? yayoiFormat
}
