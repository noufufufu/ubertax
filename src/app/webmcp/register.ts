import { createWebMcpTools, type WebMcpDeps } from './tools.ts'
import { getModelContext } from './types.ts'

export async function registerWebMcpTools(deps: WebMcpDeps): Promise<number> {
  const modelContext = getModelContext()
  if (!modelContext) return 0

  const tools = createWebMcpTools(deps)
  let registered = 0
  for (const tool of tools) {
    try {
      await modelContext.registerTool(tool)
      registered += 1
    } catch (error) {
      console.warn(`[ubertax webmcp] failed to register tool "${tool.name}":`, error)
    }
  }
  return registered
}
