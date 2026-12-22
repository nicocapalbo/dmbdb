<script setup>
defineProps({
  label: { type: String, required: true },
  rows: { type: Array, required: true },
  scheduled: Boolean,
  allowEmpty: Boolean,
})
defineEmits(['add','remove'])
</script>

<template>
  <div class="mt-3 space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm text-[var(--app-text-muted)]">Instances</span>
      <button type="button" class="dumb-button dumb-button--primary text-xs" @click="$emit('add')">
        {{ rows.length || allowEmpty ? 'Add another instance' : 'Add instance' }}
      </button>
    </div>
    <div v-for="(row, idx) in rows" :key="idx" class="flex flex-wrap items-end gap-3">
      <label class="grid min-w-0 flex-1 gap-1 text-sm">Instance name
        <input v-model.trim="row.instance_name" :aria-label="label + ' instance ' + (idx + 1) + ' name'"
          class="dumb-control w-full min-w-0" placeholder="e.g., Movies" :maxlength="scheduled ? 40 : 64" required>
      </label>
      <label v-if="scheduled" class="grid gap-1 text-sm">Daily run (server time)
        <input v-model="row.schedule" class="dumb-control" type="time" required>
      </label>
      <button v-if="rows.length > 1 || allowEmpty" type="button" class="dumb-button text-xs" @click="$emit('remove', idx)">Remove</button>
    </div>
  </div>
</template>
