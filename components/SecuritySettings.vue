<script setup>
import { computed, ref, watch } from 'vue'
import { formatTime, readable } from '~/helper/securityMonitoring.js'

const props = defineProps({ overview: { type: Object, required: true }, busy: Boolean })
const emit = defineEmits(['save', 'action'])
const profiles = {
  disabled: 'Stop additional monitoring. Existing history remains subject to expiry.',
  minimal: 'Periodic checks and audit events. Network inspection on demand, without connection history.',
  standard: 'Sample processes and connections, check critical files and learn patterns.',
  enhanced: 'More frequent checks, expanded integrity targets and open files. Higher resource use.',
  custom: 'Choose collectors, retention, sensitivity and delivery independently.',
}
const collectors = [
  ['processes_sec', 'Processes', 2], ['network_sec', 'Network', 2],
  ['accounts_sec', 'Accounts and groups', 60], ['posture_sec', 'Security posture', 60],
  ['integrity_sec', 'File integrity', 300], ['files_sec', 'Open files', 15],
]
const limits = [
  ['history_days', 'Activity history (days)', 0, 365], ['audit_days', 'Audit history (days)', 1, 365],
  ['findings_days', 'Findings (days)', 1, 365], ['max_mb', 'Total storage (MB)', 10, 1024],
  ['cooldown_min', 'Notification cooldown (minutes)', 1, 1440],
]
const saved = computed(() => props.overview.settings)
const draft = ref({})
const guestAvailable = computed(() => props.overview.lxc_guest_available === true)
const guestUnavailable = computed(() => !guestAvailable.value && draft.value.lxc_guest === true)
const showGuestScope = computed(() => guestAvailable.value || saved.value.lxc_guest === true || guestUnavailable.value)
const initial = ref('')
const revision = ref('')
const changed = computed(() => JSON.stringify(draft.value) !== initial.value)
const conflict = computed(() => props.overview.revision !== revision.value || JSON.stringify(saved.value) !== initial.value)
function revert() {
  draft.value = { ...saved.value }
  initial.value = JSON.stringify(saved.value)
  revision.value = props.overview.revision
}
watch(saved, () => {
  if (!initial.value || !changed.value) revert()
}, { immediate: true })

function choose(key) {
  const preset = props.overview.presets[key]
  const next = { ...(preset || draft.value), profile: key }
  // Scope is an independent consent, never inherited from preset defaults.
  if (showGuestScope.value) next.lxc_guest = key !== 'disabled' && draft.value.lxc_guest === true
  draft.value = next
}
const missingProcessScope = computed(() => draft.value.sensors && !draft.value.processes_sec)
const invalidInterval = computed(() => collectors.find(([key, , min]) => draft.value[key] !== 0 && draft.value[key] < min))
function save() {
  if (props.busy || conflict.value || !changed.value || guestUnavailable.value) return
  const { profile } = draft.value
  const payload = profile === 'custom' ? { ...draft.value } : { profile }
  // Earlier Security v1 controllers reject unknown policy keys.
  if (typeof props.overview.lxc_guest_available === 'boolean') {
    payload.lxc_guest = profile !== 'disabled' && draft.value.lxc_guest === true
  } else {
    delete payload.lxc_guest
  }
  emit('save', payload, revision.value)
}
defineExpose({ revert })
</script>

<template>
  <form class="sec-panel" @submit.prevent="save">
    <h2>Monitoring profile</h2>
    <p>Monitoring runs locally, even with the dashboard closed. DUMB observes and notifies; it does not block traffic or stop services.</p>
    <div class="sec-flow profiles">
      <button v-for="(description, key) in profiles" :key="key" type="button"
        :aria-pressed="draft.profile === key" :disabled="busy" @click="choose(key)">
        {{ readable(key) }}
      </button>
    </div>
    <p>{{ profiles[draft.profile] }}</p>
    <template v-if="draft.profile !== 'disabled'">
      <div v-if="showGuestScope">
        <h3>Monitoring scope</h3>
        <label class="check">
          <input type="checkbox" v-model="draft.lxc_guest" aria-describedby="lxc-scope"
            :disabled="busy || (!guestAvailable && !draft.lxc_guest)" />
          Include this dedicated LXC
        </label>
        <p id="lxc-scope">Enable only for a guest dedicated to DUMB. Active collectors can inspect all guest processes, their network sockets and Linux accounts, including unrelated services. This does not monitor the Proxmox host.</p>
        <p v-if="guestUnavailable" role="alert">Guest-wide monitoring is unavailable. DUMB has fallen back to installation-only monitoring. Clear this option before saving changes.</p>
        <p>With this off, native monitoring covers only the DUMB controller and its descendants. Existing records remain subject to retention.</p>
      </div>
      <h3>Collection intervals</h3>
      <p>Seconds between scans. Set an interval to 0 to turn off that collector. Editing a value selects Custom.</p>
      <p v-if="draft.profile === 'minimal'">Minimal checks listeners with processes and shows connections on demand. Switching to Custom with Network set to 0 also stops scheduled listener checks.</p>
      <p v-else-if="!draft.network_sec">All scheduled listener and connection checks are off. Set Network to at least 2 seconds to monitor both.</p>
      <p v-else>Network controls both listener and connection checks.</p>
      <fieldset :disabled="busy" @input="draft.profile = 'custom'" @change="draft.profile = 'custom'">
        <div class="sec-grid">
          <label v-for="[key, label, min] in collectors" :key="key">{{ label }} (0 or ≥ {{ min }} s)
            <input type="number" min="0" max="604800" required v-model.number="draft[key]" />
          </label>
          <label>Integrity scan window
            <select v-model.number="draft.integrity_hour">
              <option :value="-1">Any hour</option>
              <option v-for="h in 24" :value="h - 1" :key="h">{{ String(h - 1).padStart(2, '0') }}:00 UTC</option>
            </select>
          </label>
        </div>
        <p v-if="invalidInterval" role="alert">{{ invalidInterval[1] }}: choose 0 or at least {{ invalidInterval[2] }} seconds.</p>
        <div class="sec-flow">
          <label class="check"><input type="checkbox" v-model="draft.expanded" /> Expanded integrity targets</label>
          <label class="check"><input type="checkbox" v-model="draft.audit" /> Administrative audit</label>
          <label class="check"><input type="checkbox" v-model="draft.baseline" /> Learn local patterns</label>
        </div>
        <h3>Retention and notifications</h3>
        <p>Storage limits can shorten retention. A shorter policy may expire existing records.</p>
        <p>Notification delivery also requires an enabled destination without a service filter. Critical findings route as Critical; other eligible findings route as Warning.</p>
        <div class="sec-grid">
          <label v-for="[key, label, min, max] in limits" :key="key">{{ label }}
            <input type="number" :min="min" :max="max" required v-model.number="draft[key]" />
          </label>
          <label>Detection sensitivity
            <select v-model="draft.sensitivity">
              <option value="balanced">Balanced</option><option value="strict">Strict</option><option value="high_only">High only</option>
            </select>
          </label>
          <label>Minimum notification severity
            <select v-model="draft.notify">
              <option value="off">Off</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option>
            </select>
          </label>
        </div>
        <h3>External sensors</h3>
        <p>Optional authenticated push only. Configure the token on the server, not in this dashboard.</p>
        <p>Token: {{ overview.sensor_configured ? 'Configured' : 'Not configured' }} · Installation ID: {{ overview.installation_id || 'Unavailable' }}</p>
        <label class="check"><input type="checkbox" v-model="draft.sensors" /> Accept external sensor events</label>
        <p v-if="missingProcessScope" role="alert">External sensors require process attribution. Set Processes to at least 2 seconds before saving.</p>
      </fieldset>
    </template>
    <p v-if="conflict" role="alert">Monitoring settings changed elsewhere. Reload before editing again.</p>
    <div class="sec-flow">
      <button type="submit" class="sec-primary" :disabled="busy || !changed || conflict || guestUnavailable || missingProcessScope || (draft.profile !== 'disabled' && !!invalidInterval)">Save settings</button>
      <button type="button" :disabled="busy || !(changed || conflict)" @click="revert">{{ conflict ? 'Reload settings' : 'Discard changes' }}</button>
      <span v-if="changed">Unsaved changes</span>
    </div>
  </form>
  <section class="sec-panel">
    <h2>Collector health</h2>
    <dl class="sec-grid">
      <div v-for="(value, key) in overview.health" :key="key">
        <dt>{{ readable(key) }}</dt>
        <dd>{{ ['last_scan', 'sensor_last_seen'].includes(key) ? formatTime(value) : value ?? 'Unavailable' }}</dd>
      </div>
    </dl>
    <h3>Local history</h3>
    <p v-if="!overview.installation_id">No monitoring history has been initialized.</p>
    <p>Observed patterns: {{ overview.baseline?.count ?? 'Unavailable' }} · Learning since {{ formatTime(overview.baseline?.since) }}. Observed behavior is not automatically trusted.</p>
    <div class="sec-flow">
      <button type="button" :disabled="busy || saved.profile === 'disabled'" @click="emit('action', 'reset_baseline')">Reset baseline</button>
      <button type="button" class="sec-danger" :disabled="busy || !overview.installation_id" @click="emit('action', 'purge')">Purge history</button>
    </div>
  </section>
</template>

<style scoped>
.profiles { margin-bottom: .65rem; }
.check { display: inline-flex; align-items: center; gap: .6rem; }
.check input { accent-color: var(--app-accent); width: 1rem; height: 1rem; }
fieldset { min-width: 0; border: none; padding: 0; }
</style>
