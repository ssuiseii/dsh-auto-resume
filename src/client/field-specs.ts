/**
 * Field specs the shared settings-form helpers do not provide: the
 * `mode` union and the `skipEmptyTurns` boolean. The shared field control
 * (`SettingsValueField`) is a text input, so both specs accept the text
 * the control produces and refuse anything else — an invalid draft blocks
 * the save rather than discarding the edit.
 *
 * Kept in its own module with no runtime imports so the conversion logic
 * is unit-testable in plain node (see test/client-face.spec.mjs).
 */

import type { SettingsFieldSpec } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** The two mode values the Host Config accepts. */
export const MODE_VALUES = ['rescue', 'observe'] as const

/**
 * A `rescue` / `observe` field. An empty draft clears the field (back to
 * the schema default); any other text that is not one of the two values
 * is not a value the field accepts.
 * @param field - field name inside the namespace section.
 * @returns the field's conversion spec.
 */
export function settingsModeField(field: string): SettingsFieldSpec {
  return {
    field,
    format: value => typeof value === 'string' && (MODE_VALUES as readonly string[]).includes(value) ? value : '',
    parse: (text) => {
      const trimmed = text.trim()
      if (trimmed === '') return { kind: 'clear' }
      return (MODE_VALUES as readonly string[]).includes(trimmed) ? { kind: 'set', value: trimmed } : undefined
    },
  }
}

/**
 * A boolean field, typed as `true` / `false`. An empty draft clears the
 * field; anything else that is not one of those two words is not a value
 * the field accepts.
 * @param field - field name inside the namespace section.
 * @returns the field's conversion spec.
 */
export function settingsBooleanField(field: string): SettingsFieldSpec {
  return {
    field,
    format: value => typeof value === 'boolean' ? String(value) : '',
    parse: (text) => {
      const trimmed = text.trim().toLowerCase()
      if (trimmed === '') return { kind: 'clear' }
      if (trimmed === 'true') return { kind: 'set', value: true }
      if (trimmed === 'false') return { kind: 'set', value: false }
      return undefined
    },
  }
}
