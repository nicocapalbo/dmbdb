<script setup>
import { ref, computed, nextTick, onMounted } from "vue";
import SelectComponent from "~/components/SelectComponent.vue";
import { useProcessesStore } from "~/stores/processes.js";
import { useLogsStore } from "~/stores/logs.js";
import { logsParser } from "~/helper/logsParser.js";
import { useWebSocket } from '~/composables/useWebSocket.js'
import { useUiStore } from '~/stores/ui.js'
import { formatTimestamp } from '~/helper/formatTimestamp.js'

const processesStore = useProcessesStore();
const projectName = computed(() => processesStore.projectName);
const rawLogs = ref([]);
const parsedLogs = ref([]);
const logContainer = ref(null);
const filterText = ref("");
const selectedLevelFilter = ref("");
const selectedProcessFilter = ref("");
const maxLength = ref(1000);
const isPaused = ref(false);
const logBus = useWebSocket();
const uiStore = useUiStore();
const buffer = [];
const flushThreshold = 100;
const flushInterval = 50;
let lastFlush = Date.now();
let logIdCounter = 0;
const items = [
  { value: '', label: 'All Logs' },
  { value: 'INFO', label: 'Info' },
  { value: 'DEBUG', label: 'Debug' },
  { value: 'ERROR', label: 'Error' },
  { value: 'WARNING', label: 'Warning' }
];

const services = computed(() => processesStore?.enabledProcesses || []);
const combinedServices = computed(() => {
  const combined = {};
  services.value.forEach(service => {
    const key = service.process_name.includes(projectName.value) ? projectName.value : service.process_name;
    if (!combined[key]) {
      combined[key] = { ...service, process_name: key };
    } else {
      combined[key].process_name = projectName.value;
    }
  });
  return Object.values(combined);
});
const getServices = computed(() => [
  { value: '', label: 'Services' },
  ...combinedServices.value.map(service => ({
    value: service.process_name,
    label: service.process_name
  }))
]);

const filteredLogs = computed(() => {
  const text = filterText.value.toLowerCase();
  const level = selectedLevelFilter.value.toLowerCase();
  const process = selectedProcessFilter.value.toLowerCase();

  return parsedLogs.value
    .filter(log => {
      const matchesLevel = !level || log.level.toLowerCase().includes(level);
      const matchesProcess = !process || log.process.toLowerCase().includes(process);
      const matchesText = !text || log.message.toLowerCase().includes(text);
      return matchesLevel && matchesProcess && matchesText;
    })
    .slice(-maxLength.value);
});

const scrollToBottom = () => {
  if (logContainer.value) {
    logContainer.value.scrollTop = logContainer.value.scrollHeight;
  }
};

const togglePause = () => {
  isPaused.value = !isPaused.value;
};

const formatLogTimestamp = (value) => formatTimestamp(value, uiStore.logTimestampFormat);

const downloadLogs = () => {
  const logs = filteredLogs.value.map(({ timestamp, level, process, message }) => {
    const date = formatLogTimestamp(timestamp);
    return `[${date}] [${level}] [${process}] ${message}`;
  });

  const blob = new Blob([logs.join("\n")], { type: "text/plain" });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${projectName.value}_logs.txt`;
  a.click();
  window.URL.revokeObjectURL(url);
};

const getLogLevelClass = (level) => {
  if (level.includes("ERROR")) return "log-level--error";
  if (level.includes("WARN")) return "log-level--warning";
  if (level.includes("INFO")) return "log-level--info";
  if (level.includes("DEBUG")) return "log-level--debug";
  return "log-level--other";
};

const subscribeToBus = () => {
  logBus.on((log) => {
    if (!isPaused.value) {
      buffer.push(log);
    }
  });
};
const flushLogs = () => {
  const now = Date.now();

  if (isPaused.value || buffer.length === 0) return;

  const shouldFlushBySize = buffer.length >= flushThreshold;
  const shouldFlushByTime = now - lastFlush >= flushInterval;

  if (shouldFlushBySize || shouldFlushByTime) {
    const copy = [...buffer];
    buffer.length = 0;

    rawLogs.value.push(...copy);

    const parsed = logsParser(copy).map((log) => ({
      id: logIdCounter++,
      ...log
    }));
    parsedLogs.value.push(...parsed);

    const excess = parsedLogs.value.length - maxLength.value;
    if (excess > 0) {
      rawLogs.value.splice(0, excess);
      parsedLogs.value.splice(0, excess);
    }

    lastFlush = now;
    nextTick(() => scrollToBottom());
  }
};

setInterval(flushLogs, 25);

onMounted(() => {
  uiStore.loadLogTimestampFormat()
  subscribeToBus();
});
</script>

<template>
  <main class="dumb-page rtl-page flex h-full min-h-dvh min-w-0 flex-col overflow-hidden px-3 py-4 sm:px-5 lg:px-7">
    <header class="dumb-page-head mb-3 items-center">
      <div class="dumb-page-head__copy">
        <div class="rtl-eyebrow"><span class="rtl-live-indicator" :class="{ 'rtl-live-indicator--paused': isPaused }"></span>{{ isPaused ? 'Stream paused' : 'Live event stream' }}</div>
        <h1 class="dumb-page-title">Realtime Logs</h1>
        <p class="dumb-page-description">Inspect service events as they arrive, with filters for level, process and message.</p>
      </div>
      <div class="dumb-page-actions">
        <button @click="togglePause" class="dumb-button" :class="{ 'dumb-button--primary': isPaused }" :aria-label="isPaused ? 'Resume logs' : 'Pause logs'">
          <span class="material-symbols-rounded !text-[18px]" aria-hidden="true">{{ isPaused ? "play_arrow" : "pause" }}</span>
          <span>{{ isPaused ? "Resume Logs" : "Pause Logs" }}</span>
        </button>
        <button @click="downloadLogs" class="dumb-button">
          <span class="material-symbols-rounded !text-[18px]" aria-hidden="true">download</span>
          <span>Download Logs</span>
        </button>
      </div>
    </header>

    <section class="dumb-panel rtl-toolbar mb-3 p-3 sm:p-4" aria-label="Log filters">
      <div class="rtl-filter-grid">
        <label class="rtl-filter rtl-filter--search">
          <span class="material-symbols-rounded" aria-hidden="true">search</span>
          <span class="sr-only">Filter log message</span>
          <Input v-model="filterText" :placeholder="'Filter by message...'" class="block" />
        </label>
        <label class="rtl-filter rtl-filter--limit">
          <span>Limit</span>
          <Input v-model="maxLength" min="1" :placeholder="'Max logs'" type="number" class="w-full" />
        </label>
        <label class="rtl-filter">
          <span>Level</span>
          <SelectComponent v-model="selectedLevelFilter" :items="items" />
        </label>
        <label class="rtl-filter">
          <span>Service</span>
          <SelectComponent v-model="selectedProcessFilter" :items="getServices" />
        </label>
      </div>
      <div class="rtl-filter-summary"><span class="rtl-live-indicator" :class="{ 'rtl-live-indicator--paused': isPaused }" aria-hidden="true"></span>{{ filteredLogs.length.toLocaleString() }} visible events <span aria-hidden="true">·</span> up to {{ maxLength.toLocaleString() }} retained</div>
    </section>

    <section class="dumb-panel rtl-log-panel relative min-h-0 grow overflow-auto" ref="logContainer" aria-label="Realtime service events">
      <table class="rtl-log-table w-full text-left text-sm">
        <thead class="sticky top-0 z-10 text-xs uppercase">
          <tr>
            <th scope="col" class="w-48 px-3 py-3">Timestamp</th>
            <th scope="col" class="w-24 px-3 py-3">Level</th>
            <th scope="col" class="w-40 px-3 py-3">Process</th>
            <th scope="col" class="px-3 py-3">Message</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="log in filteredLogs" :key="log.id" class="rtl-log-row whitespace-nowrap text-xs">
            <td class="rtl-log-time px-3 py-2">{{ formatLogTimestamp(log.timestamp) }}</td>
            <td class="px-3 py-2"><span class="rtl-level" :class="getLogLevelClass(log.level)">{{ log.level }}</span></td>
            <td class="rtl-log-process px-3 py-2">{{ log.process }}</td>
            <td class="rtl-log-message px-3 py-2">{{ log.message }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <button class="rtl-scroll-button fixed bottom-5 right-5 z-20" aria-label="Scroll to latest logs" @click="scrollToBottom">
      <span class="material-symbols-rounded !text-[26px]" aria-hidden="true">keyboard_arrow_down</span>
    </button>
  </main>
</template>

<style scoped>
.rtl-page { gap: .35rem; }
.rtl-eyebrow { display: flex; align-items: center; gap: .48rem; margin-bottom: .35rem; color: var(--app-text-faint); font-size: .68rem; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
.rtl-live-indicator { display: inline-block; width: .5rem; height: .5rem; flex: none; border-radius: 50%; background: var(--dashboard-ok, var(--app-success)); box-shadow: 0 0 0 .22rem color-mix(in srgb, var(--dashboard-ok, var(--app-success)) 14%, transparent), 0 0 12px color-mix(in srgb, var(--dashboard-ok, var(--app-success)) 55%, transparent); }
.rtl-live-indicator--paused { background: var(--dashboard-warm, var(--app-warning)); box-shadow: 0 0 0 .22rem color-mix(in srgb, var(--dashboard-warm, var(--app-warning)) 14%, transparent); }
.rtl-toolbar { flex: none; }
.rtl-filter-grid { display: grid; grid-template-columns: minmax(12rem, 1.5fr) minmax(6rem, .45fr) repeat(2, minmax(9rem, 1fr)); gap: .7rem; align-items: end; }
.rtl-filter { display: grid; min-width: 0; gap: .32rem; color: var(--app-text-muted); font-size: .7rem; font-weight: 650; }
.rtl-filter > :deep(input), .rtl-filter > :deep(select) { min-width: 0; width: 100%; }
.rtl-filter--search { position: relative; }
.rtl-filter--search > .material-symbols-rounded { position: absolute; z-index: 1; bottom: .55rem; left: .7rem; color: var(--app-text-faint); pointer-events: none; }
.rtl-filter--search :deep(input) { padding-left: 2.2rem; }
.rtl-filter-summary { display: flex; align-items: center; gap: .5rem; margin-top: .75rem; color: var(--app-text-faint); font-size: .72rem; }
.rtl-filter-summary .rtl-live-indicator { width: .38rem; height: .38rem; }
.rtl-log-panel { border-radius: .9rem; background: color-mix(in srgb, var(--app-panel-deep) 82%, var(--app-surface)); }
.rtl-log-table { border-collapse: separate; border-spacing: 0; }
.rtl-log-table thead { background: color-mix(in srgb, var(--app-surface) 94%, var(--dashboard-signal)); color: var(--app-text-faint); letter-spacing: .09em; }
.rtl-log-table th { border-bottom: 1px solid var(--app-border-soft); font-weight: 700; }
.rtl-log-row td { border-bottom: 1px solid color-mix(in srgb, var(--app-border-soft) 64%, transparent); }
.rtl-log-row:nth-child(even) { background: color-mix(in srgb, var(--app-surface) 55%, transparent); }
.rtl-log-row:hover { background: color-mix(in srgb, var(--dashboard-signal) 7%, var(--app-surface)); }
.rtl-log-time { color: var(--app-text-faint); font-variant-numeric: tabular-nums; }
.rtl-log-process { color: var(--app-text-muted); font-weight: 650; }
.rtl-log-message { max-width: 0; color: var(--app-text); white-space: normal; overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; line-height: 1.5; }
.rtl-level { display: inline-flex; min-width: 3.5rem; justify-content: center; border: 1px solid currentColor; border-radius: 999px; padding: .15rem .4rem; background: color-mix(in srgb, currentColor 9%, transparent); font-size: .64rem; font-weight: 750; letter-spacing: .02em; }
.log-level--error { color: var(--dashboard-danger, var(--app-danger)); }
.log-level--warning { color: var(--dashboard-warm, var(--app-warning)); }
.log-level--info { color: var(--dashboard-ok, var(--app-success)); }
.log-level--debug { color: var(--dashboard-signal, var(--app-accent)); }
.log-level--other { color: var(--app-text-faint); }
.rtl-scroll-button { display: grid; width: 2.65rem; height: 2.65rem; place-items: center; border: 1px solid color-mix(in srgb, var(--dashboard-signal) 50%, var(--app-border)); border-radius: 50%; background: var(--app-surface); color: var(--dashboard-signal); box-shadow: 0 6px 24px rgb(0 0 0 / 24%); }
.rtl-scroll-button:hover { background: color-mix(in srgb, var(--dashboard-signal) 14%, var(--app-surface)); }
@media (max-width: 58rem) { .rtl-filter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .rtl-filter--search { grid-column: 1 / -1; } }
@media (max-width: 40rem) { .rtl-filter-grid { grid-template-columns: minmax(0, 1fr); } .rtl-filter--search { grid-column: auto; } .rtl-page { padding-inline: .75rem; } .rtl-log-table th, .rtl-log-table td { padding-inline: .55rem; } .rtl-log-time { min-width: 8rem; } }
</style>
