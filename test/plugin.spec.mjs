import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, Config } from '../src/index.js'

const MAX_TOKENS = { kind: 'max-tokens' }

function harness(cfg = {}) {
  const listeners = {}
  const logs = []
  let resolveIdle
  const session = {
    id: 's1',
    events: [],
    snapshotEvents() { return this.events },
  }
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
    logger: { warn: (m) => logs.push(m), debug: () => {} },
    get: () => undefined,
  }
  apply(ctx, new Config(cfg))
  const turnStart = (turn) => listeners['session/event'](session, { type: 'turn/start', data: { turn } })
  const turnEnd = (turn, reason) => listeners['session/event'](session, { type: 'turn/end', data: { turn, reason } })
  const userMessage = (text) => listeners['session/event'](session, {
    type: 'user/message',
    data: { content: [{ type: 'text', text }], source: { kind: 'user' } },
  })
  return { agent, session, logs, turnStart, turnEnd, userMessage, idle: () => resolveIdle?.(), listeners }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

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

async function runTruncatedTurn(h, turn) {
  h.turnStart(turn)
  h.session.events = visibleTurnEvents(turn)
  h.turnEnd(turn, MAX_TOKENS)
  h.idle(); await tick()
}

test('max-tokens turn/end schedules a visible notice followup after idle', async () => {
  const h = harness()
  h.turnStart(1)
  h.session.events = visibleTurnEvents(1)
  h.turnEnd(1, MAX_TOKENS)
  assert.equal(h.agent.followups.length, 0)
  h.idle(); await tick()
  assert.equal(h.agent.followups.length, 1)
  const msg = h.agent.followups[0]
  assert.equal(msg.source.kind, 'auto-resume')
  assert.equal(msg.source.form, 'notice')
  assert.equal(msg.source.summary, 'output cut at token limit; auto-resumed (1/3)')
  assert.match(msg.content[0].text, /cut off at the token limit/)
  assert.match(msg.content[0].text, /Continue the original task/)
})

test('cap of 3: the 4th max-tokens turn injects the exhausted notice instead of resuming', async () => {
  const h = harness()
  for (let turn = 1; turn <= 3; turn++) await runTruncatedTurn(h, turn)
  assert.equal(h.agent.followups.length, 3)
  assert.equal(h.agent.injected.length, 0)
  await runTruncatedTurn(h, 4)
  assert.equal(h.agent.followups.length, 3)
  assert.equal(h.agent.injected.length, 1)
  assert.equal(h.agent.injected[0].source.kind, 'auto-resume')
  assert.equal(h.agent.injected[0].source.form, 'notice')
  assert.match(h.agent.injected[0].source.summary, /auto-resume paused/)
})

test('a reasoning-only truncated turn is skipped when skipEmptyTurns is true', async () => {
  const h = harness()
  h.turnStart(1)
  h.session.events = reasoningOnlyTurnEvents(1)
  h.turnEnd(1, MAX_TOKENS)
  h.idle(); await tick()
  assert.equal(h.agent.followups.length, 0)
  assert.ok(h.logs.some((l) => l.includes('no visible output')))
})

test('skipEmptyTurns false resumes a reasoning-only turn', async () => {
  const h = harness({ skipEmptyTurns: false })
  h.turnStart(1)
  h.session.events = reasoningOnlyTurnEvents(1)
  h.turnEnd(1, MAX_TOKENS)
  h.idle(); await tick()
  assert.equal(h.agent.followups.length, 1)
})

test('observe mode sends nothing', async () => {
  const h = harness({ mode: 'observe' })
  h.turnStart(1)
  h.session.events = visibleTurnEvents(1)
  h.turnEnd(1, MAX_TOKENS)
  h.idle(); await tick()
  assert.equal(h.agent.followups.length, 0)
  assert.equal(h.agent.injected.length, 0)
})

test('if a new turn already started before resuming, do not resume again', async () => {
  const h = harness()
  h.turnStart(1)
  h.session.events = visibleTurnEvents(1)
  h.turnEnd(1, MAX_TOKENS)
  h.turnStart(2)
  h.idle(); await tick()
  assert.equal(h.agent.followups.length, 0)
})

// The host's Inbox interface only promises the nextTurn / nextStep lists; hasPending is just a getter on the implementation class.
const queued = { id: 'm-queued', role: 'user', content: [{ type: 'text', text: 'A queued message from the user' }], source: { kind: 'user' } }

test('before resuming, the user already has a queued message: do not resume', async () => {
  const h = harness()
  h.turnStart(1)
  h.session.events = visibleTurnEvents(1)
  h.turnEnd(1, MAX_TOKENS)
  h.agent.inbox = { nextTurn: [queued], nextStep: [] }
  h.idle(); await tick()
  assert.equal(h.agent.followups.length, 0)
})

test('a completed turn resets the consecutive count', async () => {
  const h = harness()
  await runTruncatedTurn(h, 1)
  assert.equal(h.agent.followups.length, 1)
  h.turnStart(2)
  h.turnEnd(2, { kind: 'completed' })
  await runTruncatedTurn(h, 3)
  await runTruncatedTurn(h, 4)
  await runTruncatedTurn(h, 5)
  assert.equal(h.agent.followups.length, 4)
})

test('a real user message resets the consecutive count', async () => {
  const h = harness()
  await runTruncatedTurn(h, 1)
  assert.equal(h.agent.followups.length, 1)
  h.userMessage('do something else instead')
  await runTruncatedTurn(h, 2)
  await runTruncatedTurn(h, 3)
  await runTruncatedTurn(h, 4)
  assert.equal(h.agent.followups.length, 4)
})

test('resume requests use retryTemperature and retryReasoningEffort, only once', async () => {
  const h = harness({ retryTemperature: 1.1, retryReasoningEffort: 'low' })
  await runTruncatedTurn(h, 1)
  assert.equal(h.agent.followups.length, 1)
  const base = { provider: 'p', model: 'm', temperature: 0.6 }
  const a = await h.listeners['agent/request']({ agent: h.agent }, async () => base)
  const b = await h.listeners['agent/request']({ agent: h.agent }, async () => base)
  assert.equal(a.temperature, 1.1)
  assert.equal(a.reasoningEffort, 'low')
  assert.equal(b.temperature, 0.6)
  assert.equal(b.reasoningEffort, undefined)
})
