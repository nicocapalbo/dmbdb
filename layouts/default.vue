<script setup>
import { ref, computed, nextTick, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useLocalStorage, useMediaQuery } from '@vueuse/core'
import { useMetricsStore } from "~/stores/metrics.js"

const mobile = useMediaQuery('(max-width: 767px)')
const processesStore = useProcessesStore()
const sideBar = ref(!mobile.value)
const sidebarToggle = ref(null)
const navigationContent = ref(null)
watch(mobile, small => { sideBar.value = !small })
const toggleSideBar = async (value) => {
  sideBar.value = value ?? !sideBar.value
  await nextTick()
  sidebarToggle.value?.focus({ preventScroll: true })
}
const sideBarToggleLabel = computed(() => (sideBar.value ? 'Hide sidebar' : 'Show sidebar'))

// get the current path
const route = useRoute()

// only show sidebar when *not* on the onboarding page
const showSidebar = computed(() => !route.path.startsWith('/onboarding'))
const drawerOpen = computed(() => showSidebar.value && mobile.value && sideBar.value)
watch(drawerOpen, open => {
  if (import.meta.client) document.body.style.overflow = open ? 'hidden' : ''
  if (open) nextTick(() => navigationContent.value?.querySelector('a, button, input')?.focus({ preventScroll: true }))
})
const onDrawerKeydown = event => {
  if (!drawerOpen.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    toggleSideBar(false)
    return
  }
  if (event.key === 'Tab') {
    const items = [...(navigationContent.value?.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])') || [])]
      .filter(item => item.offsetParent !== null)
    if (!items.length) return
    const first = items[0], last = items[items.length - 1]
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }
}

const metricsStore = useMetricsStore()
const minimalMode = useLocalStorage('dumb.minimalMode', false)
const alertsEnabled = useLocalStorage('metrics.alertsEnabled', true)
const cpuWarnThreshold = useLocalStorage('metrics.cpuWarnThreshold', 85)
const memWarnThreshold = useLocalStorage('metrics.memWarnThreshold', 85)
const diskWarnThreshold = useLocalStorage('metrics.diskWarnThreshold', 90)

const splitViewEnabled = useState('appSplitViewEnabled', () => false)
const splitPanePath = useState('appSplitPanePath', () => '/')
const splitPaneWidth = useState('appSplitPaneWidth', () => 40)
const splitContainer = ref(null)
const isSplitResizing = ref(false)
watch(minimalMode, enabled => {
  if (enabled) splitViewEnabled.value = false
})

const splitPaneSrc = computed(() => {
  const path = splitPanePath.value || '/'
  try {
    const url = new URL(path, 'http://local')
    url.searchParams.set('split', '1')
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return path.includes('?') ? `${path}&split=1` : `${path}?split=1`
  }
})

const globalAlerts = computed(() => {
  const snapshot = metricsStore.latestSnapshot
  if (!alertsEnabled.value) return []
  if (!snapshot?.system) return []
  const list = []
  if (snapshot.system.cpu_percent != null && snapshot.system.cpu_percent >= cpuWarnThreshold.value) {
    list.push(`CPU ${snapshot.system.cpu_percent.toFixed(1)}%`)
  }
  if (snapshot.system.mem?.percent != null && snapshot.system.mem.percent >= memWarnThreshold.value) {
    list.push(`Memory ${snapshot.system.mem.percent.toFixed(1)}%`)
  }
  const filesystems = snapshot.system.filesystems?.length
    ? snapshot.system.filesystems
    : [{ ...snapshot.system.disk, path: snapshot.system.disk?.path || '/' }]
  filesystems.forEach((filesystem) => {
    if (filesystem?.percent != null && filesystem.percent >= diskWarnThreshold.value) {
      list.push(`Disk ${filesystem.path || '/'} ${filesystem.percent.toFixed(1)}%`)
    }
  })
  return list
})

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

const updateSplitWidthFromEvent = (event) => {
  if (!splitContainer.value) return
  const rect = splitContainer.value.getBoundingClientRect()
  const clientX = event.clientX
  const rightWidthPx = clamp(rect.right - clientX, 280, rect.width * 0.7)
  const percent = (rightWidthPx / rect.width) * 100
  splitPaneWidth.value = clamp(percent, 25, 60)
}

const onSplitResizeKeydown = (event) => {
  if (!splitViewEnabled.value) return
  if (event.key === 'ArrowLeft') splitPaneWidth.value = clamp(splitPaneWidth.value + 2, 25, 60)
  else if (event.key === 'ArrowRight') splitPaneWidth.value = clamp(splitPaneWidth.value - 2, 25, 60)
  else if (event.key === 'Home') splitPaneWidth.value = 60
  else if (event.key === 'End') splitPaneWidth.value = 25
  else return
  event.preventDefault()
}

const onSplitResizeMove = (event) => {
  if (!isSplitResizing.value) return
  updateSplitWidthFromEvent(event)
}

const onSplitResizeEnd = () => {
  if (!isSplitResizing.value) return
  isSplitResizing.value = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  window.removeEventListener('pointermove', onSplitResizeMove)
  window.removeEventListener('pointerup', onSplitResizeEnd)
  window.removeEventListener('pointercancel', onSplitResizeEnd)
}

const startSplitResize = (event) => {
  if (!splitViewEnabled.value) return
  isSplitResizing.value = true
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  if (event?.currentTarget?.setPointerCapture) {
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  updateSplitWidthFromEvent(event)
  window.addEventListener('pointermove', onSplitResizeMove)
  window.addEventListener('pointerup', onSplitResizeEnd)
  window.addEventListener('pointercancel', onSplitResizeEnd)
}

onUnmounted(() => {
  onSplitResizeEnd()
  document.body.style.overflow = ''
})
</script>

<template>
  <div class="dumb-app-shell min-h-dvh relative antialiased" :data-minimal-mode="minimalMode ? 'true' : null">
    <div class="flex flex-col md:flex-row w-full min-h-dvh min-w-0">
      <div v-if="drawerOpen" aria-hidden="true" class="drawer-scrim" @click="toggleSideBar(false)" />
      <div v-if="showSidebar" class="navigation" :class="{ 'navigation--open': sideBar, 'navigation--drawer': drawerOpen, 'navigation--minimal': minimalMode }" @keydown="onDrawerKeydown">
        <button
          ref="sidebarToggle"
          type="button"
          class="navigation-toggle"
          :title="sideBarToggleLabel"
          :aria-label="sideBarToggleLabel"
          :aria-expanded="sideBar"
          @click="toggleSideBar()"
        >
          <span class="material-symbols-rounded !text-[22px]" aria-hidden="true">
            {{ sideBar ? 'menu_open' : 'menu' }}
          </span>
        </button>
        <NuxtLink v-if="mobile && !sideBar" to="/" class="mobile-brand">
          <img src="/images/dumb-logo.png" alt="" width="26" height="26" />
          {{ processesStore.projectName }}
        </NuxtLink>
        <div v-if="sideBar" ref="navigationContent" class="navigation-content" :role="drawerOpen ? 'dialog' : undefined" :aria-modal="drawerOpen ? 'true' : undefined" :aria-label="drawerOpen ? 'Navigation menu' : undefined">
          <SideBar @toggleSideBar="toggleSideBar" />
        </div>
      </div>

      <!-- Main Content -->
      <div class="flex-1 min-h-0 flex flex-col min-w-0" :inert="drawerOpen">
        <div v-if="globalAlerts.length" class="px-4 md:px-8 pt-2">
          <div class="dumb-alert dumb-alert--warning system-alert-band px-3 py-2 text-xs" role="status">
            <span class="material-symbols-rounded" aria-hidden="true">warning</span>
            <span class="font-semibold">System alerts:</span>
            <span class="ml-2">{{ globalAlerts.join(' · ') }}</span>
          </div>
        </div>
        <div class="flex-1 min-h-0 flex min-w-0" ref="splitContainer">
          <div class="flex-1 min-w-0">
            <slot />
          </div>
          <div
            v-if="splitViewEnabled"
            class="split-resize-handle"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize split view"
            aria-controls="split-view-pane"
            :aria-valuenow="100 - splitPaneWidth"
            aria-valuemin="40"
            aria-valuemax="75"
            tabindex="0"
            style="touch-action: none;"
            @pointerdown.prevent="startSplitResize"
            @keydown="onSplitResizeKeydown"
          />
          <div
            v-if="splitViewEnabled"
            id="split-view-pane"
            class="split-view-pane flex flex-col overflow-hidden"
            :style="{ width: `${splitPaneWidth}%` }"
          >
            <div class="split-view-toolbar px-4 py-2 text-xs flex items-center justify-between gap-3">
              <span>Split View</span>
              <button
                class="dumb-button !min-h-8 !py-1.5 !px-2 !gap-1"
                @click="splitViewEnabled = false"
              >
                <span class="material-symbols-rounded !text-[18px]">close</span>
                <span>Exit Split</span>
              </button>
            </div>
            <iframe
              v-if="splitPaneSrc"
              :src="splitPaneSrc"
              title="DUMB split view content"
              class="w-full h-full border-0 bg-[var(--app-bg)]"
              referrerpolicy="same-origin"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.navigation {
  flex: none;
  position: relative;
  width: 3.25rem;
  background: var(--app-bg-soft);
  border-right: 1px solid var(--app-border-soft);
}
.drawer-scrim { position: fixed; inset: 0; z-index: 29; background: rgb(2 8 23 / 68%); backdrop-filter: blur(2px); }
.navigation-content { height: 100%; }
@media (min-width: 768px) {
  .navigation { position: sticky; top: 0; height: 100dvh; align-self: flex-start; }
}
.navigation--drawer .navigation-content { overflow-y: auto; overscroll-behavior: contain; }
.navigation--open {
  width: min(16rem, 90vw);
  border: none;
}
.navigation--minimal.navigation--open:not(.navigation--drawer) { width: min(12.5rem, 38vw); }
.navigation--drawer { position: fixed; inset: 0 auto 0 0; z-index: 30; height: 100dvh; box-shadow: 20px 0 60px rgb(0 0 0 / 30%); }
.navigation-toggle {
  position: absolute;
  top: 1.25rem;
  right: .75rem;
  width: 2.5rem;
  height: 2.5rem;
  z-index: 20;
  border-radius: .65rem;
  color: var(--app-text-muted);
}
.navigation:not(.navigation--open) .navigation-toggle { right: .35rem; }
.navigation-toggle:hover { background: var(--app-surface-muted); color: var(--app-text); }
.navigation-toggle:focus-visible { outline: 2px solid var(--dashboard-signal); }
.split-resize-handle { position: relative; z-index: 10; width: .75rem; flex: none; cursor: col-resize; background: color-mix(in srgb, var(--dashboard-signal) 7%, var(--app-bg-soft)); transition: background-color 140ms ease; }
.split-resize-handle::after { position: absolute; inset: 0 auto 0 50%; width: 2px; background: var(--app-border-soft); content: ''; transform: translateX(-50%); }
.split-resize-handle:hover, .split-resize-handle:focus-visible { background: color-mix(in srgb, var(--dashboard-signal) 16%, var(--app-bg-soft)); outline: none; }
.split-resize-handle:focus-visible::after { width: 3px; background: var(--dashboard-signal); box-shadow: 0 0 12px color-mix(in srgb, var(--dashboard-signal) 60%, transparent); }
.split-view-pane { border-left: 1px solid var(--app-border-soft); background: var(--app-bg); }
.split-view-toolbar { border-bottom: 1px solid var(--app-border-soft); background: var(--app-surface); color: var(--app-text-muted); }
.mobile-brand {
  display: flex;
  align-items: center;
  gap: .55rem;
  width: fit-content;
  height: 100%;
  margin-left: 4rem;
  font-weight: 700;
}
.mobile-brand:focus-visible { outline: 2px solid var(--dashboard-signal); }
.mobile-brand img { border-radius: 50%; }
@media (max-width: 767px) {
  .navigation { position: absolute; inset: 0 auto 0 0; z-index: 40; }
  .navigation:not(.navigation--open) {
    position: relative;
    width: 100%;
    height: 3.25rem;
    border: 0;
    border-bottom: 1px solid var(--app-border-soft);
    z-index: auto;
  }
  .navigation:not(.navigation--open) .navigation-toggle { top: .35rem; left: .65rem; }
}
@media (prefers-reduced-motion: reduce) { .split-resize-handle { transition: none; } }
</style>
