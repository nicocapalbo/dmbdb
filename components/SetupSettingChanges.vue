<script setup>
import { computed } from 'vue'
import { setupSettingsReview, setupBooleanLabel } from '~/helper/setupSettingChanges.js'
const props = defineProps({ evidence: { type: Object, default: () => ({}) }, requiredProof: Boolean, requiredKeys: { type: Array, default: () => [] } })
const review = computed(() => setupSettingsReview(props.evidence, props.requiredProof, props.requiredKeys))
</script>

<template>
  <section v-if="review" class="space-y-3 rounded-lg border border-gray-500 p-4" data-setup-setting-changes>
    <h4 class="font-semibold">Current native settings</h4>
    <p role="status" class="text-sm font-medium" data-setup-settings-status>{{ review.label }}</p>
    <p v-if="review.rows.some(row => row.apiOnly)" class="text-sm text-gray-200">DUMB can apply the API-only settings shown here with your agreement.</p>
    <p v-if="!review.rows.length" class="text-sm text-gray-200">Current setting values are unavailable. Recheck this step before treating these prerequisites as complete.</p>
    <p v-else-if="review.missingRequired" class="text-sm text-gray-200">Some required setting values are unavailable. Recheck this step; a partial readback does not verify these prerequisites.</p>
    <dl v-if="review.rows.length" class="space-y-3">
      <div v-for="row in review.rows" :key="row.key" class="space-y-1 rounded border border-gray-600 p-3" :data-setup-setting="row.key">
        <dt class="font-medium">{{ row.label }}</dt>
        <dd class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-200"><span>Current: {{ setupBooleanLabel(row.current) }}</span><span>Target: {{ setupBooleanLabel(row.requested) }}</span><span>{{ row.stateLabel }}</span></dd>
      </div>
    </dl>
    <p v-if="review.restartRequired === true" role="status" class="rounded border border-amber-500 p-3 text-sm text-gray-200" data-setup-settings-restart>Restart is still required. Wait until playback has finished, restart this service from its service controls, then choose Recheck this step. Saving settings does not verify the active runtime.</p>
    <p v-else-if="!review.verified" class="text-sm text-gray-200" data-setup-settings-recheck>Choose Recheck this step to verify the active runtime after resolving the settings above. This step stays unfinished until verification succeeds.</p>
  </section>
</template>
