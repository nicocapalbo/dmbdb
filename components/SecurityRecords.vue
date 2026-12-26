<script setup>
import { evidence, formatTime, processLineage, readable, sections } from '~/helper/securityMonitoring.js'

defineProps({ rows: { type: Array, required: true }, section: String, busy: Boolean, processes: Array })
const emit = defineEmits(['related', 'action'])
</script>

<template>
  <div v-if="rows.length" class="records">
    <details v-for="row in rows" :key="row.id ?? row.key">
      <summary>
        <span class="sec-badge" :data-tone="row.severity">{{ readable(row.severity || 'info') }}</span>
        <span class="subject">
          <strong>{{ row.service || 'Installation' }}</strong>
          <small>{{ sections[row.section || section] }}<template v-if="row.pid"> · PID {{ row.pid }}</template></small>
        </span>
        <span>{{ row.summary }}<small v-if="row.rule">{{ readable(row.rule) }}</small></span>
        <span class="status">
          {{ readable(row.status || row.result || row.ownership || row.direction || '') }}
          <small v-if="row.last_seen">{{ formatTime(row.last_seen) }}</small>
        </span>
        <span class="material-symbols-rounded" aria-hidden="true">expand_more</span>
      </summary>
      <div class="details">
        <p v-if="row.remediation"><strong>Recommendation:</strong> {{ row.remediation }}</p>
        <div v-if="section === 'processes' && !row.section && processes" class="sec-flow">
          <strong>Observed ancestry</strong>
          <span v-for="(process, index) in processLineage(row, processes)" :key="process.key">
            {{ index ? '→' : '' }} {{ process.executable }} (PID {{ process.pid }})
          </span>
        </div>
        <dl class="sec-grid">
          <div v-for="[key, value] in evidence(row)" :key="key">
            <dt>{{ key }}</dt><dd>{{ value }}</dd>
          </div>
        </dl>
        <div class="sec-flow">
          <button type="button" @click="emit('related', row)">Related activity</button>
          <template v-if="(row.section || section) === 'findings' && row.id">
            <button v-if="row.status === 'open'" type="button" :disabled="busy" @click="emit('action', 'acknowledge', row)">Acknowledge</button>
            <button v-if="row.status !== 'resolved'" type="button" :disabled="busy" @click="emit('action', 'resolve', row)">Resolve</button>
            <button v-if="row.status !== 'open'" type="button" :disabled="busy" @click="emit('action', 'reopen', row)">Reopen</button>
            <button v-if="row.rule" type="button" :disabled="busy" @click="emit('action', 'suppress', row)">Add exception</button>
          </template>
          <button v-if="row.section === 'exceptions' && row.id" type="button" :disabled="busy" @click="emit('action', 'remove_exception', row)">Remove exception</button>
        </div>
      </div>
    </details>
  </div>
  <p v-else class="empty">No matching observations. Check collection coverage and the selected filters.</p>
</template>

<style scoped>
.records { border-top: 1px solid var(--app-border-soft); margin-top: 1rem; }
details { border-bottom: 1px solid var(--app-border-soft); }
summary {
  display: grid;
  grid-template-columns: 5.5rem minmax(6rem, 1fr) minmax(12rem, 3fr) minmax(6rem, 1fr) 1.5rem;
  gap: .75rem; align-items: center; padding: .9rem .3rem; cursor: pointer;
}
summary::-webkit-details-marker { display: none; }
summary:hover, details[open] { background: var(--app-bg-soft); }
summary small { display: block; margin-top: .25rem; color: var(--app-text-muted); }
details[open] .material-symbols-rounded { transform: rotate(180deg); }
.details { padding: .25rem 1rem 1rem; }
.empty { padding: 1.5rem 0; }
@container security (max-width: 720px) {
  summary { grid-template-columns: auto 1fr auto; gap: .5rem; }
  summary > :nth-child(3), .status { grid-column: 1 / -1; }
  summary > :last-child { grid-area: 1 / 3; }
  .status small { display: inline; margin-left: .5rem; }
}
</style>
