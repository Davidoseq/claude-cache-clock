import type { LastRequest } from '../types'

export type ClockSettings = {
  ttlMinutes: number
  idleCompactMinutes: number
  idleCompactTokens: number
  showHitRatio: boolean
}

export type ClockView = {
  phase: 'warm' | 'warning' | 'cold'
  text: string
}

const MINUTE = 60_000
const WARNING_MINUTES = 6

export const recacheTokens = (last: LastRequest): number =>
  last.input + last.cacheRead + last.cacheCreation + last.output

export const hitRatio = (last: LastRequest): number => {
  const prompt = last.input + last.cacheRead + last.cacheCreation
  return prompt === 0 ? 0 : last.cacheRead / prompt
}

// API list prices, $ per 1M input tokens (claude-api skill, cached 2026-11-03).
// Subscription users pay none of this; it is the API equivalent.
const INPUT_PRICE_PER_MTOK: readonly (readonly [string, number])[] = [
  ['fable-5-2', 8],
  ['mythos-5-2', 8],
  ['fable-5-1', 10],
  ['mythos-5-1', 10],
  ['fable-5', 10],
  ['opus-5-5', 4],
  ['opus-5', 5],
  ['opus-4', 5],
  ['sonnet-5', 2],
  ['sonnet-4-6', 3],
  ['haiku-4-5', 1],
]

// Haiku 5.5 bills $0.50 instead of $0.10 for prompts over 100K tokens.
const haikuInputPrice = (promptTokens: number): number =>
  promptTokens > 100_000 ? 0.5 : 0.1

const inputPricePerMTok = (model: string, promptTokens: number): number | undefined => {
  if (model.includes('haiku-5-5')) {
    return haikuInputPrice(promptTokens)
  }
  return INPUT_PRICE_PER_MTOK.find(([key]) => model.includes(key))?.[1]
}

// A cold cache re-writes the whole prompt; a 1-hour cache write bills 2× input, a 5-minute one 1.25×.
const cacheWriteMultiplier = (ttlMinutes: number): number => (ttlMinutes > 5 ? 2 : 1.25)

export const coldStartDollars = (last: LastRequest, ttlMinutes: number): number | undefined => {
  if (last.model === undefined) {
    return undefined
  }
  const tokens = recacheTokens(last)
  const price = inputPricePerMTok(last.model, tokens)
  return price === undefined
    ? undefined
    : (tokens / 1_000_000) * price * cacheWriteMultiplier(ttlMinutes)
}

export const formatDollars = (dollars: number): string =>
  dollars >= 10 ? `$${Math.round(dollars)}` : `$${dollars.toFixed(2)}`

export const formatTokens =(tokens: number): string =>
  tokens >= 1_000_000
    ? `${(tokens / 1_000_000).toFixed(1)}M`
    : tokens >= 1_000
      ? `${Math.round(tokens / 1_000)}K`
      : String(tokens)

export const describeCache = (
  last: LastRequest,
  now: number,
  settings: ClockSettings,
): ClockView => {
  const tokens = recacheTokens(last)
  const ratio = settings.showHitRatio
    ? ` · hit ${Math.round(hitRatio(last) * 100)} %`
    : ''
  const idleMs = now - last.at
  const leftMs = settings.ttlMinutes * MINUTE - idleMs
  const leftMinutes = Math.ceil(leftMs / MINUTE)
  const dollars = coldStartDollars(last, settings.ttlMinutes)
  const cost = dollars === undefined ? '' : ` · ≈ ${formatDollars(dollars)} API`

  if (leftMs <= 0) {
    return {
      phase: 'cold',
      text: `🧊 cache cold · next message re-processes ~${formatTokens(tokens)} tokens${cost}${ratio}`,
    }
  }

  // Claude Code compacts a large idle context shortly before the cache lapses.
  if (tokens >= settings.idleCompactTokens) {
    const compactLeftMs = settings.idleCompactMinutes * MINUTE - idleMs
    if (compactLeftMs <= 0) {
      return {
        phase: 'warning',
        text: `⚠️ idle compaction · cache ${leftMinutes} min left · ${formatTokens(tokens)} tokens${cost}`,
      }
    }
    if (compactLeftMs <= WARNING_MINUTES * MINUTE) {
      return {
        phase: 'warning',
        text: `⚠️ idle compaction in ${Math.ceil(compactLeftMs / MINUTE)} min · ${formatTokens(tokens)} tokens${cost}`,
      }
    }
  } else if (leftMs <= WARNING_MINUTES * MINUTE) {
    return {
      phase: 'warning',
      text: `⚠️ cache cools in ${leftMinutes} min · ${formatTokens(tokens)} tokens${cost}`,
    }
  }

  return {
    phase: 'warm',
    text: `🔥 cache ${leftMinutes} min left · ${formatTokens(tokens)} tokens${ratio}`,
  }
}
