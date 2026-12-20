import { normalizeNoticePreferences } from './noticePreferences.js'

const allowedKinds = new Set(['cleanuparr_migration'])
export function normalizeCleanuparrMigrationPreferences(value) {
  const snapshot = normalizeNoticePreferences(value, { allowedKinds, maxRecords: 64 })
  if (snapshot.records.some(record => !/^[a-f0-9]{64}$/.test(record.subject))) throw new Error('Unsupported migration invitation preference identity.')
  return snapshot
}
