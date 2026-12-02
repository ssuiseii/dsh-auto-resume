import z from "@deepseek-ai/schemastery";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
//#region src/i18n.js
/**
* Model- and user-facing copy. English is the default; only an explicit `zh`
* selects the legacy Chinese key, which now also renders English text.
* @module dsh-auto-resume/i18n
*/
const ZH = {
	resume: () => "Your previous output was cut off at the token limit. Do not restate it or explain what happened. Continue the original task from the last real progress; your next move is a concrete action.",
	resumeSummary: (n, max) => `output cut at token limit; auto-resumed (${n}/${max})`,
	exhausted: (n) => `Auto-resume fired ${n} times in a row, so automatic resume is paused. Check whether the task is stuck at the same point, or try a different approach.`,
	exhaustedSummary: (n) => `${n} auto-resumes in a row; auto-resume paused`
};
const EN = {
	resume: () => "Your previous output was cut off at the token limit. Do not restate it or explain what happened. Continue the original task from the last real progress; your next move is a concrete action.",
	resumeSummary: (n, max) => `output cut at token limit; auto-resumed (${n}/${max})`,
	exhausted: (n) => `Auto-resume fired ${n} times in a row, so automatic resume is paused. Check whether the task is stuck at the same point, or try a different approach.`,
	exhaustedSummary: (n) => `${n} auto-resumes in a row; auto-resume paused`
};
/**
* @param {'zh' | 'en'} lang
* @returns {typeof ZH}
*/
function strings(lang) {
	return lang === "zh" ? ZH : EN;
}
/**
* Read the UI language. The settings service is optional: read it with
* `ctx.get`; a missing value or any error falls back to English.
* @param {any} ctx
* @param {'auto' | 'zh' | 'en'} preference Language in the config
* @returns {'zh' | 'en'}
*/
function resolveLanguage(ctx, preference) {
	if (preference === "zh" || preference === "en") return preference;
	try {
		const pref = ((ctx.get?.("settings"))?.get?.("locale"))?.preference;
		return typeof pref === "string" && pref.toLowerCase().startsWith("zh") ? "zh" : "en";
	} catch {
		return "en";
	}
}
//#endregion
//#region src/index.js
/**
* dsh-auto-resume: automatically resume a turn cut off at the output-token
* ceiling, with a visible notice message in the conversation.
*
* ## Flow
*
* 1. Watch `turn/end` (global session events) for `reason.kind === 'max-tokens'`;
* 2. Check the guards: consecutive-rescue cap, and (by default) skip turns
*    that produced no visible output at all;
* 3. Obtain `agent.whenIdle()` and, once the agent is really idle, send a
*    `followup()` with a notice message that tells the model its previous
*    output was cut off and to continue from the last real progress;
* 4. The first N resume requests may optionally use a different set of
*    sampling parameters (temperature / reasoning effort);
* 5. When consecutive auto-resumes reach the cap, stop resuming and leave
*    an exhausted notice for the user to handle.
*
* The notice is visible in the conversation on purpose: it is a normal
* user-role message with `source: { kind: 'auto-resume', form: 'notice' }`.
* An empty message could not tell the model what happened, so the notice
* form is used instead — a visible "continue" in the conversation is
* accepted, and the notice also tells the model what happened.
*
* This plugin has no repetition detector: it only fires on `max-tokens`
* turn ends.
*
* @module dsh-auto-resume
*/
const name = "auto-resume";
/** Find the session's Agent via `ctx.agents.get(sessionId)`; must be declared, otherwise activation fails. */
const inject = ["agents"];
const Config = z.object({
	mode: z.union(["rescue", "observe"]).default("rescue").volatile().description("rescue: auto-resume on max-tokens; observe: log only"),
	maxConsecutiveRescues: z.natural().min(1).default(3).volatile().description("Consecutive auto-resume cap; one normal turn or real user message resets it"),
	skipEmptyTurns: z.boolean().default(true).volatile().description("Never resume a truncated turn with no assistant text and no tool calls"),
	retryTemperature: z.number().min(0).max(2).volatile().description("temperature to use for resume requests; unset means unchanged"),
	retryReasoningEffort: z.string().volatile().description("Reasoning effort ID to use for resume requests (e.g. low); unset means unchanged"),
	retryRequests: z.natural().default(1).volatile().description("How many requests after a resume use the parameters above"),
	language: z.union([
		"auto",
		"zh",
		"en"
	]).default("auto").description("Prompt language; auto follows the UI, default English")
});
const SOURCE = { kind: "auto-resume" };
/**
* Build a plugin-sourced notice message.
* @param {string} text
* @param {string} summary One sentence shown on the chat area's collapsed line (host limit 120 chars)
*/
function notice(text, summary) {
	return createUserMessage({
		content: [{
			type: "text",
			text
		}],
		source: {
			...SOURCE,
			form: "notice",
			summary: summary.slice(0, 120)
		}
	});
}
/**
* Whether the user already has queued input. The host's Inbox interface only
* promises the `nextTurn` / `nextStep` lists; `hasPending` is just a getter on
* the dsh-agent-loop implementation class, not in the interface, so check both.
* Missing fields are treated as no queued input.
* @param {any} inbox `agent.inbox`
*/
function hasQueuedInput(inbox) {
	if (inbox === void 0 || inbox === null) return false;
	if (inbox.hasPending === true) return true;
	return Array.isArray(inbox.nextTurn) && inbox.nextTurn.length > 0 || Array.isArray(inbox.nextStep) && inbox.nextStep.length > 0;
}
/**
* Whether the truncated turn left anything worth resuming from: at least
* one assistant text block with non-empty text, one tool-call block, or
* one dispatched `tool/call`. Reasoning-only steps produce none of these. When the
* session cannot be read, assume visible output so a missing reader never
* blocks the core function; the guard is an optimisation, not the trigger.
* @param {any} session
* @param {number} turn
*/
function turnProducedVisibleOutput(session, turn) {
	if (session === void 0 || session === null || typeof session.snapshotEvents !== "function") return true;
	for (const event of session.snapshotEvents()) if (event.type === "assistant/message" && event.data.turn === turn) for (const block of event.data.message.content) {
		if (block.type === "text" && block.text.trim() !== "") return true;
		if (block.type === "tool-call") return true;
	}
	else if (event.type === "tool/call" && event.data.turn === turn) return true;
	return false;
}
/**
* @typedef {object} ResumeState
* @property {number} consecutive Consecutive auto-resumes fired
* @property {number} overrides Remaining requests that need sampling overrides
* @property {number} generation Increments on each new turn / real user message; compare before resuming to tell whether a new call started meanwhile
*/
/**
* @param {any} ctx
* @param {any} config
*/
function apply(ctx, config) {
	/** @type {WeakMap<object, ResumeState>} */
	const states = /* @__PURE__ */ new WeakMap();
	const stateOf = (agent) => {
		let s = states.get(agent);
		if (s === void 0) {
			s = {
				consecutive: 0,
				overrides: 0,
				generation: 0
			};
			states.set(agent, s);
		}
		return s;
	};
	const lang = () => resolveLanguage(ctx, config.language);
	/**
	* Resume after the turn ends. `turn/end` is appended while the driver is
	* still running (agent-loop `agent.ts`, `turn/end` append in the turn
	* driver's `finally`), so `whenIdle()` obtained here resolves only once
	* the driver has really gone idle (`kick()`'s `finally` flips the phase
	* to idle, then resolves the activity promise `whenIdle()` awaits). If a
	* new turn started meanwhile (user spoke, another plugin woke it), this
	* resume is discarded via the generation check.
	*/
	function scheduleFollowup(agent, state, message) {
		if (typeof agent.whenIdle !== "function" || typeof agent.followup !== "function") return;
		const generation = state.generation;
		const idle = agent.whenIdle();
		Promise.resolve(idle).then(() => {
			if (state.generation !== generation) return;
			if (hasQueuedInput(agent.inbox)) return;
			if (state.consecutive >= config.maxConsecutiveRescues.get()) return;
			try {
				agent.followup(message);
			} catch (error) {
				ctx.logger.warn(`auto-resume: resume failed: ${String(error)}`);
				return;
			}
			state.consecutive++;
			state.overrides = config.retryRequests.get();
			ctx.logger.debug("auto-resume: resumed after max-tokens cut");
		}).catch((error) => {
			ctx.logger.warn(`auto-resume: resume failed: ${String(error)}`);
		});
	}
	/**
	* A real user message takes over the session: the streak resets and any
	* pending auto-resume is discarded (generation bump). The plugin's own
	* notice messages (`source.kind === 'auto-resume'`) and other non-user
	* sources (runtime-context, skill catalog, agent instructions) never
	* reset anything: they are continuations or system facts, not new input.
	*/
	function observeUserMessage(session, event) {
		if (event.data.source.kind !== "user") return;
		if (!event.data.content.some((block) => block.type === "text" && block.text.trim() !== "")) return;
		const agent = ctx.agents.get(session.id);
		if (agent === void 0) return;
		const state = stateOf(agent);
		state.consecutive = 0;
		state.generation++;
	}
	function observeTurnEnd(session, event) {
		const agent = ctx.agents.get(session.id);
		if (agent === void 0) return;
		const state = stateOf(agent);
		if (event.data.reason.kind !== "max-tokens") {
			state.consecutive = 0;
			return;
		}
		const s = strings(lang());
		if (config.mode.get() === "observe") {
			ctx.logger.warn(`auto-resume: turn ${event.data.turn} ended max-tokens (observe mode; not resuming)`);
			return;
		}
		if (state.consecutive >= config.maxConsecutiveRescues.get()) {
			ctx.logger.warn(`auto-resume: ${state.consecutive} consecutive resumes; auto-resume paused`);
			agent.inject?.(notice(s.exhausted(state.consecutive), s.exhaustedSummary(state.consecutive)));
			return;
		}
		if (config.skipEmptyTurns.get() && !turnProducedVisibleOutput(session, event.data.turn)) {
			ctx.logger.warn(`auto-resume: turn ${event.data.turn} produced no visible output; not resuming`);
			return;
		}
		scheduleFollowup(agent, state, notice(s.resume(), s.resumeSummary(state.consecutive + 1, config.maxConsecutiveRescues.get())));
	}
	ctx.on("session/event", (session, event) => {
		if (event.type === "user/message") observeUserMessage(session, event);
		else if (event.type === "turn/start") {
			const agent = ctx.agents.get(session.id);
			if (agent !== void 0) stateOf(agent).generation++;
		} else if (event.type === "turn/end") observeTurnEnd(session, event);
	}, { global: true });
	ctx.on("agent/request", async (payload, next) => {
		const resolved = await next();
		const agent = payload?.agent;
		if (agent === void 0) return resolved;
		const state = states.get(agent);
		if (state === void 0 || state.overrides <= 0) return resolved;
		state.overrides--;
		const patch = {};
		const temperature = config.retryTemperature.get();
		if (temperature !== void 0) patch.temperature = temperature;
		const effort = config.retryReasoningEffort.get();
		if (effort) patch.reasoningEffort = effort;
		return Object.keys(patch).length === 0 ? resolved : {
			...resolved,
			...patch
		};
	});
}
//#endregion
export { Config, apply, inject, name };
