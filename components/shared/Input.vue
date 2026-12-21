<script setup>

const props = defineProps({
  placeholder: { type: String, required: true },
  id: { type: String, default: undefined },
})

const model = defineModel()

</script>

<template>
  <input
    :id="props.id"
    type="text"
    v-model="model"
    :placeholder="placeholder"
    class="dumb-control min-w-0 px-3 py-2 text-sm"
  />
</template>

<style scoped>

</style>
