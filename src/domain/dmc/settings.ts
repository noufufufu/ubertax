export interface DmcLedgerSettings {
  /**
   * 売掛金で現金代引預り金を相殺した場合に、
   * 預り金を経由せず「現金 / 売上」として省略記帳するか。
   * - false（原則）: 売掛金/売上（総額） + 現金/預り金（相殺分） + 預り金/売掛金（相殺分）
   * - true（省略） : 現金/売上（相殺分） + 売掛金/売上（残り）
   */
  omitCashOffsetAsCashSale: boolean
}

export function initialDmcLedgerSettings(
  previous?: Partial<DmcLedgerSettings> | null,
): DmcLedgerSettings {
  return {
    omitCashOffsetAsCashSale:
      typeof previous?.omitCashOffsetAsCashSale === 'boolean'
        ? previous.omitCashOffsetAsCashSale
        : false,
  }
}
