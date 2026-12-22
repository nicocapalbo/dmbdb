<script setup>
import { computed } from 'vue'
import { MEDIA_PROTECTION_OVERRIDES, summarizeMediaProtection } from '~/helper/mediaProtection.js'

const props = defineProps({
  preflight: { type: Object, required: true },
  actionLabel: { type: String, default: 'continue' },
})
const emit = defineEmits(['choose', 'cancel'])
const summary = computed(() => summarizeMediaProtection(props.preflight))
const servers = computed(() => props.preflight?.media_servers || [])
</script>

<template>
  <div class="media-protection-overlay fixed inset-0 z-[70] flex items-center justify-center p-3" @click.self="emit('cancel')">
    <div class="media-protection-dialog dumb-panel w-full max-w-2xl overflow-hidden">
      <div class="media-protection-heading px-5 py-4">
        <h2 class="text-lg font-semibold">Media library protection</h2>
        <p class="mt-1 text-sm">
          This operation affects storage used by {{ summary.serverCount }} protected media server<span v-if="summary.serverCount !== 1">s</span>.
        </p>
      </div>

      <div class="media-protection-content max-h-[55vh] space-y-3 overflow-y-auto px-5 py-4">
        <div
          v-for="entry in servers"
          :key="entry.process_name"
          class="media-protection-server dumb-panel--quiet rounded-xl border p-3"
        >
          <div class="flex items-center justify-between gap-3">
            <span class="font-medium">{{ entry.process_name }}</span>
            <span class="dumb-badge protection-state" :class="{
              'protection-state--busy': entry.activity?.state === 'busy',
              'protection-state--unknown': entry.activity?.state === 'unknown',
              'protection-state--idle': ['idle', 'stopped'].includes(entry.activity?.state),
            }">{{ entry.activity?.state || 'unknown' }}</span>
          </div>
          <p v-if="entry.activity?.active_sessions" class="media-protection-muted mt-1 text-xs">
            {{ entry.activity.active_sessions }} active stream<span v-if="entry.activity.active_sessions !== 1">s</span>
          </p>
          <p v-if="entry.activity?.reason" class="media-protection-muted mt-1 text-xs">{{ entry.activity.reason }}</p>
        </div>

        <div v-if="summary.blocked" class="dumb-alert dumb-alert--warning rounded-xl p-3 text-xs">
          Safe automation is deferred because activity is busy or could not be verified. No stream will be interrupted unless you explicitly choose <strong>Stop now</strong>.
        </div>
      </div>

      <div class="media-protection-actions flex flex-col-reverse gap-2 px-5 py-4 sm:flex-row sm:flex-wrap sm:justify-end">
        <button class="dumb-button" @click="emit('cancel')">
          {{ summary.blocked ? 'Defer operation' : 'Cancel' }}
        </button>
        <button
          class="dumb-button protection-button--keep"
          title="Pause library scanning, leave the media server running, and continue the storage operation. Existing playback may still fail if it needs uncached data."
          @click="emit('choose', MEDIA_PROTECTION_OVERRIDES.KEEP_RUNNING)"
        >
          Keep server running
        </button>
        <button
          class="dumb-button dumb-button--danger protection-button--stop"
          title="Stop the downstream media server immediately. This will interrupt active streams."
          @click="emit('choose', MEDIA_PROTECTION_OVERRIDES.STOP_NOW)"
        >
          Stop now &amp; {{ actionLabel }}
        </button>
        <button
          v-if="!summary.blocked"
          class="dumb-button dumb-button--primary protection-button--safe"
          title="Pause scanning, stop the idle media server, perform the operation, then restore it after storage is healthy."
          @click="emit('choose', MEDIA_PROTECTION_OVERRIDES.SAFE)"
        >
          Protect &amp; {{ actionLabel }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.media-protection-overlay { background: color-mix(in srgb, var(--app-panel-deep) 82%, transparent); backdrop-filter: blur(7px); }
.media-protection-dialog { max-height: min(90dvh, 52rem); border-color: color-mix(in srgb, var(--app-warning) 42%, var(--app-border-soft)); border-radius: 1.15rem; background: var(--app-surface); color: var(--app-text); box-shadow: 0 28px 80px rgb(0 0 0 / 38%), inset 0 1px color-mix(in srgb, var(--app-text) 5%, transparent); }
.media-protection-muted { color: var(--app-text-muted); }
.media-protection-content { scrollbar-color: var(--app-border) transparent; }
.media-protection-server { min-width: 0; border-color: var(--app-border-soft); background: var(--app-bg-soft); color: var(--app-text); }
.protection-state--busy { border-color: color-mix(in srgb, var(--app-danger) 42%, var(--app-border)); background: color-mix(in srgb, var(--app-danger) 9%, var(--app-surface)); color: var(--app-danger); }
.protection-state--unknown { border-color: color-mix(in srgb, var(--app-warning) 42%, var(--app-border)); background: color-mix(in srgb, var(--app-warning) 9%, var(--app-surface)); color: var(--app-warning); }
.protection-state--idle { border-color: color-mix(in srgb, var(--app-success) 42%, var(--app-border)); background: color-mix(in srgb, var(--app-success) 9%, var(--app-surface)); color: var(--app-success); }
.media-protection-actions { border-top: 1px solid var(--app-border-soft); background: color-mix(in srgb, var(--app-bg) 35%, var(--app-surface)); }
.protection-button--keep { border-color: color-mix(in srgb, var(--app-accent) 48%, var(--app-border)); color: var(--app-accent); }
.protection-button--keep:hover:not(:disabled) { background: color-mix(in srgb, var(--app-accent) 10%, var(--app-bg-soft)); }
.protection-button--safe { border-color: color-mix(in srgb, var(--app-success) 50%, var(--app-border)); background: var(--app-success); color: #fff; }
.protection-button--safe:hover:not(:disabled) { background: var(--app-success-hover, var(--app-success)); color: #fff; }
.protection-button--stop { border-color: color-mix(in srgb, var(--app-danger) 55%, var(--app-border)); }
.dumb-button:focus-visible { outline: 2px solid color-mix(in srgb, var(--app-accent) 65%, transparent); outline-offset: 2px; }
@media (max-width: 40rem) { .media-protection-actions { padding: .85rem; } .media-protection-actions .dumb-button { width: 100%; } }
</style>
