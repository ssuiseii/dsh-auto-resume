/** The auto-resume page's staged form over the `auto-resume` settings namespace. */

import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  SettingsFormModel, settingsNumberField, settingsTextField,
  type SettingsFieldState, type SettingsFormActions, type SettingsFormScope, type SettingsFormShell,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { settingsBooleanField, settingsModeField } from './field-specs.ts'

/**
 * Namespace of auto-resume's user-owned settings. Spelled here rather than
 * imported: a client package must not depend on a Host package. It is the
 * Loader entry id of the plugin's cordis.patch.yml row — the same id the
 * settings service exposes the namespace under.
 */
export const AUTO_RESUME_NS = 'auto-resume'

/** The auto-resume fields this page edits. `language` is deliberately not part of it: it is ordinary (non-volatile) entry config, editable only in cordis.patch.yml. */
export interface AutoResumeSettings {
  /** rescue: auto-resume on max-tokens; observe: log only. */
  mode?: 'rescue' | 'observe'
  /** Consecutive auto-resume cap; one normal turn or real user message resets it. */
  maxConsecutiveRescues?: number
  /** Never resume a truncated turn with no assistant text and no tool calls. */
  skipEmptyTurns?: boolean
  /** Temperature for resume requests; unset means unchanged. */
  retryTemperature?: number
  /** Reasoning effort ID for resume requests (e.g. low); unset means unchanged. */
  retryReasoningEffort?: string
  /** How many requests after a resume use the parameters above. */
  retryRequests?: number
}

/** What the auto-resume page renders. */
export interface AutoResumeCardState extends SettingsFormShell {
  /** rescue / observe. */
  mode: SettingsFieldState
  /** Consecutive auto-resume cap. */
  maxConsecutiveRescues: SettingsFieldState
  /** Skip empty turns. */
  skipEmptyTurns: SettingsFieldState
  /** Temperature for resume requests. */
  retryTemperature: SettingsFieldState
  /** Reasoning effort ID for resume requests. */
  retryReasoningEffort: SettingsFieldState
  /** How many requests use the resume parameters. */
  retryRequests: SettingsFieldState
}

/** The registration-side face the auto-resume page's slot entry injects. */
export interface AutoResumeCardFace extends SettingsFormActions {
  hooks: {
    /** Page snapshot bound by the renderer as useAutoResumeCard. */
    autoResumeCard: SnapshotStore<AutoResumeCardState>
  }
}

/** Bridges the `auto-resume` scope onto the page's staged form. */
export class AutoResumeCardController {
  private readonly form: SettingsFormModel<AutoResumeSettings>
  private readonly store: SnapshotStore<AutoResumeCardState>

  /** @param scope - the bound settings scope for the `auto-resume` namespace. */
  constructor(scope: SettingsFormScope<AutoResumeSettings>) {
    this.form = new SettingsFormModel(scope, [
      settingsModeField('mode'),
      settingsNumberField('maxConsecutiveRescues'),
      settingsBooleanField('skipEmptyTurns'),
      settingsNumberField('retryTemperature'),
      settingsTextField('retryReasoningEffort'),
      settingsNumberField('retryRequests'),
    ])
    this.store = this.form.bind(() => this.projection())
  }

  private projection(): AutoResumeCardState {
    return {
      ...this.form.shell(),
      mode: this.form.field('mode'),
      maxConsecutiveRescues: this.form.field('maxConsecutiveRescues'),
      skipEmptyTurns: this.form.field('skipEmptyTurns'),
      retryTemperature: this.form.field('retryTemperature'),
      retryReasoningEffort: this.form.field('retryReasoningEffort'),
      retryRequests: this.form.field('retryRequests'),
    }
  }

  /**
   * Build the face the page's slot registration injects.
   * @returns the page's snapshot and its form actions.
   */
  inject(): AutoResumeCardFace {
    return { hooks: { autoResumeCard: this.store }, ...this.form.actions() }
  }
  /** Release accepted-value subscriptions. */
  dispose(): void { this.form.dispose() }

}
