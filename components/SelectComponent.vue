<script setup>
const props = defineProps({
  items: { type: Array, required: true },
  id: { type: String, default: undefined },
})

const itemsList = computed(() => props.items);

const selectedFilter = defineModel()
</script>

<template>
  <select :id="props.id" v-model="selectedFilter" class="dumb-control min-h-10 px-3 py-2 text-sm">
    <option v-for="item in itemsList" :key="item.value" :value="item.value" class="bg-transparent">
      {{item.label}}
    </option>
  </select>
</template>

