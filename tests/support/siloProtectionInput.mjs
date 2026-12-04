export const protectionId = 'silo::protection'
export const consentKeys = ['silo::disable_empty_trash', 'silo::disable_autoscan']
export const consentLabels = [
  'Agree to disable empty trash after scan',
  'Agree to disable Autoscan',
]
export function protectionEvidence({ trash = true, autoscan = true, states = ['not_requested', 'not_requested'], restart = false, verified = false } = {}) {
  return { level: 'silo_protection', setting_changes: [
    { key: 'scanner.empty_trash_after_scan', label: 'Empty trash after scan', current: trash, requested: false, state: states[0], api_only: true },
    { key: 'autoscan.enabled', label: 'Autoscan', current: autoscan, requested: false, state: states[1] },
  ], restart_required: restart, runtime_verified: verified }
}
export function protectionSetupInput() {
  const fields = [
    { key: 'silo::api_key', resource_id: 'silo', service_key: 'silo', type: 'password', label: 'Native Silo application key', configured: true },
    { key: 'silo::save_protection_key', resource_id: 'silo', service_key: 'silo', type: 'boolean', default: false, label: 'Save this key for the protection policy' },
    ...consentKeys.map((key, index) => ({ key, resource_id: 'silo', service_key: 'silo', type: 'boolean', default: false, transient_consent: true, label: consentLabels[index], description: index === 0 ? 'Allow this Apply to disable automatic removal of missing library catalog entries. This API-only setting does not delete media files. Restart Silo through its service controls when playback is finished, then Recheck.' : 'Allow this Apply to disable Autoscan while preserving polling intervals, debounce, connections and sources. Avoid concurrent edits to Autoscan settings. This does not cancel scans, restart Silo or enable a DUMB protection policy.' })),
  ]
  const action = { id: protectionId, source: 'silo', service_key: 'silo', action: 'protection', label: 'Prepare Silo for library protection', automation: 'after_input', explicit_consent: true, requires_runtime_verification: true, required_setting_keys: ['scanner.empty_trash_after_scan', 'autoscan.enabled'], consent_scope: "DUMB changes only the settings you agree to. It does not restart Silo, cancel scans or enable DUMB's protection policy.", previewable: true, required: true, retryable: true, execution: 'waiting_input', verification: 'not_checked', input_fields: fields.map(field => field.key), evidence: protectionEvidence(),
    instructions: [
      'Review the current settings, agree only to the changes you want, then choose Apply configuration.',
      'DUMB can apply the API-only empty-trash setting; it controls cleanup of missing library entries.',
      'This request does not restart Silo or enable DUMB’s protection policy.',
      'After saving, wait until playback has finished, restart Silo from its service controls, then choose Recheck this step.',
    ],
  }
  return { capabilities: { setup_arrangements: true }, coreServices: [], coreCatalog: [], plan: { actions: [], services: [], checks: [] }, actionDelay: 200,
    run: { run_id: 'silo-protection-run', status: 'waiting_input', values: { 'silo::api_key': '[configured]', ...Object.fromEntries(consentKeys.map(key => [key, true])) }, services: [{ id: 'silo', service_key: 'silo', name: 'Silo Server', process_name: 'Silo Server', selected: true }], arrangement_schema: { fields }, actions: [action] },
    actionPreviews: { [protectionId]: protectionEvidence() },
    actionResults: { [protectionId]: {
      apply: { action: { execution: 'waiting_input', verification: 'not_checked', reason: 'The selected setting was saved. Restart separately when idle, then recheck.', evidence: protectionEvidence({ trash: false, autoscan: true, states: ['changed', 'not_requested'], restart: true }) }, run: { values: { 'silo::api_key': '[configured]' } } },
      recheck: { action: { execution: 'applied', verification: 'passed', reason: 'Native prerequisites were verified for the active runtime. Protection policy enablement is separate.', evidence: protectionEvidence({ trash: false, autoscan: false, states: ['unchanged', 'unchanged'], restart: false, verified: true }) } },
    } },
  }
}
