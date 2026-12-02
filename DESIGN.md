# DESIGN — dsh-auto-resume (draft v2)

## v1 → v2: why the redesign

v1 sent a stealth empty retry message (`content: []`, `source:
{ kind: 'retry' }`) so that no "continue" would appear in the
conversation. That mechanism was proven at core level
(`packages/core/agent-loop/tests/resume-empty-followup.spec.ts`, PASS
1/1), but Veliona corrected the premise: a visible "continue" in the
conversation is **fine**. The empty message has a real drawback an
empty message cannot fix — it cannot tell the model *what happened*,
so the model resumes only from history. v2 therefore follows the
`dsh-loop-rescue` design instead: plain JavaScript, `name` / `inject` /
`Config` / `apply`, and the resume is a **visible notice message**
(`source: { kind: 'auto-resume', form: 'notice', summary }`), the same
shape loop-rescue uses for its resume messages
(`~/workspace/dsh-loop-rescue-en/src/index.js`, `notice()`).

Everything else carries over from v1 unchanged: the trigger
(`turn/end` with `max-tokens`), the cap, the empty-turn guard, and the
live-session evidence below.

## The mechanism, with sources

All line numbers refer to the DeepSeek Harness clone at
`~/workspace/deepseek-harness`, HEAD `841f76d3c5` (`dsh-v0.2.3-alpha.3`),
unless the path starts with `~/workspace/dsh-loop-rescue-en/`.

### 1. A max-tokens turn ends the turn; nothing retries it

- Provider `stop_reason: 'max_tokens'` maps to `{ kind: 'max-tokens' }` —
  `packages/llm/llm-deepseek/src/translate.ts:101`.
- The assembler drops only tool calls on a max-tokens finish; partial text
  and partial reasoning are kept — `packages/llm/llm/src/assembler.ts:130-150`.
- The agent loop appends the truncated assistant message, returns
  `{ kind: 'max-tokens' }`, and that status is sticky —
  `packages/core/agent-loop/src/agent.ts` (~354–359, ~540–565).
- There is no auto-continue anywhere: grep for
  `autoContinue|continueOn|auto-continue` across `packages/`, `apps/`,
  `docs/` is empty.

### 2. The only gate is in the session-controller RPC layer — and this plugin does not go through it

- `packages/api/session-controller/src/commands.ts:346-360`: an empty
  `prompt()` calls
  `agent.followup(createUserMessage({ content: [], source: { kind: 'retry' } }))`.
- `packages/api/session-controller/src/continuation.ts:46-48` + `:9`: the
  projection only admits that empty retry when the turn ended in `error`
  with a code in the hardcoded `CONTINUABLE_FAILURES` set. `max-tokens`
  is rejected there (`NO_CONTINUABLE_FAILURE_OR_PENDING_INPUT`).
- `agent.followup()` itself (`packages/core/agent/src/runtime-types.ts:245-252`,
  impl `packages/core/agent-loop/src/agent.ts:180-182`) has **no such
  gate** — it is `send(message, 'next-turn', wakeup)`. The plugin calls
  it directly, the same way the host-side `prompt.submit` op does in
  `packages/experimental/claude-code-mods/src/host-ops.ts:398`. v2 calls
  it with a notice message instead of the empty retry, but the bypass is
  the same one.

### 3. Resolving the live Agent and observing turns

- `ctx.agents.get(sessionId)` returns the live `Agent | undefined` —
  `packages/core/agent/src/index.ts:591-592`; `ctx.agents` is on the
  Context (`:30-31`).
- Host plugins observe turns with `ctx.on('session/event', (session, event) => ...)`
  — e.g. `packages/team/tool-agent-team/src/index.ts:128` (with
  `{ global: true }`), which is the form this plugin uses.
- The notice source kind needs no augmentation in plain JavaScript:
  `createUserMessage` is called with `{ kind: 'auto-resume', form:
  'notice', summary }`, exactly as loop-rescue passes
  `{ kind: 'loop-rescue', form: 'notice', summary }`
  (`dsh-loop-rescue-en/src/index.js`, `notice()`). The 120-char summary
  cap is the host's collapsed-line limit, also taken from loop-rescue.

### 4. Why the resume goes through `whenIdle()`

`turn/end` is appended in the turn driver's `finally`
(`packages/core/agent-loop/src/agent.ts:409`) while the phase is still
`running`; `kick()`'s `finally` flips the phase to idle
(`agent.ts:276-283`) and only then resolves the activity promise.
`whenIdle()` (`agent.ts:255-260`) awaits `this.activityDone`, which
starts as an already-resolved promise (`agent.ts:114`) and is replaced
with the driver promise by `wakeDriver()` (`agent.ts:244`), looping
until the awaited promise is the current one — so a `whenIdle()`
obtained inside the `turn/end` handler resolves exactly once the
driver has really gone idle, and resolves immediately if the agent is
already idle. No fallback is needed: the loop-rescue pattern
(`scheduleFollowup` obtaining `whenIdle()` before the turn ends) works
from `turn/end` for the same reason — the promise it awaits is the
still-pending driver promise. A synchronous `agent.status === 'idle'`
check inside the `turn/end` handler would always fail, which is why v1
deferred to the `agent/status` event and v2 defers to `whenIdle()`.

Two discards protect the scheduled resume, both mirrored from
loop-rescue's `scheduleFollowup`:

- **Generation counter.** Incremented on every `turn/start` for the
  session and on every real user message. If a new turn started while
  the resume was pending, the captured generation no longer matches and
  the resume is dropped.
- **Queued-input check.** `hasQueuedInput(agent.inbox)` — the host's
  Inbox interface only promises the `nextTurn` / `nextStep` lists;
  `hasPending` is only a getter on the implementation class, so both
  are checked (loop-rescue's comment and helper, copied verbatim).

### 5. Sampling overrides on resume

Mirrored from loop-rescue's `agent/request` waterfall handler: the first
`retryRequests` requests after a resume get `temperature` /
`reasoningEffort` patched in, then the override counter runs out.
Reasoning-effort IDs are provider-defined — the core type is an opaque
branded string (`packages/llm/llm/src/brand.ts:67`). For the official
DeepSeek provider the valid IDs are `off` | `low` | `high` | `max`
(`packages/llm/llm-deepseek/src/config.ts:101`,
`serialize.ts:147-148`); other providers define their own, so the
config field is a free string and the README documents the DeepSeek
values. Overrides are set only when a followup is actually accepted,
so a discarded resume never consumes them.

### 6. Default export removed (2 Dec 2026)

`packages/AGENTS.md` says function plugins named-export
`name` / `inject` / `Config` / `apply` and have **no default export** —
mixing the forms makes the Loader discard the function plugin's
namespace (postmortem `docs/postmortem/0001-acp-default-export-drops-inject.md`:
`Loader.unwrapExports` prefers `.default`, and the ACP plugin's bare
`export default apply` lost `inject` and crashed at load with
`cannot get property "agents" without inject`).
The v2 draft originally shipped `export default { name, inject, Config, apply }`
because that is the shape `dsh-loop-rescue` itself ships
(`dsh-loop-rescue-en/src/index.js`, last line) and the shape this
redesign was asked to follow. That object form carries `inject` as a
property, so it would likely have survived unwrapping — and loop-rescue
does work live in the target deployment — but the repo rule is explicit
and dropping the line costs nothing, so it was removed. The plugin now
exports only the four named exports. Tests re-run after the removal:
10/10 pass.

## Evidence from the live session (why the guards exist)

Veliona's exported session `834dfd24…` (CodeBuddy glm-5.3-flash,
reasoningEffort max→high, 18 turns, 894,833 output tokens, 75.9%
reasoning):

- Turns 1–6 all ended `max-tokens`; her "continue" resumed the same plan
  each time (turn 2 step 1 reasoning restates the truncated conclusion —
  same PancakeV3 fee-100 pool `0x172fcD41…`, same 2.03e24 liquidity — then
  acts immediately). The resume works from history, not from the word.
  The truncated reasoning itself (125,715 chars, cut mid-formula) was
  **not** resumed mid-sentence — consistent with the CodeBuddy
  serializer rule (reasoning replayed only on tool-call turns; the
  truncated step had reasoning only).
- The binding cap is 48,000 output tokens per response (every truncated
  step hit exactly 48,000, not the configured 131,072), and reasoning ate
  nearly all of it. Turns 5 and 6 were each a single reasoning-only step
  (47,985 / 47,931 reasoning, 0 text, 0 tool calls) — two consecutive
  "continue"s burned ~96k tokens producing nothing.
- The session ended on QUOTA — credits exhausted (turn 18 error).

Consequences for the design:

- **Cap (default 3):** without it, auto-resume would have fired six
  times in a row in that session, automating the waste.
- **Skip-empty-turn guard (default on):** turns 5–6 produced nothing
  visible, so the plugin would have refused to resume them — exactly the
  two most wasteful resumes in the log.
- **The notice fixes the resume, not the waste:** the real lever on token
  burn is reasoning effort, not the resume mechanism. The README
  recommends `retryReasoningEffort: low` for the resume requests.

## Alternatives considered

- **Core patch** (allow max-tokens in `continuation.ts`): rejected by
  Veliona — requires forking DSH, rebuilding, redeploying, and
  maintaining the patch across pulls; and it only surfaces the built-in
  Continue button, it does not auto-continue. This plugin needs no fork.
- **`cordis.patch.yml` config alone:** impossible — `CONTINUABLE_FAILURES`
  is a hardcoded const and SessionController's Config has only
  `nativeOpen` + `listWorkSliceMs` (`packages/api/session-controller/src/index.ts:83-91,125`).
  Patch.yml can only install this plugin as a row.
- **v1 stealth empty retry:** superseded by this redesign — a visible
  notice is accepted, and unlike an empty message it tells the model what
  happened. The v1 core test (`resume-empty-followup.spec.ts`, PASS 1/1)
  still stands as proof that `agent.followup()` itself accepts a
  followup after a max-tokens turn; v2 only changes what message it
  sends.
