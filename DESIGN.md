# DESIGN — dsh-auto-resume

A standalone plugin for DeepSeek Harness; it installs as one row in
`cordis.patch.yml` and needs no fork of the harness.

## Design choice: a visible notice, not an empty message

The resume is a **visible notice message** (`source: { kind:
'auto-resume', form: 'notice', summary }`). An empty message cannot
tell the model *what happened*, so the model would resume only from
history. The notice tells it the previous output was cut off at the
token limit and to continue from the last real progress, without
restating or explaining. The trigger (`turn/end` with `max-tokens`),
the cap, and the empty-turn guard are unchanged by this choice.

## The mechanism, with sources

All line numbers refer to DeepSeek Harness `dsh-v0.2.3-alpha.3`
unless noted; paths are repo-relative.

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
  `packages/experimental/claude-code-mods/src/host-ops.ts:398`. The
  plugin calls it with a notice message instead of the empty retry, but
  the bypass is the same one.

### 3. Resolving the live Agent and observing turns

- `ctx.agents.get(sessionId)` returns the live `Agent | undefined` —
  `packages/core/agent/src/index.ts:591-592`; `ctx.agents` is on the
  Context (`:30-31`).
- Host plugins observe turns with `ctx.on('session/event', (session, event) => ...)`
  — e.g. `packages/team/tool-agent-team/src/index.ts:128` (with
  `{ global: true }`), which is the form this plugin uses.
- The notice source kind needs no augmentation in plain JavaScript:
  `createUserMessage` is called with `{ kind: 'auto-resume', form:
  'notice', summary }`. The 120-char summary cap is the host's
  collapsed-line limit.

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
already idle. No fallback is needed. A synchronous `agent.status ===
'idle'` check inside the `turn/end` handler would always fail, which
is why the resume defers to `whenIdle()`.

Two discards protect the scheduled resume:

- **Generation counter.** Incremented on every `turn/start` for the
  session and on every real user message. If a new turn started while
  the resume was pending, the captured generation no longer matches and
  the resume is dropped.
- **Queued-input check.** `hasQueuedInput(agent.inbox)` — the host's
  Inbox interface only promises the `nextTurn` / `nextStep` lists;
  `hasPending` is only a getter on the implementation class, so both
  are checked.

### 5. Sampling overrides on resume

The first `retryRequests` requests after a resume get `temperature` /
`reasoningEffort` patched in via the `agent/request` waterfall handler,
then the override counter runs out. Reasoning-effort IDs are
provider-defined — the core type is an opaque branded string
(`packages/llm/llm/src/brand.ts:67`). For the official DeepSeek
provider the valid IDs are `off` | `low` | `high` | `max`
(`packages/llm/llm-deepseek/src/config.ts:101`,
`serialize.ts:147-148`); other providers define their own, so the
config field is a free string and the README documents the DeepSeek
values. Overrides are set only when a followup is actually accepted,
so a discarded resume never consumes them.

### 6. No default export

`packages/AGENTS.md` says function plugins named-export
`name` / `inject` / `Config` / `apply` and have **no default export** —
mixing the forms makes the Loader discard the function plugin's
namespace (postmortem `docs/postmortem/0001-acp-default-export-drops-inject.md`:
`Loader.unwrapExports` prefers `.default`, and the ACP plugin's bare
`export default apply` lost `inject` and crashed at load with
`cannot get property "agents" without inject`). This plugin exports
only the four named exports.

## Why the guards exist

- **Cap (default 3):** without it, a turn that keeps truncating would
  resume itself indefinitely until the provider's quota runs out.
- **Skip-empty-turn guard (default on):** a reasoning-only truncated
  turn produced nothing visible to continue from, so resuming it would
  spend a full output budget on more reasoning before being cut again.
- **The notice fixes the resume, not the token burn:** how much budget
  reasoning consumes is a sampling choice. The README recommends
  `retryReasoningEffort: low` for the resume requests.

## 7. Client face (settings UI)

The package ships a browser half alongside the host: a settings page
for the six Config fields, reached from the Plugins page
(**Plugins → dsh-auto-resume → Configure**). It mirrors the repo's own
agent-loop settings page (`packages/client/ui-settings-agent-loop/`)
file for file:

| This package | Repo model |
|---|---|
| `src/client/index.ts` | `ui-settings-agent-loop/src/client/index.ts` |
| `src/client/auto-resume-card-controller.ts` | `…/agent-loop-card-controller.ts` |
| `src/client/AutoResumeCard.tsx` | `…/AgentLoopCard.tsx` |
| `src/client/locales.ts` | `…/locales.ts` |
| `src/client/field-specs.ts` | (new — the shared helpers cover only number/text) |

### (a) Persistence — verified: a web edit lands in `cordis.patch.yml`

The write is done by DSH core, not by the plugin. The chain, all
verified in the harness at `dsh-v0.2.3-alpha.3`:

1. The Plugins page renders the row's form from the settings service's
   `configForms` scope for the namespace (`auto-resume` — the row id):
   `packages/client/ui-plugin-manager/src/client/PluginManagerPage.tsx:1592-1597`
   (`formFor` calls `props.configForm(id)`, which is
   `configForms.get(id)`).
2. The form's `mutate` calls the settings service
   (`packages/settings/settings/src/index.ts`, `mutate` `:368`,
   `write` `:378`), which refuses any non-volatile field (`:386-389`:
   `throw new Error(\`Config field "…" is not volatile\`)`) and
   forwards the edit to `configEditor.edit(entry, …)`.
3. The ConfigEditor commits by rewriting the profile patch file
   atomically: `packages/boot/config-editor/src/index.ts`
   (`edit` `:101` → `commit` `:243` →
   `writeFileAtomic(this.documentPath, …)` `:277`), where
   `documentPath` is `profileContext.patchPath` (`:45`).
4. That path **is** `cordis.patch.yml`:
   `PROFILE_PATCH_FILENAME = 'cordis.patch.yml'`
   (`packages/boot/app-boot/src/profile.ts:43`), and
   `patchPath = join(dir, PROFILE_PATCH_FILENAME)` (`profile.ts:242`,
   `:810`).
5. After the write the editor reconciles the Loader, so the running
   fiber sees the change (see (b)).

The plugin's part in this flow is only to declare the fields
`volatile()` in its Config schema; DSH core persists the edit to the
plugin's patch.yml row and applies it. `language` is deliberately
left ordinary (patch.yml only).

### (b) Live-apply — verified: yes, for volatile fields, no restart

- The Loader's `Entry.update`
  (`vendor/loader/src/config/entry.ts:141-178`) takes the volatile-only
  path when a config change is config-only and
  `equalExceptVolatile(legacy.config, new.config, runtime.Config)`
  (`:162-164`);
  `_commitVolatile()` (`:178-210`) then commits the new values
  into the running fiber's Volatile refs in place and emits
  `loader/volatile-update` on the fiber's own ctx — no remount,
  instance identity unchanged. A non-volatile field change goes
  through the ordinary lifecycle instead (partial dispose + reload).
- The settings service enforces the same boundary from the other side:
  `describe()` (`packages/settings/settings/src/index.ts:302-308`)
  only exposes a namespace whose schema yields a form via
  `volatileForm(schema)` (`packages/settings/settings/src/schema.ts:37`
  — returns undefined when no field is volatile), and `write()` refuses
  non-volatile paths (`:386-389`). So a namespace with no volatile fields has no
  web form at all.
- Consequence for the host, applied in `src/index.js`: all six form
  fields are declared `.volatile()` in `Config`, and every read is via
  `.get()` at use time — `observeTurnEnd` (`config.mode.get()`,
  `config.maxConsecutiveRescues.get()`, `config.skipEmptyTurns.get()`),
  `scheduleFollowup` (cap check + `config.retryRequests.get()`), and
  the `agent/request` handler (`config.retryTemperature.get()`,
  `config.retryReasoningEffort.get()`). `language` is read plain, as
  before. Verified by test, not just by reading: four live-read tests
  (`test/client-face.spec.mjs`) flip each field on duck-typed Volatile
  refs between turns and assert the next turn follows the new value.

### Slot, namespace, and form wiring

- **Slot.** `plugins.row.config` is a keyed slot whose owner is
  `PluginConfigViewProps` — `{ view: 'summary' | 'page', form?: ConfigPageForm }`
  (`packages/client/ui-plugin-manager/src/client/slot-contract.ts:180`,
  `:27-32`). The Plugins page renders the summary on the row and the
  page on Configure:
  `PluginManagerPage.tsx:741` (`view: 'summary'`) and `:746`
  (`view: 'page'`, with the `form` prop). The key is
  `rowConfigKey(pkg.name, row.rowId)` = `` `${bundle}#${rowId}` ``
  (`config-ledger.ts:48-50`), so this plugin registers under
  `dsh-auto-resume#auto-resume`. Keyed-slot register options are
  `{ key, priority? }` — no `id`/`order`/`label`
  (`packages/client/ui-slots/src/client/index.ts`, `KindOptions`
  keyed branch).
- **Namespace.** No host call registers it: the settings service's
  `describe()` enumerates active Loader entries with Config schemas
  that yield a volatile form, under the row id as the namespace
  (`packages/settings/settings/src/index.ts:312-326`). The client
  binds the same id via `ctx.configForms.get('auto-resume')`
  (`packages/client/ui-settings/src/client/config-form.ts`, `get()`
  returns the cached form per entry id) — which is the same object
  the page owner passes as the `form` prop (`formFor` wraps
  `configForms.get(id)` as `{ state: form.getSnapshot(), mutate }`,
  `PluginManagerPage.tsx:1592-1597`), so the card reads the
  controller's snapshot instead of the prop and they cannot disagree.
  The entry registers only while the Host serves the namespace, via
  `configForms.whileServed` (`config-form.ts:308`), mirroring
  agent-loop.
- **Hooks seat.** The inject face carries
  `hooks: { autoResumeCard }`; the renderer exposes it to the
  component as `useAutoResumeCard` by the fixed rule
  `` `use${name[0].toUpperCase()}${name.slice(1)}` ``
  (`packages/client/ui-slots/src/client/renderer.ts:43`,
  `standardHookPropName`).
- **Form model.** `SettingsFormModel` + `SettingsForm` +
  `SettingsValueField` from
  `@deepseek-ai/dsh-client-ui-primitives/client`
  (`packages/client/ui-primitives/src/client/settings-form/form-model.ts`,
  `SettingsForm.tsx`, `fields.tsx`): staged edits, save-only writes,
  revision-fenced `mutate`, overridden badges from user-layer
  presence. Only `settingsNumberField` and `settingsTextField` exist
  as helpers (`form-model.ts:156`, `:177`) — there is **no boolean or
  select helper**, and `SettingsValueField` is a text input only, so
  `mode` and `skipEmptyTurns` get custom `SettingsFieldSpec`s
  (`src/client/field-specs.ts`: `rescue`/`observe` and `true`/`false`
  as text, anything else rejected so an invalid draft blocks the
  save). A select/checkbox control would need a new shared component
  in the repo; it is not invented here.
- **Locales.** `en` is complete; `zh` mirrors the English copy for
  now — proper `zh` and the other six languages (`ja`, `es`, `fr`, `de`,
  `ru`, `pt`) are follow-ups, not blockers.
- **Package shape.** `package.json` declares the `./client` export
  (`lib/client.js` + `lib/types/client/index.d.ts`) and the
  `dsh.client` manifest (`platform: web`, inject list mirroring
  `ui-settings-agent-loop`), per
  `docs/cookbook/adding-a-package.md:38` and
  `docs/cookbook/adding-a-settings-card.md` §5. The `tsdown.config.ts`
  mirrors the repo's client packages (`clientBundle(import.meta.dirname,
  ['src/index.js'])` — the host entry, since the host is hand-written
  JS and `tsc` emits nothing for it under `lib/types/`; the old
  `['lib/types/index.js']` entry made `tsdown` fail with
  `UNRESOLVED_ENTRY`) — the preset itself lives at
  `packages/client/tsdown.client.ts` and is not published, so that
  import resolves only once the package is vendored into the repo
  tree (or the preset is reproduced for a standalone build).

### Verification of the client face (what was actually checked)

- **Real preset bundle:** `tsdown` with the repo's
  `packages/client/tsdown.client.ts` emits `lib/client.js` (CJS
  lazy-factory via `window.__ModuleLoader__.load`, client
  externals as `require`) and `lib/index.js` (host); the emitted
  `lib/client.js` was read back and registers `plugins.row.config`
  under `dsh-auto-resume#auto-resume`. The checked-in
  `tsdown.config.ts` is the vendored form.
- **`oxlint src/ test/`:** 0 warnings, 0 errors.
- **`node --test`:** 16/16 pass — the original 10 host tests plus 6
  new client-face tests (field-spec round-trips + live volatile reads).
- **Typecheck:** `tsc -p tsconfig.client.json` (paths into the harness
  repo) reports 0 errors in this package's files but 623 errors, all in
  repo sources — the repo's client packages cannot typecheck outside
  the repo tree because their referenced `lib/types` outputs are only
  produced by a repo build. The typecheck is therefore weak
  evidence for the client code; the bundle + the source-verified API
  mirror above is the stronger check. Full typecheck waits for
  vendoring, when the repo's client declarations are built.
- **Still unproven:** real web rendering of the page, the
  edit → save → apply round trip in a live deployment, and the
  `tsdown.config.ts` import resolving after vendoring.

## Alternatives considered

- **Core patch** (allow max-tokens in `continuation.ts`): rejected —
  requires forking DSH, rebuilding, redeploying, and maintaining the
  patch across pulls; and it only surfaces the built-in Continue
  button, it does not auto-continue. This plugin needs no fork.
- **`cordis.patch.yml` config alone:** impossible — `CONTINUABLE_FAILURES`
  is a hardcoded const and SessionController's Config has only
  `nativeOpen` + `listWorkSliceMs` (`packages/api/session-controller/src/index.ts:83-91,125`).
  Patch.yml can only install this plugin as a row.
- **Empty retry message:** an empty message cannot tell the model what
  happened, so the notice form is used instead.
