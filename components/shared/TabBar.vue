<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  optionList: { type: Array, required: true },
  optionCount: { type: Array },
  selectedTab: { type: Number, required: true },
  blur: { type: Boolean, default: false },
  type: String
})

const emits = defineEmits(['selectedTab'])

const scroller = ref<HTMLElement | null>(null)
const canScrollLeft = ref(false)
const canScrollRight = ref(false)
let resizeObserver: ResizeObserver | null = null

const toggleTab = (tabId: number) => {
  emits('selectedTab', tabId)
}

const updateScrollState = () => {
  const element = scroller.value
  if (!element) return
  canScrollLeft.value = element.scrollLeft > 2
  canScrollRight.value = element.scrollLeft + element.clientWidth < element.scrollWidth - 2
}

const revealSelectedTab = async (behavior: ScrollBehavior = 'smooth') => {
  await nextTick()
  const element = scroller.value
  const selected = element?.querySelector<HTMLElement>('[data-selected="true"]')
  if (!element || !selected) return

  const selectedLeft = selected.offsetLeft
  const selectedRight = selectedLeft + selected.offsetWidth
  const visibleLeft = element.scrollLeft
  const visibleRight = visibleLeft + element.clientWidth

  if (selectedLeft < visibleLeft) {
    element.scrollTo({ left: selectedLeft, behavior })
  } else if (selectedRight > visibleRight) {
    element.scrollTo({ left: selectedRight - element.clientWidth, behavior })
  }
  window.requestAnimationFrame(updateScrollState)
}

watch(
  () => props.selectedTab,
  () => revealSelectedTab(),
)

watch(
  () => props.optionList,
  async () => {
    await nextTick()
    updateScrollState()
    revealSelectedTab('auto')
  },
  { deep: true },
)

onMounted(() => {
  resizeObserver = new ResizeObserver(() => {
    updateScrollState()
    revealSelectedTab('auto')
  })
  if (scroller.value) resizeObserver.observe(scroller.value)
  updateScrollState()
  revealSelectedTab('auto')
})

onBeforeUnmount(() => resizeObserver?.disconnect())

</script>

<template>
  <div class="relative min-w-0 max-w-full overflow-hidden">
    <div
      ref="scroller"
      class="dumb-tablist no-scrollbar -mb-px overscroll-x-contain scroll-smooth"
      role="group"
      aria-label="Service sections"
      @scroll.passive="updateScrollState"
    >
      <button
        v-for="(option,index) in optionList"
        :key="index"
        type="button"
        :data-selected="(option?.value ?? index) === selectedTab"
        :aria-pressed="(option?.value ?? index) === selectedTab"
        :disabled="option.disabled"
        class="dumb-tab"
        @click="!option.disabled && toggleTab(option?.value ?? index)"
      >
        <span class="material-symbols-rounded !text-[17px]" aria-hidden="true">{{option.icon}}</span>
        <span>{{option.text}}</span>
      </button>
    </div>
    <div
      v-if="canScrollLeft"
      class="pointer-events-none absolute inset-y-0 left-0 flex w-8 items-center justify-start pl-0.5 text-[var(--app-text-faint)]"
      :style="{ background: 'linear-gradient(to right, var(--app-bg), color-mix(in srgb, var(--app-bg) 85%, transparent), transparent)' }"
      aria-hidden="true"
    >
      <span class="material-symbols-rounded !text-[17px]" aria-hidden="true">chevron_left</span>
    </div>
    <div
      v-if="canScrollRight"
      class="pointer-events-none absolute inset-y-0 right-0 flex w-8 items-center justify-end pr-0.5 text-[var(--app-text-muted)]"
      :style="{ background: 'linear-gradient(to left, var(--app-bg), color-mix(in srgb, var(--app-bg) 85%, transparent), transparent)' }"
      aria-hidden="true"
    >
      <span class="material-symbols-rounded !text-[17px]" aria-hidden="true">chevron_right</span>
    </div>
  </div>
</template>
