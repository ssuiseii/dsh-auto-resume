/** Locale bundles for the auto-resume settings page. */

import type { SettingsFormLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** Locale keys the page renders. */
export type AutoResumeSettingsLocaleKey =
  | 'title' | 'description'
  | 'mode' | 'modeHint'
  | 'maxConsecutiveRescues' | 'maxConsecutiveRescuesHint'
  | 'skipEmptyTurns' | 'skipEmptyTurnsHint'
  | 'retryTemperature' | 'retryTemperatureHint'
  | 'retryReasoningEffort' | 'retryReasoningEffortHint'
  | 'retryRequests' | 'retryRequestsHint'
  | 'overridden' | 'reset' | 'readOnly' | 'unavailable'
  | 'save' | 'saving' | 'saveFailed' | 'invalidNumber' | 'invalidValue'

/** English copy. */
export const en: Record<AutoResumeSettingsLocaleKey, string> = {
  title: 'Auto-resume',
  description: 'Automatically resume a turn cut off at the output-token limit, with a visible notice in the conversation.',
  mode: 'Mode',
  modeHint: 'rescue: auto-resume on max-tokens. observe: log only, never resume.',
  maxConsecutiveRescues: 'Consecutive resume cap',
  maxConsecutiveRescuesHint: 'How many truncated turns in a row are auto-resumed before the plugin pauses. One normal turn or real user message resets the count.',
  skipEmptyTurns: 'Skip empty turns',
  skipEmptyTurnsHint: 'true: never resume a truncated turn that produced no assistant text and no tool calls (reasoning-only cuts). false: resume those too.',
  retryTemperature: 'Resume temperature',
  retryTemperatureHint: 'Temperature the resume requests use; leave blank to keep the current sampling unchanged.',
  retryReasoningEffort: 'Resume reasoning effort',
  retryReasoningEffortHint: 'Reasoning effort ID the resume requests use (off, low, high, max); leave blank to keep the current effort unchanged.',
  retryRequests: 'Resume requests',
  retryRequestsHint: 'How many requests after a resume use the temperature and effort above.',
  overridden: 'Overridden',
  reset: 'Reset to default',
  readOnly: 'This deployment stores settings read-only.',
  unavailable: 'This plugin is not loaded, so it cannot be configured right now.',
  save: 'Save',
  saving: 'Saving…',
  saveFailed: 'The deployment did not accept these values; they were left for you to correct.',
  invalidNumber: 'Enter a number, or leave blank to use the default.',
  invalidValue: 'Enter one of the accepted values, or leave blank to use the default.',
}

/**
 * Simplified Chinese copy. Mirrors the English copy for now (the same
 * stand-in the loop-rescue reference plugin uses); proper zh copy is a
 * follow-up, not a blocker for the draft.
 */
export const zh: Record<AutoResumeSettingsLocaleKey, string> = { ...en }

/**
 * The form frame's copy, read from this page's dictionary.
 * @param t - the page's locale reader.
 * @returns the labels the shared settings form renders.
 */
export function formLabels(t: (key: AutoResumeSettingsLocaleKey) => string): SettingsFormLabels {
  return { unavailable: t('unavailable'), readOnly: t('readOnly'), saveFailed: t('saveFailed'), save: t('save'), saving: t('saving') }
}
