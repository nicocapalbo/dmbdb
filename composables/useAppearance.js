import {
  SYSTEM_APPEARANCE_THEME,
  appearanceThemeIds,
  getAppearanceTheme,
} from '~/helper/appearanceThemes.js'

const storageKey = 'dmbdb.appearance.theme'
const selectedTheme = ref(SYSTEM_APPEARANCE_THEME)
const sharedKey = 'dmbdb.appearance.shared'
const sharedTheme = ref(null)
const browserOnly = ref(false)
const savingTheme = ref(false)
const themeError = ref('')
let mediaQuery = null
let initialized = false

const getSystemMode = () => {
  if (!import.meta.client || !window.matchMedia) return 'dark'
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

const getResolvedThemeId = (themeId) => {
  if (themeId !== SYSTEM_APPEARANCE_THEME) return themeId
  return getSystemMode()
}

const applyThemeToDocument = (themeId) => {
  if (!import.meta.client) return
  const normalizedThemeId = appearanceThemeIds.has(themeId) ? themeId : SYSTEM_APPEARANCE_THEME
  const resolvedThemeId = getResolvedThemeId(normalizedThemeId)
  const resolvedTheme = getAppearanceTheme(resolvedThemeId)
  const root = document.documentElement

  root.dataset.appearanceChoice = normalizedThemeId
  root.dataset.appearanceTheme = resolvedTheme.id
  root.dataset.appearanceMode = resolvedTheme.mode
  root.style.colorScheme = resolvedTheme.mode
}

const readTheme = key => {
  try {
    const value = localStorage.getItem(key)
    return appearanceThemeIds.has(value) ? value : null
  } catch { return null }
}

const apply = theme => {
  selectedTheme.value = theme
  applyThemeToDocument(theme)
}

const receiveSharedTheme = theme => {
  if (!appearanceThemeIds.has(theme) || savingTheme.value) return
  sharedTheme.value = theme
  try { localStorage.setItem(sharedKey, theme) } catch { /* optional first-paint cache */ }
  if (!browserOnly.value) apply(theme)
}

const setBrowserOnly = (local, theme = selectedTheme.value) => {
  themeError.value = ''
  if (savingTheme.value || !appearanceThemeIds.has(theme)) return
  try {
    if (local) localStorage.setItem(storageKey, theme)
    else localStorage.removeItem(storageKey)
  } catch {
    themeError.value = 'Allow browser storage to change a browser-only preference.'
    return
  }
  browserOnly.value = local
  apply(local ? theme : sharedTheme.value || SYSTEM_APPEARANCE_THEME)
}

const saveSharedTheme = async (theme, save) => {
  if (!appearanceThemeIds.has(theme) || savingTheme.value || !sharedTheme.value) return
  themeError.value = ''
  savingTheme.value = true
  try {
    await save({ dumb: { ui: { appearance_theme: theme } } })
  } catch {
    themeError.value = 'Could not save the shared theme. Try again.'
    return
  } finally {
    savingTheme.value = false
  }
  receiveSharedTheme(theme)
  if (browserOnly.value) setBrowserOnly(false)
}

const initAppearance = () => {
  if (!import.meta.client || initialized) return
  initialized = true
  // A pre-upgrade choice is a browser preference, never an installation write.
  const restore = () => {
    const local = readTheme(storageKey)
    browserOnly.value = !!local
    apply(local || sharedTheme.value || readTheme(sharedKey) || SYSTEM_APPEARANCE_THEME)
  }
  restore()
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) restore()
    if (event.key === sharedKey && event.newValue) receiveSharedTheme(event.newValue)
  })
  if (window.matchMedia) {
    mediaQuery = window.matchMedia('(prefers-color-scheme: light)')
    mediaQuery.addEventListener('change', () => {
      if (selectedTheme.value === SYSTEM_APPEARANCE_THEME) applyThemeToDocument(SYSTEM_APPEARANCE_THEME)
    })
  }
}

export const useAppearance = () => ({
  selectedTheme,
  resolvedTheme: computed(() => getAppearanceTheme(getResolvedThemeId(selectedTheme.value))),
  browserOnly, sharedTheme, savingTheme, themeError,
  receiveSharedTheme, setBrowserOnly, saveSharedTheme, initAppearance,
})
