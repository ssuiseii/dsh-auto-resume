/**
 * Client-face tests: the field specs (mode / boolean) and the host's
 * live volatile reads.
 *
 * The field specs live in a .ts file with only `import type` imports, so
 * node 24's type stripping imports them directly with no build step.
 *
 * The live-read tests apply the host with duck-typed Volatile refs backed
 * by a mutable record, standing in for what the Loader's `_commitVolatile`
 * does when a web edit lands: the refs stay the same objects, their
 * values change, and the host must see the new values on the next turn.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../src/index.js'
import { settingsBooleanField, settingsModeField } from '../src/client/field-specs.ts'

const MAX_TOKENS = { kind: 'max-tokens' }

/** Session-log events for a truncated turn that did visible work: text + a tool call. */
function visibleTurnEvents(turn) {
  return [
    { type: 'assistant/message', data: { turn, message: { content: [{ type: 'text', text: 'partial work' }] } } },
    { type: 'tool/call', data: { turn } },
  ]
}

/** Session-log events for a truncated turn that only reasoned: no text, no tool calls. */
function reasoningOnlyTurnEvents(turn) {
  return [
    { type: 'assistant/message', data: { turn, message: { content: [{ type: 'reasoning', text: 'thinking...' }] } } },
  ]
}

const tick = () => new Promise((r) => setTimeout(r, 0))

/**
 * Harness whose config fields are Volatile refs over a mutable record.
 * `set(field, value)` simulates a web edit landing in the running fiber.
 */
function harnessLive(initial = {}) {
  const values = {
    mode: 'rescue',
    maxConsecutiveRescues: 3,
    skipEmptyTurns: true,
    retryTemperature: undefined,
    retryReasoningEffort: undefined,
    retryRequests: 1,
    ...initial,
  }
  const ref = (field) => ({ get: () => values[field] })
  const config = {
    mode: ref('mode'),
    maxConsecutiveRescues: ref('maxConsecutiveRescues'),
    skipEmptyTurns: ref('skipEmptyTurns'),
    retryTemperature: ref('retryTemperature'),
    retryReasoningEffort: ref('retryReasoningEffort'),
    retryRequests: ref('retryRequests'),
    language: 'en',
  }
  const listeners = {}
  let resolveIdle
  const session = { id: 's1', events: [], snapshotEvents() { return this.events } }
  const agent = {
    session,
    followups: [], injected: [],
    inbox: { hasPending: false },
    whenIdle: () => new Promise((r) => { resolveIdle = r }),
    followup(m) { this.followups.push(m) },
    inject(m) { this.injected.push(m) },
  }
  const ctx = {
    on: (name, fn) => { listeners[name] = fn },
    agents: { get: () => agent },
    logger: { warn: () => {}, debug: () => {} },
    get: () => undefined,
  }
  apply(ctx, config)
  const turnStart = (turn) => listeners['session/event'](session, { type: 'turn/start', data: { turn } })
  const turnEnd = (turn, reason) => listeners['session/event'](session, { type: 'turn/end', data: { turn, reason } })
  const request = (payload, next) => listeners['agent/request'](payload, next)
  return {
    agent, session, values,
    set: (field, value) => { values[field] = value },
    turnStart, turnEnd, request,
    idle: () => resolveIdle?.(),
  }
}

async function runTruncatedTurn(h, turn, events) {
  h.turnStart(turn)
  h.session.events = events(turn)
  h.turnEnd(turn, MAX_TOKENS)
  h.idle(); await tick()
}

test('mode field: format/parse round-trips rescue and observe, rejects the rest', () => {
  const spec = settingsModeField('mode')
  assert.equal(spec.field, 'mode')
  assert.equal(spec.format('rescue'), 'rescue')
  assert.equal(spec.format('observe'), 'observe')
  assert.equal(spec.format('bogus'), '')
  assert.equal(spec.format(undefined), '')
  assert.deepEqual(spec.parse('rescue'), { kind: 'set', value: 'rescue' })
  assert.deepEqual(spec.parse(' observe '), { kind: 'set', value: 'observe' })
  assert.deepEqual(spec.parse(''), { kind: 'clear' })
  assert.equal(spec.parse('bogus'), undefined)
})

test('boolean field: format/parse round-trips true and false, rejects the rest', () => {
  const spec = settingsBooleanField('skipEmptyTurns')
  assert.equal(spec.field, 'skipEmptyTurns')
  assert.equal(spec.format(true), 'true')
  assert.equal(spec.format(false), 'false')
  assert.equal(spec.format('true'), '')
  assert.deepEqual(spec.parse('true'), { kind: 'set', value: true })
  assert.deepEqual(spec.parse('FALSE'), { kind: 'set', value: false })
  assert.deepEqual(spec.parse('  '), { kind: 'clear' })
  assert.equal(spec.parse('yes'), undefined)
})

test('live read: flipping mode observe -> rescue between turns changes the next turn', async () => {
  const h = harnessLive({ mode: 'observe' })
  await runTruncatedTurn(h, 1, visibleTurnEvents)
  assert.equal(h.agent.followups.length, 0)
  h.set('mode', 'rescue')
  await runTruncatedTurn(h, 2, visibleTurnEvents)
  assert.equal(h.agent.followups.length, 1)
})

test('live read: raising the cap between turns resumes again after the pause', async () => {
  const h = harnessLive({ maxConsecutiveRescues: 1 })
  await runTruncatedTurn(h, 1, visibleTurnEvents)
  assert.equal(h.agent.followups.length, 1)
  await runTruncatedTurn(h, 2, visibleTurnEvents)
  assert.equal(h.agent.followups.length, 1)
  assert.equal(h.agent.injected.length, 1)
  h.set('maxConsecutiveRescues', 3)
  await runTruncatedTurn(h, 3, visibleTurnEvents)
  assert.equal(h.agent.followups.length, 2)
})

test('live read: flipping skipEmptyTurns between turns resumes a reasoning-only cut', async () => {
  const h = harnessLive({ skipEmptyTurns: true })
  await runTruncatedTurn(h, 1, reasoningOnlyTurnEvents)
  assert.equal(h.agent.followups.length, 0)
  h.set('skipEmptyTurns', false)
  await runTruncatedTurn(h, 2, reasoningOnlyTurnEvents)
  assert.equal(h.agent.followups.length, 1)
})

test('live read: clearing retryTemperature between resumes stops patching requests', async () => {
  const h = harnessLive({ retryTemperature: 0.5, retryRequests: 1 })
  await runTruncatedTurn(h, 1, visibleTurnEvents)
  assert.equal(h.agent.followups.length, 1)
  const patched = await h.request({ agent: h.agent }, async () => ({ temperature: 0.9 }))
  assert.equal(patched.temperature, 0.5)
  await runTruncatedTurn(h, 2, visibleTurnEvents)
  assert.equal(h.agent.followups.length, 2)
  h.set('retryTemperature', undefined)
  const unpatched = await h.request({ agent: h.agent }, async () => ({ temperature: 0.9 }))
  assert.equal(unpatched.temperature, 0.9)
})
