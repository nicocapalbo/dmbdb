<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import useService from '~/services/useService.js'
import { useCleanuparrNativeSignInPreferencesStore } from '~/stores/cleanuparrNativeSignInPreferences.js'
import { CLEANUPARR_NATIVE_SIGNIN_NOTICE_KIND as noticeKind, cleanuparrNativeSignInNoticeSubject } from '~/helper/cleanuparrNativeSignInPreferences.js'

const props = defineProps({ instanceName: { type: String, required: true }, noticeSubject: { type: String, default: '' }, capabilities: { type: Object, default: null } })
const { processService } = useService()
const preferences = useCleanuparrNativeSignInPreferencesStore()
const panel = ref(null)
const credentials = ref(null)
const loading = ref(false)
const error = ref('')
const choiceError = ref('')
const copied = ref(false)
const expanded = ref(false)
const manualOpen = ref(false)
const visitHidden = ref(false)
const visibilityChecked = ref(false)
let generation = 0, visibilityRead = 0
const subject = computed(() => cleanuparrNativeSignInNoticeSubject(props.noticeSubject))
const advertised = computed(() => props.capabilities?.cleanuparr_native_signin_preferences === true || preferences.mode === 'server')
const legacy = computed(() => !advertised.value && preferences.mode === 'unsupported')
const hidden = computed(() => Boolean(subject.value && preferences.ready && preferences.isHidden(noticeKind, subject.value)))
const cardVisible = computed(() => manualOpen.value || visibilityChecked.value && (legacy.value && !visitHidden.value || preferences.ready && Boolean(subject.value) && !hidden.value))
const visibilityError = computed(() => preferences.error || choiceError.value)
const canSave = computed(() => Boolean(subject.value) && preferences.mode !== 'unsupported' && !preferences.saving)
const choiceBinding = () => JSON.stringify([props.instanceName, subject.value, preferences.contextVersion])
function clear() { generation++; credentials.value = null; loading.value = false; error.value = ''; copied.value = false }
function resetPresentation() { clear(); choiceError.value = ''; manualOpen.value = false; expanded.value = false; visitHidden.value = false }
function disclosure(event) { expanded.value = event.target.open; if (!event.target.open) clear() }
async function refreshVisibility() {
  const request = ++visibilityRead, expected = choiceBinding()
  await preferences.ensureLoaded({ force: true })
  if (request === visibilityRead && expected === choiceBinding()) visibilityChecked.value = true
}
function invalidatePresentation() { visibilityRead++; visibilityChecked.value = false; resetPresentation() }
function open() {
  manualOpen.value = true; expanded.value = true
  void refreshVisibility()
  void nextTick(() => panel.value?.scrollIntoView({ block: 'nearest' }))
}
defineExpose({ open })
function visibility() { if (document.hidden) clear(); else void refreshVisibility() }
async function dismissCard() {
  clear(); choiceError.value = ''; expanded.value = false
  if (legacy.value) { visitHidden.value = true; manualOpen.value = false; return }
  if (!canSave.value) return
  const expected = choiceBinding()
  const saved = hidden.value || await preferences.change(noticeKind, subject.value, 'dismiss')
  if (expected !== choiceBinding()) return
  if (saved && hidden.value) manualOpen.value = false
  else if (!preferences.error) choiceError.value = 'Saving this card visibility could not be confirmed. Your previous saved choice has not changed.'
}
async function restoreCard() {
  clear(); choiceError.value = ''
  if (!canSave.value || !preferences.ready) return
  const expected = choiceBinding()
  const saved = await preferences.change(noticeKind, subject.value, 'restore')
  if (expected !== choiceBinding()) return
  if (saved && !hidden.value) { manualOpen.value = false; expanded.value = false }
  else if (!preferences.error) choiceError.value = 'Showing this card automatically could not be confirmed. Your previous saved choice has not changed.'
}
async function reveal() {
  if (loading.value || preferences.saving || !props.instanceName) return
  const requestGeneration = ++generation, instance = props.instanceName, context = preferences.contextVersion
  loading.value = true
  error.value = ''
  try {
    const value = await processService.getCleanuparrNativeCredentials(instance)
    if (requestGeneration !== generation || instance !== props.instanceName || context !== preferences.contextVersion) return
    if (value?.instance !== instance || typeof value.username !== 'string' || !value.username
      || typeof value.password !== 'string' || !value.password) throw new Error('Unavailable')
    credentials.value = { username: value.username, password: value.password }
  } catch {
    if (requestGeneration === generation) error.value = 'DUMB cannot reveal a saved bootstrap account for this instance. Use your current native sign-in; no account was reset.'
  } finally { if (requestGeneration === generation) loading.value = false }
}
async function copyPassword() {
  if (!credentials.value?.password) return
  try { await navigator.clipboard.writeText(credentials.value.password); copied.value = true }
  catch { error.value = 'Could not copy the password. You can select the revealed value manually.' }
}
const presentationContext = () => [props.instanceName, props.noticeSubject, preferences.contextVersion]
watch(presentationContext, invalidatePresentation, { flush: 'sync' })
// Hydrate after the controller has finished its synchronous context reset.
watch(presentationContext, () => { void refreshVisibility() })
watch(cardVisible, visible => { if (!visible) clear() }, { flush: 'sync' })
onMounted(() => { void refreshVisibility(); document.addEventListener('visibilitychange', visibility) })
onBeforeUnmount(() => { clear(); document.removeEventListener('visibilitychange', visibility) })
</script>

<template>
  <section v-if="cardVisible" class="mx-4 my-3 rounded border border-cyan-700/60 bg-slate-900 p-4" data-cleanuparr-credentials-card>
    <div class="flex items-start gap-3">
      <details ref="panel" :open="expanded" class="min-w-0 flex-1" data-cleanuparr-credentials @toggle="disclosure">
        <summary class="cursor-pointer font-semibold">Native Cleanuparr sign-in</summary>
        <div class="mt-3 space-y-3 text-sm">
          <p>These are the original bootstrap credentials DUMB created and saved. They do not update automatically: if you changed the native username or password, use your current native sign-in instead.</p>
          <p>Service tools → Native Cleanuparr sign-in always opens this helper without revealing credentials or changing your saved card visibility. Revealing or hiding never resets the native account.</p>
          <button v-if="!credentials" :disabled="loading || preferences.saving || !instanceName" class="rounded bg-cyan-800 px-3 py-2 disabled:opacity-50" @click="reveal">{{ loading ? 'Reading original account…' : 'Reveal native sign-in' }}</button>
          <p v-if="error" role="alert" class="text-amber-100">{{ error }}</p>
          <div v-if="credentials" class="space-y-2">
            <p>Original bootstrap username: <code>{{ credentials.username }}</code></p>
            <p>Original bootstrap password: <code class="break-all">{{ credentials.password }}</code></p>
            <div class="flex flex-wrap gap-2">
              <button class="rounded border border-slate-500 px-3 py-2" @click="copyPassword">Copy native password</button>
              <button class="rounded border border-slate-500 px-3 py-2" @click="clear">Hide native sign-in</button>
            </div>
            <p v-if="copied" role="status">Original password copied.</p>
          </div>
          <p class="text-xs text-slate-400">Closing this section, hiding the tab, leaving the service or hiding the card clears the revealed copy. No password is saved in browser preferences; the protected bootstrap record is not deleted.</p>
          <button v-if="hidden" :disabled="!canSave" class="rounded border border-slate-500 px-3 py-2 disabled:opacity-50" data-cleanuparr-signin-restore @click="restoreCard">Show card automatically</button>
        </div>
      </details>
      <button type="button" :disabled="preferences.saving || !legacy && !canSave" class="shrink-0 rounded border border-slate-500 px-3 py-2 text-sm disabled:opacity-50" data-cleanuparr-signin-hide @click="dismissCard">{{ legacy ? 'Hide for this visit' : preferences.saving ? 'Saving choice…' : 'Hide sign-in card' }}</button>
    </div>
    <p v-if="legacy" class="mt-3 text-xs text-slate-400">This backend cannot save card visibility. Hide for this visit lasts until reload; update DUMB to save the choice.</p>
    <p v-else-if="!subject" role="alert" class="mt-3 text-sm text-amber-100">This instance's saved-card identity is unavailable. Refresh the service before saving its visibility.</p>
    <p v-if="visibilityError" role="alert" class="mt-3 text-sm text-amber-100" data-cleanuparr-signin-preference-error>{{ visibilityError }} <button class="underline" :disabled="preferences.loading || preferences.saving" @click="refreshVisibility">Retry card visibility sync</button></p>
  </section>
  <p v-else-if="visibilityError" role="alert" class="mx-4 my-3 text-sm text-amber-100" data-cleanuparr-signin-preference-error>{{ visibilityError }} <button class="underline" :disabled="preferences.loading || preferences.saving" @click="refreshVisibility">Retry card visibility sync</button></p>
  <p v-else-if="advertised && preferences.ready && !subject" role="alert" class="mx-4 my-3 text-sm text-amber-100">This instance's saved-card identity is unavailable. Refresh the service before saving its visibility.</p>
  <p v-else-if="!visibilityChecked" role="status" class="mx-4 my-3 text-xs text-slate-400" data-cleanuparr-signin-preference-loading>Checking saved sign-in card visibility…</p>
</template>
