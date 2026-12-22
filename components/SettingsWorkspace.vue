<script setup>
import { computed, nextTick, provide, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { settingsSectionHashMatches } from '~/helper/settingsSections.js'

const props = defineProps({ authSupported: Boolean })
const route = useRoute()
const router = useRouter()
const query = ref('')
const navigation = ref(0)
const groups = computed(() => [
  { category: 'Preferences', name: 'Display', icon: 'palette', sections: [
    ['dashboard', 'Dashboard', 'health service map cards graph'],
    ['appearance', 'Appearance', 'theme light dark colors browser shared minimal mode motion polling'],
    ['log-timestamp', 'Log timestamp', 'format date clock time'],
  ] },
  { category: 'Preferences', name: 'Notifications', icon: 'notifications', sections: [
    ['notifications', 'Notifications', 'alerts notices delivery history events destinations webhooks'],
  ] },
  { category: 'Administration', name: 'Services & setup', icon: 'tune', sections: [
    ['service-policies', 'Service policies', 'updates restart logging'],
    ['onboarding', 'Onboarding', 'setup checklist wizard'],
    ['embedded-uis', 'Embedded UIs', 'iframe browser proxy'],
    ['advanced', 'Advanced', 'geek mode utilities media protection symlink diagnostics'],
  ] },
  { category: 'Administration', name: 'Access & tokens', icon: 'key', sections: [
    ...(props.authSupported ? [['authentication', 'Authentication', 'login sign in users password oidc authelia']] : []),
    ['tokens', 'Tokens', 'github plex credentials api keys'],
  ] },
  { category: 'Administration', name: 'Backups & restore', icon: 'restore', sections: [
    ['backups', 'Backups and restore', 'archive storage schedule recovery destinations'],
  ] },
  { category: 'Project', name: 'About & support', icon: 'info', sections: [
    ['about', 'About', 'versions releases sponsor updates'],
    ['service-artwork', 'Service artwork and licenses', 'icons logos image attribution credits copyright trademarks licences sources'],
    ['support', 'Support', 'help issues documentation'],
    ['contributors', 'Contributors', 'maintainers github'],
  ] },
])
const active = computed(() => groups.value.find(group =>
  group.sections.some(([id]) => settingsSectionHashMatches(route.hash, id))) || groups.value[0])
const matches = computed(() => groups.value.flatMap(group =>
  group.sections.filter(section => query.value.toLowerCase().trim().split(/\s+/).every(word =>
    [group.name, ...section].join(' ').toLowerCase().includes(word)))))
provide('settingsWorkspace', { active, navigation })

async function select(id) {
  query.value = ''
  if (route.hash === '#' + id) navigation.value++
  else await router.push({ hash: '#' + id })
  await nextTick()
  const target = document.getElementById(id)
  target?.querySelector('.settings-section-toggle')?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <div class="workspace">
    <div class="settings-title">
      <h1>Settings</h1>
      <label class="find">
        <span class="material-symbols-rounded" aria-hidden="true">search</span>
        <input v-model="query" type="search" aria-label="Find a setting" placeholder="Find a setting…" @keydown.esc="query = ''" @keydown.enter.prevent="matches.length && select(matches[0][0])">
      </label>
    </div>
    <div class="layout">
      <nav aria-label="Settings categories">
        <template v-if="query.trim()">
          <p role="status">{{ matches.length ? 'Matching settings' : 'No settings found' }}</p>
          <button v-for="[id, title] in matches" :key="id" type="button" @click="select(id)">{{ title }}</button>
          <button type="button" @click="query = ''">Clear search</button>
        </template>
        <template v-else>
          <template v-for="(group, index) in groups" :key="group.name">
            <p v-if="group.category !== groups[index - 1]?.category">{{ group.category }}</p>
            <button type="button" :aria-current="group === active ? 'page' : undefined" @click="select(group.sections[0][0])">
              <span class="material-symbols-rounded" aria-hidden="true">{{ group.icon }}</span>{{ group.name }}
            </button>
          </template>
        </template>
      </nav>
      <div class="panels"><slot /></div>
    </div>
  </div>
</template>

<style scoped>
.workspace { width: 100%; min-width: 0; container-type: inline-size; }
.settings-title, .find, nav button { display: flex; align-items: center; gap: .65rem; }
.settings-title { justify-content: space-between; margin-bottom: 1.5rem; }
h1 { font-size: 1.9rem; font-weight: 650; letter-spacing: -.035em; }
.find { width: min(20rem, 55%); color: var(--app-text-muted); background: var(--app-bg-soft); border: 1px solid var(--app-border); padding: .6rem .85rem; border-radius: .7rem; }
.find input { background: transparent; color: var(--app-text); min-width: 0; width: 100%; font-size: .9rem; outline: none; }
.find:focus-within, nav button:focus-visible { outline: 2px solid #3b82f6; }
.layout { display: grid; grid-template-columns: 14rem minmax(0,1fr); gap: 2rem; align-items: start; }
nav { position: sticky; top: 1rem; max-height: calc(100dvh - 2rem); overflow: auto; }
nav p { font-size: .7rem; font-weight: 650; text-transform: uppercase; letter-spacing: .1em; margin: 1.6rem .8rem .45rem; color: var(--app-text-muted); }
nav p:first-child { margin-top: .45rem; }
nav button { justify-content: flex-start; width: 100%; border-radius: .65rem; padding: .75rem .8rem; font-size: .92rem; text-align: left; }
nav button .material-symbols-rounded { width: 1.25rem; flex: none; text-align: center; }
nav button:hover { background: var(--app-bg-soft); }
nav button[aria-current] { background: color-mix(in srgb, #3985ee 18%, var(--app-bg)); font-weight: 650; box-shadow: inset 3px 0 #3985ee; }
.material-symbols-rounded { font-size: 1.2rem; }
.panels { display: grid; grid-template-columns: minmax(0,1fr); gap: 1rem; }
.panels :deep(section[data-testid^="settings-section-"]) { min-width: 0; border-radius: 1rem; padding: clamp(.85rem, 2vw, 1.45rem); border: 1px solid var(--app-border); background: var(--app-bg-soft); scroll-margin: 1rem; }
.panels :deep(.settings-section-heading) { border: 0; padding-bottom: 0; }
.panels :deep(.settings-section-toggle .block:first-child) { font-size: 1.2rem; font-weight: 600; line-height: 1.5; }
@container (max-width: 850px) {
  .layout { grid-template-columns: minmax(0,1fr); gap: 1rem; }
  nav { position: static; display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .25rem; max-height: none; }
  nav p:not([role]) { display: none; }
  nav button { padding: .6rem .45rem; font-size: .82rem; gap: .35rem; }
  nav p[role] { grid-column: 1/-1; }
  h1 { font-size: 1.5rem; }
}
</style>
