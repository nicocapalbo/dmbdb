import { normalizeNoticePreferences } from './noticePreferences.js'

export const CLEANUPARR_NATIVE_SIGNIN_NOTICE_KIND = 'cleanuparr_native_signin'
const allowedKinds = new Set([CLEANUPARR_NATIVE_SIGNIN_NOTICE_KIND])

// The backend issues this opaque identity for the exact instance. Never derive
// one from display names, account names, or native credentials in the browser.
export const cleanuparrNativeSignInNoticeSubject = value => (
  typeof value === 'string' && value.length === 64 && /^[a-f0-9]{64}$/.test(value) ? value : ''
)

export function normalizeCleanuparrNativeSignInPreferences(value) {
  const snapshot = normalizeNoticePreferences(value, { allowedKinds, maxRecords: 64 })
  if (snapshot.records.some(record => !cleanuparrNativeSignInNoticeSubject(record.subject)
    || record.snoozed_until !== 0)) throw new Error('Unsupported native sign-in card preference record.')
  return snapshot
}
