import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { LastRequest } from '../types'
import { describeCache } from './clock'
import type { ClockSettings } from './clock'

const last = atom({ plugin: 'cache-clock', key: 'last' } as const, null)
const tick = atom({ plugin: 'cache-clock', key: 'tick' } as const, 0)
const notifiedAt = atom({ plugin: 'cache-clock', key: 'notifiedAt' } as const, null)

const TICK_MS = 15_000

const COLORS = { warm: 'green', warning: 'yellow', cold: 'cyan' } as const

// One notification per idle stretch: the request time it warned about is kept, so a
// new request re-arms it.
const notifyOnWarning = async ($: EngineInterface, settings: ClockSettings) => {
  const request = await read($, last)
  if (request === null || (await read($, notifiedAt)) === request.at) {
    return
  }
  const view = describeCache(request, await $.clock.now(), settings)
  if (view.phase !== 'warning') {
    return
  }
  await update($, notifiedAt, () => request.at)
  await $.ui.notify(view.text, { title: 'Prompt cache' }).catch(() => undefined)
}

export const register: Register = (on, options) => {
  const settings: ClockSettings = {
    ttlMinutes: Number(options.ttlMinutes ?? 60),
    idleCompactMinutes: Number(options.idleCompactMinutes ?? 54),
    idleCompactTokens: Number(options.idleCompactTokens ?? 200_000),
    showHitRatio: options.showHitRatio !== false,
  }
  const shouldNotify = options.notify !== false

  on('session.start', async ($, e, next) => {
    $.clock.every(TICK_MS, () => {
      void update($, tick, count => count + 1)
      if (shouldNotify) {
        void notifyOnWarning($, settings)
      }
    })
    return next(e)
  })

  // Each main-loop request refreshes the cache entry of the conversation prefix.
  on('turn.step', async function* ($, e, next) {
    const response = yield* next(e)
    if (e.agentId === undefined && response.usage) {
      const request: LastRequest = {
        at: await $.clock.now(),
        input: response.usage.input_tokens,
        cacheRead: response.usage.cache_read_input_tokens,
        cacheCreation: response.usage.cache_creation_input_tokens,
        output: response.usage.output_tokens,
        model: response.usage.model,
      }
      await update($, last, () => request)
    }
    return response
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const request = await read($, last)
    await read($, tick)
    if (e.props.hasSurvey || request === null) {
      return next(e)
    }

    const view = describeCache(request, await $.clock.now(), settings)
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box>
        <Text color={COLORS[view.phase]}>{view.text}</Text>
      </Box>
    )
  })
}
