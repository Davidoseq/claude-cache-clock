# cache-clock

**Know when your Claude Code cache goes cold before it costs you.**

**The problem:** step away from a big session for an hour and the prompt cache expires without warning. Your next message re-processes the whole context: about $4.91 for one message on a 614K-token Opus 5.5 session. With a warm cache, the same message costs about $0.12.

**What you get:**
- ⏱️ minutes left until the cache goes cold, ticking live above the prompt box
- 📦 context size and cache hit ratio
- ⚠️ a warning, plus one system notification, before the cache expires or idle compaction kicks in
- 💸 what the next message costs once the cache is cold
- 🖥️ works in the terminal and in the Code tab of Claude Desktop

![The four states of the cache-clock bar](docs/states.png)

*The four states, rendered with the mod's own texts.*

**Install:** ask Claude Code to do it for you:

```text
Install the cache-clock mod from https://github.com/Davidoseq/claude-cache-clock
```

## Why

Every message sends the whole conversation to the model again: system prompt, tools, CLAUDE.md and the history. The prompt cache remembers the prefix it has already processed, so a warm cache bills only the new tokens. After a pause the cache lapses, and the next message re-processes and re-writes the whole context.

On a large session that difference is real money. A cold 614K-token context on Claude Opus 5.5 is re-written to the 1-hour cache at about $4.91 (614K × $8 per million tokens). The same context read from a warm cache costs about $0.12. The clock makes this visible, so you can decide to send the next message now, run `/compact`, or start a fresh session.

## States

| Bar | When |
| -- | -- |
| `🔥 cache 52 min left · 359K tokens · hit 100 %` | The cache is warm. Minutes left until it lapses. |
| `⚠️ idle compaction in 6 min · 449K tokens · ≈ $3.59 API` | A context of 200K+ tokens is compacted after about 54 idle minutes. |
| `⚠️ cache cools in 5 min · 123K tokens · ≈ $0.98 API` | A smaller context: the cache lapses soon. |
| `🧊 cache cold · next message re-processes ~614K tokens · ≈ $4.91 API` | The TTL has passed. |

The warning and cold states show the price of a cold start: the whole prompt written to the cache, at API list prices (a 1-hour cache write is 2× the input price). On a Claude subscription you pay with your usage limits instead; the dollar figure is the API equivalent. An unknown model shows no price.

When the bar turns to a warning, the mod sends one system notification, so it reaches you while you are away. The next one comes after a new message.

The countdown ticks every 15 seconds, so it does not wait for your next message.

## How it works

Mods do not receive the `prompt_cache` object of the status line, so the mod records the usage of every request of the main conversation (`turn.step`, subagents excluded) and computes:

- expiry = time of the last request + TTL (60 minutes by default);
- tokens to re-process = input + cache read + cache creation + output of the last request;
- hit ratio = cache read / (input + cache read + cache creation) of the last request.

The bar appears after the first response, also after `--resume`.

## Install

Paste this into Claude Code, in the terminal or in the Code tab of Claude Desktop:

```text
Install the cache-clock mod from https://github.com/Davidoseq/claude-cache-clock
```

Claude reads this repository, adds it as a plugin marketplace and installs the mod. Restart Claude Code or Claude Desktop afterwards. The bar shows up above the prompt box after the first response.

Requires a Claude Code version with mods. Change the settings in `/plugin` → cache-clock.

## Settings

| Setting | Default | |
| -- | -- | -- |
| `ttlMinutes` | 60 | Claude Code uses a 1-hour cache, and 5 minutes during usage overage. The mod cannot tell the difference, so set 5 if you are in overage. |
| `idleCompactMinutes` | 54 | Idle minutes after which a large context is compacted. |
| `idleCompactTokens` | 200000 | Context size from which idle compaction applies. |
| `notify` | true | One system notification when the bar turns to a warning. |
| `showHitRatio` | true | Show the cache hit ratio of the last request. |

## Prices

Input prices per million tokens are in `hooks/clock.ts`, taken from the Claude API price list. Check them against the [pricing page](https://platform.claude.com/docs/en/about-claude/pricing) and the [prompt caching docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) if they change.

## Development

```bash
claude plugin validate .
claude plugin test .
claude --plugin-dir .
```

## License

MIT
