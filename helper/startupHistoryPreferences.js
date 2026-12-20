import { normalizeNoticePreferences } from './noticePreferences.js'
const allowedKinds = new Set(['startup_history'])
export const normalizeStartupHistoryPreferences = value => {
  const snapshot = normalizeNoticePreferences(value, { allowedKinds, maxRecords: 1 })
  if (snapshot.records.some(record => !/^[a-f0-9]{64}$/.test(record.subject) || record.snoozed_until !== 0)) throw new Error('Unsupported startup history preference record.')
  return snapshot
}
