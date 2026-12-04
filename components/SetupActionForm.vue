<script setup>
import { computed, ref, useId, watch } from 'vue'
import SetupFields from '~/components/SetupFields.vue'
import SetupChangePreview from '~/components/SetupChangePreview.vue'
import SetupSettingChanges from '~/components/SetupSettingChanges.vue'
import { setupConsentFields, setupConsentValues, setupFormValues } from '~/helper/setupActionConsent.js'
import { setupActionApplyFeedback } from '~/helper/setupWalkthrough.js'
import { setupAdoptionKeys, setupPreviewNeedsConsent, setupFieldIsSecret } from '~/helper/setupArrangements.js'
const props = defineProps({ action: { type: Object, required: true }, fields: { type: Array, default: () => [] }, contextFields: { type: Array, default: () => [] }, actions: { type: Array, default: () => [] }, services: { type: Array, default: () => [] }, expanded: Boolean, guided: Boolean, modelValue: { type: Object, default: () => ({}) }, requestError: { type: String, default: '' }, busy: Boolean })
const emit = defineEmits(['update:modelValue', 'operate'])
const applyArea = ref(null)
const applyButton = ref(null)
const applyAreaId = useId()
function jumpToApply() {
  const target = applyButton.value || applyArea.value
  target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  if (applyButton.value && !applyButton.value.disabled) applyButton.value.focus({ preventScroll: true })
  else applyArea.value?.focus({ preventScroll: true })
}
const adoptionKeys = computed(() => setupAdoptionKeys(props.action))
const canAdopt = computed(() => props.fields.some(field => field.key === adoptionKeys.value.consent))
const workflow = computed(() => props.action.action === 'workflow_test')
const workflowKeys = computed(() => ({ probe: adoptionKeys.value.consent.replace(/::adopt_existing$/, '::workflow_probe'), preview: adoptionKeys.value.consent.replace(/::adopt_existing$/, '::workflow_preview_id'), cleanup: adoptionKeys.value.consent.replace(/::adopt_existing$/, '::workflow_cleanup') }))
const protectedKeys = computed(() => [...Object.values(adoptionKeys.value), ...(workflow.value ? [workflowKeys.value.preview] : [])])
const transientFields = computed(() => setupConsentFields(props.fields))
const transientChecked = ref({})
const visibleFields = computed(() => props.fields.filter(field => field.transient_consent !== true && (!props.action.previewable || !protectedKeys.value.includes(field.key))))
const displayFields = computed(() => {
  const required = new Set([...(props.action.required_fields || []), ...(props.action.missing_inputs || [])].map(input => typeof input === 'string' ? input : input?.key))
  return visibleFields.value.map(field => {
    const libraryRequired = field.type === 'libraries' && props.action.action === 'libraries' && props.action.required === true
    const configuredSecret = field.configured === true && setupFieldIsSecret(field)
    return { ...field, step_required: libraryRequired || required.has(field.key) && !configuredSecret }
  })
})
const values = computed(() => setupFormValues(props.fields.filter(field => !protectedKeys.value.includes(field.key)), props.modelValue))
const signature = computed(() => JSON.stringify(values.value))
const requestedSignature = ref('')
const applyAttempted = ref(false)
const applyPending = ref(false)
const formOperation = ref('')
const editsSinceApply = ref(false)
const feedback = computed(() => setupActionApplyFeedback(props.action, { pending: applyPending.value, changed: editsSinceApply.value, error: Boolean(props.requestError) }))
const scanRequiredLibraries = computed(() => visibleFields.value.some(field => field.type === 'libraries' && field.requires_scan_on_create === true))
watch(() => props.busy, (busy, previous) => {
  if (previous && !busy) {
    applyPending.value = false
    if (formOperation.value !== 'preview' || props.requestError) transientChecked.value = {}
    formOperation.value = ''
  }
})
function updateDraft(value) {
  if (applyAttempted.value && !applyPending.value) editsSinceApply.value = true
  emit('update:modelValue', value)
}
const consent = ref(null)
watch(signature, () => { consent.value = null; transientChecked.value = {} })
watch(() => props.action.id, () => { consent.value = null; requestedSignature.value = ''; applyAttempted.value = false; applyPending.value = false; editsSinceApply.value = false; transientChecked.value = {}; formOperation.value = '' })
const previewId = computed(() => props.action.evidence?.preview_id || '')
const ready = computed(() => !!previewId.value && requestedSignature.value === signature.value && props.action.evidence?.preview_status === 'ready' && !props.busy)
const needsConsent = computed(() => canAdopt.value && setupPreviewNeedsConsent(props.action))
const cleanupOnly = computed(() => workflow.value && values.value[workflowKeys.value.cleanup] === true)
const workflowAuthorized = computed(() => !workflow.value || cleanupOnly.value || (ready.value && values.value[workflowKeys.value.probe]?.authorize_download_import_scan === true))
const accepted = computed(() => !!consent.value && consent.value.preview === previewId.value && consent.value.signature === signature.value)
function accept(event) {
  consent.value = event.target.checked && ready.value ? { preview: previewId.value, signature: signature.value } : null
}
function operate(operation) {
  if (props.busy || applyPending.value) return
  formOperation.value = operation
  if (operation === 'preview') { requestedSignature.value = signature.value; consent.value = null }
  const submitted = { ...values.value, ...setupConsentValues(props.fields, transientChecked.value, operation) }
  if (operation === 'apply' && workflow.value) {
    if (!workflowAuthorized.value) return
    if (!cleanupOnly.value) submitted[workflowKeys.value.preview] = previewId.value
  }
  if (operation === 'apply' && props.action.previewable && canAdopt.value) {
    if (needsConsent.value && !accepted.value) return
    submitted[adoptionKeys.value.consent] = accepted.value
    if (accepted.value) submitted[adoptionKeys.value.preview] = previewId.value
  }
  if (operation === 'apply') { applyAttempted.value = true; applyPending.value = true; editsSinceApply.value = false }
  emit('operate', { action: props.action, operation, values: submitted })
}
</script>

<template>
  <details :open="expanded" class="pt-3 space-y-3" :aria-busy="busy || applyPending" data-setup-action-form>
    <summary class="cursor-pointer text-cyan-200">{{ action.explicit_only ? 'Configure and run this check' : 'Configure this step' }}</summary>
    <div v-if="guided && (visibleFields.length || transientFields.length)" class="sticky top-20 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500 bg-gray-900 p-3 shadow-lg" data-setup-apply-jump-scope>
      <p class="min-w-0 text-sm font-semibold">This step: {{ action.label || 'Current configuration' }}</p>
      <button type="button" class="rounded border-2 border-cyan-300 bg-cyan-700 px-3 py-2 text-sm font-semibold disabled:opacity-50" :disabled="busy || applyPending" :aria-controls="applyAreaId" data-setup-apply-jump @click="jumpToApply">{{ action.explicit_only ? 'Go to run controls' : 'Go to Apply configuration' }}</button>
    </div>
    <SetupSettingChanges :evidence="action.evidence" :required-proof="action.requires_runtime_verification === true" :required-keys="action.required_setting_keys" />
    <SetupFields :model-value="modelValue" :fields="displayFields" :context-fields="contextFields.length ? contextFields : fields" :actions="actions" :services="services" :guided="guided" :disabled="busy" @update:model-value="updateDraft" />
    <SetupChangePreview :action="action" />
    <p v-if="action.explicit_only" class="text-sm text-amber-100">This check runs only when you choose to run it. Review its scope and limits first.</p>
    <p v-if="workflow" class="text-sm text-amber-100">This test can download data, import a selected item and refresh the selected media server. Authorize that scope, preview the proposed work, then choose Run this check.</p>
    <p v-if="cleanupOnly" class="text-sm text-amber-100">Cleanup recovery only removes artifacts owned by the recorded test. It does not start a new download or import; it may refresh the removed test entry in the media server.</p>
    <div v-if="action.previewable" class="space-y-2">
      <button type="button" class="rounded border border-cyan-400 px-3 py-2 disabled:opacity-50" :disabled="busy" @click="operate('preview')">Preview changes</button>
      <p v-if="!ready && action.evidence?.changes?.length" class="text-sm text-amber-100">Refresh the preview for your current choices before approving changes.</p>
      <label v-if="needsConsent" class="block text-sm"><input type="checkbox" :checked="accepted" :disabled="!ready" @change="accept"> I reviewed these changes and authorize updating this existing configuration.</label>
    </div>
    <section ref="applyArea" :id="applyAreaId" tabindex="-1" class="space-y-3 rounded-lg border border-cyan-500 bg-cyan-950/30 p-4" data-setup-apply-scope>
      <p class="font-semibold">Apply only this step: {{ action.label || 'Current configuration' }}</p>
      <p v-if="visibleFields.length" class="text-sm text-gray-200">Includes: {{ visibleFields.map(field => field.label || field.key).join(', ') }}.</p>
      <p v-if="scanRequiredLibraries" class="text-sm font-medium text-gray-200" data-setup-library-consent>For each missing library, check both “Create this library only when missing” and “Scan this new library after creation” to authorize creation. This media server starts its first scan immediately.</p>
      <p v-else class="text-sm text-gray-200">Other setup steps are applied separately. Entering values here does not apply them.</p>
      <fieldset v-if="transientFields.length" class="space-y-3 rounded border border-gray-500 p-3" :disabled="busy || applyPending" data-setup-transient-consents>
        <legend class="px-1 font-semibold">Your agreement for this request</legend>
        <p v-if="action.consent_scope" class="text-sm font-medium text-gray-200" data-setup-consent-scope>{{ action.consent_scope }}</p>
        <p class="text-sm text-gray-200">Review the current settings above. Avoid changing the same native settings elsewhere while DUMB applies this request.</p>
        <label v-for="field in transientFields" :key="field.key" class="block space-y-1 text-sm" :data-setup-consent="field.key">
          <span class="flex items-start gap-2"><input type="checkbox" class="mt-1 shrink-0" :aria-label="field.label" :aria-describedby="field.description ? applyAreaId + '-' + field.key : undefined" :checked="transientChecked[field.key] === true" @change="transientChecked = { ...transientChecked, [field.key]: $event.target.checked }"><span>{{ field.label }}</span></span>
          <span v-if="field.description" :id="applyAreaId + '-' + field.key" class="block text-gray-200">{{ field.description }}</span>
        </label>
        <p class="text-xs text-gray-300">These agreements are cleared after this request. They are not saved for a retry or a later visit.</p>
      </fieldset>
      <button type="button" class="w-full rounded-lg border-2 border-cyan-300 bg-cyan-700 px-5 py-3 text-base font-semibold shadow-sm hover:bg-cyan-600 disabled:opacity-50 sm:w-auto" :disabled="busy || applyPending || !workflowAuthorized || (action.previewable && needsConsent && !accepted)" ref="applyButton" data-setup-apply @click="operate('apply')">{{ applyPending ? 'Applying configuration…' : cleanupOnly ? 'Clean up test artifacts' : action.explicit_only ? 'Run this check' : 'Apply configuration' }}</button>
      <div v-if="applyAttempted" role="status" aria-live="polite" class="space-y-2 rounded-lg border p-3 text-sm" :class="feedback.state === 'success' ? 'border-emerald-400 bg-emerald-950/30' : feedback.state === 'pending' ? 'border-cyan-300' : 'border-amber-400 bg-amber-950/30'" :data-setup-apply-result="feedback.state">
        <p class="font-semibold">{{ feedback.title }}</p>
        <p>{{ feedback.detail }}</p>
        <p v-if="!applyPending && feedback.state !== 'changed' && action.reason">{{ action.reason }}</p>
        <p v-if="!applyPending && requestError" role="alert">{{ requestError }}</p>
      </div>
    </section>
  </details>
</template>
