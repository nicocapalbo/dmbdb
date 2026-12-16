<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import useService from '~/services/useService.js'

const props = defineProps({ instanceName: { type: String, required: true } })
const { processService } = useService()
const panel = ref(null)
const credentials = ref(null)
const loading = ref(false)
const error = ref('')
const copied = ref(false)
let generation = 0
function clear() { generation++; credentials.value = null; loading.value = false; error.value = ''; copied.value = false }
function disclosure(event) { if (!event.target.open) clear() }
function open() {
  if (!panel.value) return
  panel.value.open = true
  void nextTick(() => panel.value?.scrollIntoView({ block: 'nearest' }))
}
defineExpose({ open })
function visibility() { if (document.hidden) clear() }
async function reveal() {
  if (loading.value || !props.instanceName) return
  const requestGeneration = ++generation
  loading.value = true
  error.value = ''
  try {
    const value = await processService.getCleanuparrNativeCredentials(props.instanceName)
    if (requestGeneration !== generation) return
    if (value?.instance !== props.instanceName || typeof value.username !== 'string' || !value.username
      || typeof value.password !== 'string' || !value.password) throw new Error('Unavailable')
    credentials.value = { username: value.username, password: value.password }
  } catch {
    if (requestGeneration === generation) error.value = 'DUMB cannot reveal a saved bootstrap account for this instance. Use its existing native sign-in; no account was reset.'
  } finally { if (requestGeneration === generation) loading.value = false }
}
async function copyPassword() {
  if (!credentials.value?.password) return
  try { await navigator.clipboard.writeText(credentials.value.password); copied.value = true }
  catch { error.value = 'Could not copy the password. You can select the revealed value manually.' }
}
watch(() => props.instanceName, clear)
onMounted(() => document.addEventListener('visibilitychange', visibility))
onBeforeUnmount(() => { clear(); document.removeEventListener('visibilitychange', visibility) })
</script>

<template>
  <details ref="panel" class="mx-4 my-3 rounded border border-cyan-700/60 bg-slate-900 p-4" data-cleanuparr-credentials @toggle="disclosure">
    <summary class="cursor-pointer font-semibold">Native Cleanuparr sign-in</summary>
    <div class="mt-3 space-y-3 text-sm">
      <p>Cleanuparr uses its own account. Reveal the account DUMB created and saved for this instance, then sign in in Embedded UI. Existing native accounts are never reset by this action.</p>
      <p>This is not a one-time notice. Return here anytime through Service tools → Native Cleanuparr sign-in, then reveal the saved account again.</p>
      <button v-if="!credentials" :disabled="loading || !instanceName" class="rounded bg-cyan-800 px-3 py-2 disabled:opacity-50" @click="reveal">{{ loading ? 'Reading native account…' : 'Reveal native sign-in' }}</button>
      <p v-if="error" role="alert" class="text-amber-100">{{ error }}</p>
      <div v-if="credentials" class="space-y-2">
        <p>Username: <code>{{ credentials.username }}</code></p>
        <p>Password: <code class="break-all">{{ credentials.password }}</code></p>
        <div class="flex flex-wrap gap-2">
          <button class="rounded border border-slate-500 px-3 py-2" @click="copyPassword">Copy native password</button>
          <button class="rounded border border-slate-500 px-3 py-2" @click="clear">Hide native sign-in</button>
        </div>
        <p v-if="copied" role="status">Native password copied.</p>
      </div>
      <p class="text-xs text-slate-400">Closing this section, hiding this tab or leaving the service clears only the revealed copy from this panel. Hiding does not delete DUMB's saved account. No password is saved in browser preferences.</p>
    </div>
  </details>
</template>
