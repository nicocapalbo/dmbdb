<script setup>
import { ref, computed, nextTick, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useLocalStorage, useMediaQuery } from '@vueuse/core'
import { useMetricsStore } from "~/stores/metrics.js"

const mobile = useMediaQuery('(max-width: 767px)')
const processesStore = useProcessesStore()
const sideBar = ref(!mobile.value)
const sidebarToggle = ref(null)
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

const metricsStore = useMetricsStore()
const alertsEnabled = useLocalStorage('metrics.alertsEnabled', true)
const cpuWarnThreshold = useLocalStorage('metrics.cpuWarnThreshold', 85)
const memWarnThreshold = useLocalStorage('metrics.memWarnThreshold', 85)
const diskWarnThreshold = useLocalStorage('metrics.diskWarnThreshold', 90)

const splitViewEnabled = useState('appSplitViewEnabled', () => false)
const splitPanePath = useState('appSplitPanePath', () => '/')
const splitPaneWidth = useState('appSplitPaneWidth', () => 40)
const splitContainer = ref(null)
const isSplitResizing = ref(false)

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
})
</script>

<template>
  <div class="h-full max-h-full relative antialiased">
    <div class="flex flex-col md:flex-row w-full h-full max-h-full overflow-hidden min-w-0">
      <div v-if="drawerOpen" aria-hidden="true" class="absolute inset-0 z-30 bg-black/55" @click="toggleSideBar(false)" />
      <div v-if="showSidebar" class="navigation" :class="{ 'navigation--open': sideBar }">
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
        <SideBar v-if="sideBar" @toggleSideBar="toggleSideBar" />
      </div>

      <!-- Main Content -->
      <div class="flex-1 min-h-0 flex flex-col min-w-0" :inert="drawerOpen">
        <div v-if="globalAlerts.length" class="px-4 md:px-8 pt-2">
          <div class="rounded border border-amber-600/50 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <span class="font-semibold">System alerts:</span>
            <span class="ml-2">{{ globalAlerts.join(' · ') }}</span>
          </div>
        </div>
        <div class="flex-1 min-h-0 flex overflow-hidden min-w-0" ref="splitContainer">
          <div class="flex-1 min-h-0 overflow-y-auto overflow-x-auto no-scrollbar min-w-0">
            <slot />
          </div>
          <div
            v-if="splitViewEnabled"
            class="w-3 cursor-col-resize bg-slate-800/80 hover:bg-slate-600/80 transition-colors z-10"
            style="touch-action: none;"
            @pointerdown.prevent="startSplitResize"
          />
          <div
            v-if="splitViewEnabled"
            class="border-l border-slate-700/70 bg-slate-950/40 flex flex-col overflow-hidden"
            :style="{ width: `${splitPaneWidth}%` }"
          >
            <div class="px-4 py-2 text-xs text-slate-400 flex items-center justify-between gap-3 border-b border-slate-700/60">
              <span>Split View</span>
              <button
                class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-2 !gap-1"
                @click="splitViewEnabled = false"
              >
                <span class="material-symbols-rounded !text-[18px]">close</span>
                <span>Exit Split</span>
              </button>
            </div>
            <iframe
              v-if="splitPaneSrc"
              :src="splitPaneSrc"
              class="w-full h-full border-0 bg-black"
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
.navigation--open {
  width: min(16rem, 90vw);
  border: none;
}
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
</style>
