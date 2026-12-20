import { createSharedComposable, useStorage } from '@vueuse/core'

// Keep the sidebar and dashboard in sync even when the browser denies storage.
function preference(key, fallback) {
  return useStorage('dashboard.' + key, fallback, undefined, {
    writeDefaults: false,
    onError: () => {}, // Use the in-memory value until storage is available.
  })
}

export const useDashboardPreferences = createSharedComposable(() => ({
  showHealth: preference('showHealth', true),
  showMap: preference('showMap', true),
  expandedCards: preference('expandedCards', false),
  defaultView: preference('defaultMapView', 'graph'),
}))
