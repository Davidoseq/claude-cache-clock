import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { coldStartDollars, describeCache } from '../hooks/clock'

const MINUTE = 60_000
const SETTINGS = {
  ttlMinutes: 60,
  idleCompactMinutes: 54,
  idleCompactTokens: 200_000,
  showHitRatio: true,
}
const SMALL = { at: 0, input: 10, cacheRead: 90_000, cacheCreation: 0, output: 0 }
const LARGE = { at: 0, input: 0, cacheRead: 190_000, cacheCreation: 10_000, output: 1_000 }

const BAND = {
  plugin: 'cache-clock',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

test('warm cache counts minutes down', async () => {
  expect(describeCache(SMALL, 18 * MINUTE, SETTINGS)).toEqual({
    phase: 'warm',
    text: '🔥 cache 42 min left · 90K tokens · hit 100 %',
  })
})

test('small context warns before the cache lapses', async () => {
  expect(describeCache(SMALL, 55 * MINUTE, SETTINGS).text).toBe(
    '⚠️ cache cools in 5 min · 90K tokens',
  )
})

test('large context warns before idle compaction', async () => {
  expect(describeCache(LARGE, 48 * MINUTE, SETTINGS).text).toBe(
    '⚠️ idle compaction in 6 min · 201K tokens',
  )
  expect(describeCache(LARGE, 40 * MINUTE, SETTINGS).phase).toBe('warm')
  expect(describeCache(LARGE, 56 * MINUTE, SETTINGS).text).toBe(
    '⚠️ idle compaction · cache 4 min left · 201K tokens',
  )
})

test('cold cache names the tokens re-processed', async () => {
  expect(describeCache(LARGE, 61 * MINUTE, SETTINGS)).toEqual({
    phase: 'cold',
    text: '🧊 cache cold · next message re-processes ~201K tokens · hit 95 %',
  })
})

test('5 minute TTL (usage overage)', async () => {
  expect(describeCache(SMALL, 6 * MINUTE, { ...SETTINGS, ttlMinutes: 5 }).phase).toBe('cold')
})

const engineBand = (on: On) =>
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })

test('band shows nothing before the first response, then ticks', async ($, on) => {
  engineBand(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.step', async function* (_, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'hi',
      toolUses: [],
      stopReason: 'end_turn',
      usage: {
        model: 'claude-opus-5-5',
        input_tokens: 10,
        output_tokens: 500,
        cache_read_input_tokens: 120_000,
        cache_creation_input_tokens: 2_000,
      },
    }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ type: 'Text', text: /cache/ })).toBeUndefined()
    await ui.unmount()
  }

  const step = $.turn.step({ turnId: 't1', index: 0, model: 'opus', messageCount: 1 })
  for await (const _ of step) {
    // drain
  }

  await clock.advance(18 * MINUTE)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toBe(
      '🔥 cache 42 min left · 123K tokens · hit 98 %',
    )
    await ui.unmount()
  }

  await clock.advance(43 * MINUTE)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toBe(
    '🧊 cache cold · next message re-processes ~123K tokens · ≈ $0.98 API · hit 98 %',
  )
  await ui.unmount()
})

test('subagent requests are ignored', async ($, on) => {
  engineBand(on)
  mock.clock(on, { now: 0 })
  on('turn.step', async function* (_, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn',
      usage: {
        model: 'claude-haiku-5-5',
        input_tokens: 5,
        output_tokens: 5,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    }
  })
  for await (const _ of $.turn.step({ turnId: 't', index: 0, model: 'haiku', messageCount: 1, agentId: 'a1' })) {
    // drain
  }
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /cache/ })).toBeUndefined()
  await ui.unmount()
})

const cents = (dollars: number | undefined) =>
  dollars === undefined ? undefined : Math.round(dollars * 10_000)

test('cold start priced as a cache write of the whole prompt', async () => {
  const opus = { ...LARGE, model: 'claude-opus-5-5' }
  expect(cents(coldStartDollars(opus, 60))).toBe(cents(0.201 * 4 * 2))
  expect(cents(coldStartDollars(opus, 5))).toBe(cents(0.201 * 4 * 1.25))
  expect(cents(coldStartDollars({ ...LARGE, model: 'claude-haiku-5-5' }, 60))).toBe(cents(0.201 * 0.5 * 2))
  expect(cents(coldStartDollars({ ...SMALL, model: 'claude-haiku-5-5' }, 60))).toBe(cents(0.09001 * 0.1 * 2))
  expect(cents(coldStartDollars({ ...LARGE, model: 'claude-fable-5-2' }, 60))).toBe(cents(0.201 * 8 * 2))
  expect(coldStartDollars({ ...LARGE, model: 'unknown-model' }, 60)).toBeUndefined()
  expect(coldStartDollars(LARGE, 60)).toBeUndefined()
  expect(describeCache({ ...SMALL, model: 'claude-sonnet-5-5' }, 55 * MINUTE, SETTINGS).text).toBe(
    '⚠️ cache cools in 5 min · 90K tokens · ≈ $0.36 API',
  )
})

test('one notification when the clock turns to a warning', async ($, on) => {
  const sent: string[] = []
  on('ui.notify', (_, e) => {
    sent.push(e.text)
    return { value: { isSent: true, channel: 'terminal' } } as never
  })
  const clock = mock.clock(on, { now: 0 })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.step', async function* (_, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'hi',
      toolUses: [],
      stopReason: 'end_turn',
      usage: {
        model: 'claude-opus-5-5',
        input_tokens: 10,
        output_tokens: 0,
        cache_read_input_tokens: 90_000,
        cache_creation_input_tokens: 0,
      },
    }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ask = async () => {
    for await (const _ of $.turn.step({ turnId: 't', index: 0, model: 'opus', messageCount: 1 })) {
      // drain
    }
  }

  await ask()
  await clock.advance(50 * MINUTE)
  expect(sent).toEqual([])
  await clock.advance(5 * MINUTE)
  expect(sent).toEqual(['⚠️ cache cools in 6 min · 90K tokens · ≈ $0.72 API'])
  await clock.advance(10 * MINUTE)
  expect(sent.length).toBe(1)

  await ask()
  await clock.advance(55 * MINUTE)
  expect(sent.length).toBe(2)
})
