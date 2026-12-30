import type { CustomTaxCategory } from '../domain/customJournal/index.ts'
import type {
  AccountId,
  JournalEntry,
  LedgerAccountsMap,
  LedgerTaxMode,
  SimplifiedBusinessClass,
} from '../domain/ledger/index.ts'

export type ExportEncoding = 'utf-8-bom' | 'shift-jis'
export type ExportLineEnding = '\r\n' | '\n'
export type ExportQuoting = 'rfc4180' | 'no-comma'
export type ExportFormatId = 'yayoi' | 'freee' | 'moneyforward' | 'freeway'
export type ExportTaxMode = LedgerTaxMode | 'blank'
export type SimplifiedClass = SimplifiedBusinessClass
export type ExportSubAccountMode = 'service' | 'custom' | 'none'

export type ExportAccountKey = AccountId | 'shokuchi'

export interface ExportContext {
  readonly year: number
  readonly monthTag: string
  readonly accounts: LedgerAccountsMap
  readonly excludeBank: boolean
  readonly taxMode: ExportTaxMode
  readonly simplifiedClass: SimplifiedClass
  readonly bankAccountName: string
  readonly useSubAccounts: boolean
  readonly subAccountMode: ExportSubAccountMode
  readonly serviceTags: Readonly<Record<string, string>>
  readonly includeServiceTagInDescription: boolean
  readonly yayoiServiceTags: Readonly<Record<string, string>>
  readonly accountAliases: Readonly<Partial<Record<ExportAccountKey, string>>>
  readonly subAccounts: Readonly<Partial<Record<ExportAccountKey, string>>>
  readonly allowedAccountNames: ReadonlySet<string>
  readonly freewayCompanyCode: string
  readonly freewayAccountCodes: Readonly<Record<string, string>>
}

export interface ExpandedLine {
  readonly entryNo: number
  readonly serviceId?: string
  readonly lineIndex: number
  readonly lineCount: number
  readonly isFirst: boolean
  readonly isLast: boolean
  readonly date: string
  readonly debitAccountId: ExportAccountKey | null
  readonly debitAccount: string
  readonly debitSubAccount: string
  readonly debitAmount: bigint | null
  readonly creditAccountId: ExportAccountKey | null
  readonly creditAccount: string
  readonly creditSubAccount: string
  readonly creditAmount: bigint | null
  readonly debitTaxOverride?: CustomTaxCategory
  readonly creditTaxOverride?: CustomTaxCategory
  readonly isCustom?: boolean
  readonly description: string
}

export type ExportRow = Record<string, string>

export interface ExportValidationIssue {
  readonly row: number
  readonly field?: string
  readonly message: string
}

export type ValueRule = (value: string, row: ExportRow, ctx: ExportContext) => string | null

export interface FieldType<T = string> {
  readonly format: (value: T, ctx: ExportContext) => string
  readonly rules?: readonly ValueRule[]
}

export type ColumnDef =
  | {
      readonly kind: 'map'
      readonly key: string
      readonly header: string
      readonly map: (line: ExpandedLine, ctx: ExportContext) => unknown
      readonly type?: FieldType<never>
      readonly rules?: readonly ValueRule[]
    }
  | {
      readonly kind: 'const'
      readonly key: string
      readonly header: string
      readonly value: string
    }
  | {
      readonly kind: 'empty'
      readonly key: string
      readonly header: string
    }

export type EntryExpander = (
  entry: JournalEntry,
  entryNo: number,
  ctx: ExportContext,
) => ExpandedLine[]

export type RowRule = (rows: readonly ExportRow[], ctx: ExportContext) => ExportValidationIssue[]

export interface ExportFormatDefinition {
  readonly id: ExportFormatId
  readonly label: string
  readonly formatDescription: string
  readonly docsUrl: string
  readonly encoding: ExportEncoding
  readonly lineEnding: ExportLineEnding
  readonly hasHeader: boolean
  readonly quoting: ExportQuoting
  readonly maxRowsPerFile?: number
  readonly standardAccounts?: ReadonlySet<string>
  readonly filename: (ctx: ExportContext, partIndex?: number, totalParts?: number) => string
  readonly expand: EntryExpander
  readonly columns: readonly ColumnDef[]
  readonly rowRules?: readonly RowRule[]
  readonly warnRules?: readonly RowRule[]
}

export interface ExportFilePart {
  readonly filename: string
  readonly rows: ExportRow[]
  readonly csv: string
  readonly bytes: Uint8Array
}

export interface ExportResult {
  readonly formatId: ExportFormatId
  readonly encoding: ExportEncoding
  readonly entryCount: number
  readonly excludedEntryCount: number
  readonly rows: ExportRow[]
  readonly issues: ExportValidationIssue[]
  readonly warnings: ExportValidationIssue[]
  readonly csv: string
  readonly parts: ExportFilePart[]
}
