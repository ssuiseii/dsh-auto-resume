/**
 * The auto-resume settings page, browser half: the six volatile Config
 * fields over the `auto-resume` namespace the Host registers. The page
 * registers into the Plugins page's `plugins.row.config` slot under the
 * plugin's row key (`dsh-auto-resume#auto-resume`) while the Host serves
 * that namespace, so a deployment that exposes no auto-resume settings
 * shows no trace of it.
 *
 * No host change beyond the volatile Config schema is needed for the
 * namespace to exist: the settings service discovers it from the active
 * Loader entry (see DESIGN.md §7).
 */

// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the ctx.configForms Context merge. Cross-plugin collaboration
// goes through the service, never a value import (client bundle purity gate).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: the Plugins page's SlotMap merge (the 'plugins.row.config' entry).
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { AutoResumeCard } from './AutoResumeCard.tsx'
import { AUTO_RESUME_NS, AutoResumeCardController } from './auto-resume-card-controller.ts'
import { en, zh, type AutoResumeSettingsLocaleKey } from './locales.ts'

export type { AutoResumeCardProps } from './AutoResumeCard.tsx'
export type { AutoResumeCardFace, AutoResumeCardState, AutoResumeSettings } from './auto-resume-card-controller.ts'
export type { AutoResumeSettingsLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Auto-resume settings page copy. */
    'settings.autoResume': AutoResumeSettingsLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'settings.autoResume'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale', 'configForms']

/**
 * Mount the auto-resume settings page while the Host serves its namespace.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-auto-resume: dictionaries')
  const card = new AutoResumeCardController(ctx.configForms.get(AUTO_RESUME_NS))
  ctx.effect(() => () => { card.dispose() }, 'dsh-auto-resume: form subscription')
  ctx.effect(() => ctx.configForms.whileServed([AUTO_RESUME_NS], () => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
    name: 'plugins.row.config', key: 'dsh-auto-resume#auto-resume', locale: NS, inject: () => card.inject(),
  }, AutoResumeCard))), 'dsh-auto-resume: page')
}
