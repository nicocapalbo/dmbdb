export const SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY = 'dumb.setup.checklist.visibility.v1'

const runId = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(value) ? value : null
export const setupChecklistRunId = run => runId(run?.run_id)

export const normalizeSetupChecklistVisibility = value => value && typeof value === 'object' && !Array.isArray(value) && value.schema_version === 1
  && value?.user_applied === true && value?.hidden === true && runId(value?.runId)
  ? { schema_version: 1, user_applied: true, runId: value.runId, hidden: true } : null

export const setupChecklistDismissed = (preference, run) => Boolean(runId(run?.run_id)
  && normalizeSetupChecklistVisibility(preference)?.runId === run.run_id)

export function readSetupChecklistVisibility(storage) {
  try {
    if (!storage) return { available: false, preference: null }
    const raw = storage.getItem(SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY)
    try { return { available: true, preference: normalizeSetupChecklistVisibility(JSON.parse(raw || 'null')) } }
    catch { return { available: true, preference: null } }
  } catch { return { available: false, preference: null } }
}

export function saveSetupChecklistDismissal(storage, run) {
  const id = runId(run?.run_id)
  if (!id || !storage) return null
  const preference = { schema_version: 1, user_applied: true, runId: id, hidden: true }
  try {
    storage.setItem(SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY, JSON.stringify(preference))
    const saved = readSetupChecklistVisibility(storage)
    return saved.available && saved.preference?.runId === id ? saved.preference : null
  } catch { return null }
}

export function restoreSetupChecklistVisibility(storage, expectedRunId) {
  const id = runId(expectedRunId)
  if (!id || !storage) return false
  try {
    const current = readSetupChecklistVisibility(storage)
    if (!current.available || current.preference?.runId !== id) return false
    storage.removeItem(SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY)
    const saved = readSetupChecklistVisibility(storage)
    return saved.available && saved.preference === null
  } catch { return false }
}
