export interface ModelContextToolAnnotations {
  readOnlyHint?: boolean
}

export interface ModelContextToolResult {
  content: Array<{ type: 'text'; text: string }>
  isError?: boolean
}

export interface ModelContextToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations?: ModelContextToolAnnotations
  execute: (input: Record<string, unknown>) => Promise<ModelContextToolResult> | ModelContextToolResult
}

export interface ModelContextLike {
  registerTool: (tool: ModelContextToolDefinition) => Promise<void> | void
  unregisterTool?: (name: string) => Promise<void> | void
}

/**
 * ブラウザの WebMCP エントリポイントを取得する。
 * 標準の `document.modelContext` を優先し、旧仕様 `navigator.modelContext` へフォールバックする。
 */
export function getModelContext(): ModelContextLike | null {
  if (typeof document !== 'undefined') {
    const docCtx = (document as unknown as { modelContext?: unknown }).modelContext
    if (docCtx && typeof (docCtx as ModelContextLike).registerTool === 'function') {
      return docCtx as ModelContextLike
    }
  }
  if (typeof navigator !== 'undefined') {
    const navCtx = (navigator as unknown as { modelContext?: unknown }).modelContext
    if (navCtx && typeof (navCtx as ModelContextLike).registerTool === 'function') {
      return navCtx as ModelContextLike
    }
  }
  return null
}

export function jsonToolResult(data: unknown, isError = false): ModelContextToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    ...(isError ? { isError: true } : {}),
  }
}
