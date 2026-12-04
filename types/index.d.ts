export type LastRequest = {
  at: number
  input: number
  cacheRead: number
  cacheCreation: number
  output: number
  /** Model id the API reported; absent in values stored before 0.2.0. */
  model?: string
}

declare module 'claude-code' {
  interface PluginState {
    'cache-clock': { last: LastRequest | null; tick: number; notifiedAt: number | null }
  }
}
