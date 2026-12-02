/**
 * Model- and user-facing copy. English is the default; only an explicit `zh`
 * selects the legacy Chinese key, which now also renders English text.
 * @module dsh-auto-resume/i18n
 */

// Legacy key, retained only for backwards compatibility: its strings are
// English now, so `zh` no longer produces Chinese output.
const ZH = {
  // The resume prompt sends the model back to its original task; it does
  // not ask it to "summarise and wrap up", or it would abandon the work in progress.
  resume: () =>
    'Your previous output was cut off at the token limit. '
    + 'Do not restate it or explain what happened. '
    + 'Continue the original task from the last real progress; your next move is a concrete action.',
  resumeSummary: (n, max) => `output cut at token limit; auto-resumed (${n}/${max})`,
  exhausted: (n) =>
    `Auto-resume fired ${n} times in a row, so automatic resume is paused. `
    + 'Check whether the task is stuck at the same point, or try a different approach.',
  exhaustedSummary: (n) => `${n} auto-resumes in a row; auto-resume paused`,
}

const EN = {
  resume: () =>
    'Your previous output was cut off at the token limit. '
    + 'Do not restate it or explain what happened. '
    + 'Continue the original task from the last real progress; your next move is a concrete action.',
  resumeSummary: (n, max) => `output cut at token limit; auto-resumed (${n}/${max})`,
  exhausted: (n) =>
    `Auto-resume fired ${n} times in a row, so automatic resume is paused. `
    + 'Check whether the task is stuck at the same point, or try a different approach.',
  exhaustedSummary: (n) => `${n} auto-resumes in a row; auto-resume paused`,
}

/**
 * @param {'zh' | 'en'} lang
 * @returns {typeof ZH}
 */
export function strings(lang) {
  return lang === 'zh' ? ZH : EN
}

/**
 * Read the UI language. The settings service is optional: read it with
 * `ctx.get`; a missing value or any error falls back to English.
 * @param {any} ctx
 * @param {'auto' | 'zh' | 'en'} preference Language in the config
 * @returns {'zh' | 'en'}
 */
export function resolveLanguage(ctx, preference) {
  if (preference === 'zh' || preference === 'en') return preference
  try {
    const settings = ctx.get?.('settings')
    const section = settings?.get?.('locale')
    const pref = section?.preference
    return typeof pref === 'string' && pref.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  } catch {
    return 'en'
  }
}
