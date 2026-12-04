import { setupActionFields } from './setupArrangements.js'

export const setupConsentFields = fields => fields.filter(field => field?.type === 'boolean' && field.transient_consent === true)
export const setupFormValues = (fields, values = {}) => Object.fromEntries(fields
  .filter(field => field.transient_consent !== true && Object.hasOwn(values, field.key))
  .map(field => [field.key, values[field.key]]))

// A checklist retry has no fresh agreement. Only the action form supplies these
// transient values from its current, local checkbox state.
export const setupActionDraftValues = (action, fields, values) => setupFormValues(setupActionFields(action, fields), values)

export function setupConsentValues(fields, checked = {}, operation = 'apply') {
  return Object.fromEntries(setupConsentFields(fields).map(field => [field.key, operation === 'apply' && checked[field.key] === true]))
}
