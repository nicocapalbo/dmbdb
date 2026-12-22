<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'

const props = defineProps({
  disabled: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  processConfig: { type: Boolean, default: true },
})

const emit = defineEmits(['apply-memory', 'save-file'])

const menuOpen = ref(false)
const root = ref(null)

const primaryLabel = computed(() => {
  if (props.busy) return 'Saving…'
  return props.processConfig ? 'Save to File' : 'Save Service Config'
})

const closeMenu = () => { menuOpen.value = false }

const handlePointerDown = (event) => {
  if (!root.value?.contains(event.target)) closeMenu()
}

const handleKeyDown = (event) => {
  if (event.key === 'Escape') closeMenu()
}

const save = () => {
  closeMenu()
  emit('save-file')
}

const applyMemory = () => {
  closeMenu()
  emit('apply-memory')
}

onMounted(() => {
  document.addEventListener('pointerdown', handlePointerDown)
  document.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', handlePointerDown)
  document.removeEventListener('keydown', handleKeyDown)
})
</script>

<template>
  <div ref="root" class="relative flex items-stretch">
    <button
      type="button"
      class="dumb-button dumb-button--primary !rounded-r-none !px-3 !py-2 !gap-1.5"
      :disabled="disabled"
      :title="processConfig ? 'Persist this configuration and apply it.' : 'Save this service-owned configuration file.'"
      @click="save"
    >
      <span class="material-symbols-rounded !text-[18px]">save_as</span>
      <span>{{ primaryLabel }}</span>
    </button>
    <button
      v-if="processConfig"
      type="button"
      class="dumb-button dumb-button--primary !rounded-l-none border-l-0 !px-2 !py-2"
      :disabled="disabled"
      :aria-expanded="menuOpen"
      aria-haspopup="menu"
      aria-label="Show additional configuration actions"
      title="Show additional configuration actions"
      @click.stop="menuOpen = !menuOpen"
    >
      <span class="material-symbols-rounded !text-[18px]">arrow_drop_down</span>
    </button>

    <div
      v-if="menuOpen && processConfig"
      class="dumb-menu absolute right-0 top-full z-50 mt-1 w-72 overflow-hidden"
      role="menu"
    >
      <button
        type="button"
        class="dumb-menu-item flex w-full items-start gap-3 px-3 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--dumb-signal)]"
        role="menuitem"
        :disabled="disabled"
        @click="applyMemory"
      >
        <span class="material-symbols-rounded mt-0.5 !text-[19px] text-[var(--dumb-signal)]">memory</span>
        <span>
          <span class="block text-sm font-medium">Apply in Memory</span>
          <span class="mt-0.5 block text-xs leading-4 text-[var(--app-text-muted)]">
            Use these settings for the current session without persisting them to the config file.
          </span>
        </span>
      </button>
    </div>
  </div>
</template>
