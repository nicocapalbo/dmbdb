<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { setupLibraryPathsRepository, setupLibraryPathError } from '~/services/setupLibraryPaths.js'

const props = defineProps({ open: Boolean, resourceId: { type: String, default: '' }, initialPath: { type: String, default: '' }, disabled: Boolean })
const emit = defineEmits(['select', 'close'])
const dialog = ref(null)
const titleId = useId()
const listing = ref(null)
const loading = ref(false)
const error = ref('')
const address = ref('')
const filter = ref('')
let sequence = 0
let request = null
const repository = setupLibraryPathsRepository()
const entries = computed(() => (listing.value?.entries || []).filter(entry => entry.name.toLocaleLowerCase().includes(filter.value.trim().toLocaleLowerCase())))
const canSelect = computed(() => !props.disabled && !loading.value && listing.value && address.value.trim() === listing.value.path)

function abort() { sequence += 1; request?.abort(); request = null }
async function load(path = '') {
  if (!props.open || props.disabled) return
  abort()
  const current = sequence
  request = new AbortController()
  loading.value = true
  error.value = ''
  listing.value = null
  filter.value = ''
  address.value = path
  try {
    if (!props.resourceId) throw new Error('No managed media server selected.')
    const result = await repository.list(props.resourceId, path, { signal: request.signal })
    if (current !== sequence) return
    listing.value = result
    address.value = result.path
  } catch (failure) {
    if (current === sequence) error.value = setupLibraryPathError(failure)
  } finally { if (current === sequence) loading.value = false }
}
function close() { abort(); emit('close') }
function select() {
  if (!canSelect.value) return
  emit('select', listing.value.path)
  close()
}
watch(() => [props.open, props.resourceId], async ([open]) => {
  abort()
  if (!open) { dialog.value?.close(); return }
  await nextTick()
  if (!props.open || !dialog.value) return
  if (!dialog.value.open) dialog.value.showModal()
  await load(props.initialPath.startsWith('/') ? props.initialPath : '')
}, { immediate: true })
onBeforeUnmount(abort)
</script>

<template>
  <Teleport to="body">
    <dialog v-if="open" ref="dialog" :aria-labelledby="titleId" class="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl border border-gray-500 bg-gray-900 p-5 text-white shadow-2xl backdrop:bg-black/70" data-setup-directory-picker @cancel.prevent="close">
      <div class="flex items-start justify-between gap-4">
        <h3 :id="titleId" class="text-lg font-semibold">Choose a library folder</h3>
        <button type="button" class="rounded border border-gray-500 px-3 py-2" data-setup-directory-cancel @click="close">Cancel</button>
      </div>
      <p class="mt-2 text-sm text-gray-300">Browse folders visible inside DUMB. Choosing a folder only updates your library draft; it does not create a library or start a scan.</p>
      <form class="mt-4 flex gap-2" @submit.prevent="load(address)">
        <label class="min-w-0 flex-1 text-sm">Folder path
          <input v-model="address" type="text" autocomplete="off" class="mt-1 block w-full rounded border border-gray-500 bg-gray-950 p-2" :disabled="loading || disabled" data-setup-directory-address>
        </label>
        <button type="submit" class="self-end rounded border border-cyan-400 px-3 py-2 disabled:opacity-50" :disabled="loading || disabled" data-setup-directory-go>Go</button>
      </form>
      <div v-if="listing?.roots?.length" class="mt-3 flex flex-wrap gap-2" aria-label="Folder starting points">
        <button v-for="root in listing.roots" :key="root.path" type="button" class="rounded border border-gray-500 px-3 py-2 text-sm disabled:opacity-50" :disabled="loading || disabled" @click="load(root.path)">{{ root.label }}</button>
      </div>
      <p v-if="loading" role="status" class="mt-4 rounded border border-cyan-600 p-3" data-setup-directory-loading>Loading folders…</p>
      <div v-else-if="error" role="alert" class="mt-4 space-y-2 rounded border border-amber-500 p-3" data-setup-directory-error>
        <p>{{ error }}</p>
        <button type="button" class="underline" :disabled="disabled" @click="load(address)">Retry folder</button>
        <button type="button" class="ml-4 underline" :disabled="disabled" @click="load('')">Show starting folders</button>
      </div>
      <template v-else-if="listing">
        <div class="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" class="rounded border border-gray-500 px-3 py-2 disabled:opacity-50" :disabled="!listing.parent_path || disabled" data-setup-directory-up @click="load(listing.parent_path)">Up one folder</button>
          <p class="min-w-0 break-all text-sm text-gray-200" data-setup-directory-current>{{ listing.path }}</p>
        </div>
        <label class="mt-3 block text-sm">Filter these folders
          <input v-model="filter" type="search" class="mt-1 block w-full rounded border border-gray-500 bg-gray-950 p-2" :disabled="disabled" data-setup-directory-filter>
        </label>
        <ul v-if="entries.length" class="mt-3 max-h-64 space-y-1 overflow-y-auto rounded border border-gray-600 p-2" aria-label="Folders">
          <li v-for="entry in entries" :key="entry.path">
            <button type="button" class="flex w-full items-center gap-3 rounded p-3 text-left hover:bg-gray-800 focus:bg-gray-800 disabled:opacity-50" :disabled="disabled" :data-setup-directory-entry="entry.path" @click="load(entry.path)"><span aria-hidden="true" class="material-symbols-rounded text-cyan-300">folder</span><span class="break-all">{{ entry.name }}</span><span aria-hidden="true" class="ml-auto">›</span></button>
          </li>
        </ul>
        <p v-else class="mt-4 text-sm text-gray-300">{{ filter ? 'No matching folders in this listing.' : listing.truncated ? 'No folders are shown in this limited listing.' : 'This folder has no visible subfolders. You can choose this folder.' }}</p>
        <p v-if="listing.truncated" role="status" class="mt-3 text-sm text-amber-200">This listing reached its limit. Enter a more specific folder path to find folders outside this list.</p>
        <p v-if="address.trim() !== listing.path" role="status" class="mt-3 text-sm text-amber-200">Choose Go to open the path you entered before selecting that folder.</p>
      </template>
      <div class="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-gray-600 pt-4">
        <span class="text-sm text-gray-300">Library creation and scan approval happen in the setup step.</span>
        <button type="button" class="rounded border-2 border-cyan-300 bg-cyan-700 px-4 py-3 font-semibold text-white disabled:opacity-50" :disabled="!canSelect" data-setup-directory-select @click="select">Use this folder</button>
      </div>
    </dialog>
  </Teleport>
</template>
