/** The auto-resume settings page: the six volatile Config fields. */

import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import { SettingsForm, SettingsValueField } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { formLabels } from './locales.ts'
import type { AutoResumeCardFace } from './auto-resume-card-controller.ts'

/** Props the renderer binds for the auto-resume page. */
export type AutoResumeCardProps =
  PropsRuntime<'plugins.row.config'>
  & PropsLocale<'settings.autoResume'>
  & InjectFace<AutoResumeCardFace>

/**
 * Render the auto-resume one-liner or its settings form, as the Plugins page asks.
 *
 * The `form` owner prop the row page passes is the same `configForms`
 * scope this card's controller already binds (`configForms.get` returns
 * the cached form per entry id), so the card reads the controller's
 * snapshot instead of the prop — see DESIGN.md §7.
 * @param props - the view asked for, locale copy, the form snapshot, and its actions.
 * @returns the one-liner, or the form.
 */
export function AutoResumeCard(props: AutoResumeCardProps) {
  const { t } = props
  const state = props.useAutoResumeCard(snapshot => snapshot)
  if (props.view === 'summary') return t('description')
  return (
    <SettingsForm labels={formLabels(t)} state={state} onSave={props.save} onDiscard={props.discard}>
      <SettingsValueField
        id="plugin-config-auto-resume-mode"
        label={t('mode')}
        hint={t('modeHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidValue')}
        disabled={!state.writable}
        {...state.mode}
        onEdit={(text) => { props.edit('mode', text) }}
        onReset={() => { props.resetField('mode') }}
      />
      <SettingsValueField
        id="plugin-config-auto-resume-max-consecutive-rescues"
        label={t('maxConsecutiveRescues')}
        hint={t('maxConsecutiveRescuesHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidNumber')}
        numeric
        disabled={!state.writable}
        {...state.maxConsecutiveRescues}
        onEdit={(text) => { props.edit('maxConsecutiveRescues', text) }}
        onReset={() => { props.resetField('maxConsecutiveRescues') }}
      />
      <SettingsValueField
        id="plugin-config-auto-resume-skip-empty-turns"
        label={t('skipEmptyTurns')}
        hint={t('skipEmptyTurnsHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidValue')}
        disabled={!state.writable}
        {...state.skipEmptyTurns}
        onEdit={(text) => { props.edit('skipEmptyTurns', text) }}
        onReset={() => { props.resetField('skipEmptyTurns') }}
      />
      <SettingsValueField
        id="plugin-config-auto-resume-retry-temperature"
        label={t('retryTemperature')}
        hint={t('retryTemperatureHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidNumber')}
        numeric
        disabled={!state.writable}
        {...state.retryTemperature}
        onEdit={(text) => { props.edit('retryTemperature', text) }}
        onReset={() => { props.resetField('retryTemperature') }}
      />
      <SettingsValueField
        id="plugin-config-auto-resume-retry-reasoning-effort"
        label={t('retryReasoningEffort')}
        hint={t('retryReasoningEffortHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidValue')}
        disabled={!state.writable}
        {...state.retryReasoningEffort}
        onEdit={(text) => { props.edit('retryReasoningEffort', text) }}
        onReset={() => { props.resetField('retryReasoningEffort') }}
      />
      <SettingsValueField
        id="plugin-config-auto-resume-retry-requests"
        label={t('retryRequests')}
        hint={t('retryRequestsHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidNumber')}
        numeric
        disabled={!state.writable}
        {...state.retryRequests}
        onEdit={(text) => { props.edit('retryRequests', text) }}
        onReset={() => { props.resetField('retryRequests') }}
      />
    </SettingsForm>
  )
}
