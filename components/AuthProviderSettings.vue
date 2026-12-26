<template>
  <div class="dumb-page dumb-panel p-4 sm:p-6">
    <div class="dumb-panel-heading mb-4">
      <div class="min-w-0">
        <h3 class="text-lg font-semibold">Sign-in provider</h3>
        <p class="mt-1 max-w-4xl text-sm text-[var(--app-text-muted)]">
          Choose how people sign in to DUMB. Local accounts are stored by DUMB;
          OIDC delegates sign-in to Authelia, Google, or another identity provider.
          Hybrid mode keeps local accounts available as recovery access.
        </p>
      </div>
      <a
        href="https://dumbarr.com/features/authentication/#single-sign-on"
        target="_blank"
        rel="noopener noreferrer"
        class="dumb-button shrink-0 text-sm"
      >
        SSO docs ↗
      </a>
    </div>

    <div
      class="dumb-panel dumb-panel--quiet mb-4 p-3 text-sm"
    >
      <p class="font-semibold text-[var(--app-accent)]">How SSO setup works</p>
      <ol class="mt-2 list-decimal space-y-1 pl-5">
        <li>Choose a safe rollout mode and provider preset.</li>
        <li>Create an OIDC/OAuth web application at that provider.</li>
        <li>Register the exact DUMB redirect URI shown below.</li>
        <li>Enter the issued client ID and secret, then check discovery before saving.</li>
      </ol>
      <p class="mt-2 text-xs text-[var(--app-text-muted)]">
        A preset fills known provider metadata; it cannot create the provider-side
        application or obtain its client credentials. DUMB-managed Authelia is the
        exception: DUMB creates that client automatically when you link it.
      </p>
    </div>

    <div v-if="loading" class="text-sm text-[var(--app-text-muted)]">Loading provider settings…</div>
    <form v-else class="grid min-w-0 gap-4 lg:grid-cols-2" @submit.prevent="save">
      <label class="field">
        <span class="text-[var(--app-text)]">Authentication mode</span>
        <select v-model="form.mode" class="dumb-control input">
          <option value="local">Local accounts only</option>
          <option v-if="hybridSupported" value="hybrid">SSO + local fallback (recommended)</option>
          <option value="oidc">SSO only</option>
        </select>
        <small>{{ authenticationModeHelp }}</small>
      </label>

      <label v-if="form.mode !== 'local'" class="field">
        <span class="text-[var(--app-text)]">Provider preset</span>
        <select v-model="selectedPresetId" class="dumb-control input" @change="applySelectedPreset">
          <option v-for="preset in providerPresetOptions" :key="preset.id" :value="preset.id">
            {{ preset.label }}
          </option>
        </select>
        <small>Selecting a preset replaces unsaved provider-specific values.</small>
      </label>

      <div
        v-if="form.mode !== 'local'"
        class="dumb-panel dumb-panel--inset lg:col-span-2 p-3 text-sm"
      >
        <p class="font-semibold text-[var(--app-text)]">{{ selectedPreset.label }}</p>
        <p class="mt-1 text-[var(--app-text-muted)]">{{ selectedPreset.description }}</p>
      </div>

      <div
        v-if="form.mode !== 'local' && managedAutheliaSelected"
        class="dumb-panel dumb-panel--quiet lg:col-span-2 p-3 text-sm"
      >
        <p class="font-semibold">DUMB-managed Authelia detected</p>
        <p class="mt-1 text-[var(--app-text-muted)]">
          Issuer:
          <code class="break-all">{{ managedAutheliaIssuer }}</code>.
          Saving this provider creates or reuses Authelia's dedicated
          <code>dumb</code> client and stores its generated secret without displaying it.
          When TPA has a matching root domain, DUMB first creates or verifies the
          prerequisite Authelia portal route.
        </p>
        <NuxtLink
          to="/services/Authelia"
          class="dumb-button mt-2"
        >
          Open the Authelia setup and integration wizard →
        </NuxtLink>
      </div>

      <template v-if="form.mode !== 'local'">
        <label class="field">
          <span class="text-[var(--app-text)]">Sign-in button label</span>
          <input v-model="form.provider_name" class="dumb-control input" :placeholder="selectedPreset.providerName" />
          <small>This appears on DUMB's login page, for example “Continue with Google.”</small>
        </label>

        <label class="field">
          <span class="text-[var(--app-text)]">Issuer URL</span>
          <input
            v-model="form.issuer_url"
            class="dumb-control input"
            :placeholder="selectedPreset.issuerPlaceholder"
            :readonly="managedAutheliaSelected"
            required
          />
          <small>
            The provider's exact case-sensitive OIDC issuer—not its admin console
            or a general homepage.
          </small>
        </label>

        <label class="field">
          <span class="text-[var(--app-text)]">Discovery URL <span class="text-[var(--app-text-faint)]">(optional)</span></span>
          <input
            v-model="form.discovery_url"
            class="dumb-control input"
            placeholder="Derived as <issuer>/.well-known/openid-configuration"
            :readonly="managedAutheliaSelected"
          />
          <small>
            Leave blank for standard discovery. Fill this only when the provider
            publishes metadata somewhere other than the issuer's well-known path.
          </small>
        </label>

        <label class="field">
          <span class="text-[var(--app-text)]">Client ID</span>
          <input
            v-model="form.client_id"
            class="dumb-control input"
            autocomplete="off"
            :readonly="managedAutheliaSelected"
            required
          />
          <small>
            The public application identifier issued after creating DUMB as an
            OIDC/OAuth web application.
          </small>
        </label>

        <label v-if="!managedAutheliaSelected" class="field">
          <span class="text-[var(--app-text)]">
            Client secret
            <span v-if="secretConfigured" class="text-emerald-400">(configured; blank keeps it)</span>
          </span>
          <input
            v-model="form.client_secret"
            type="password"
            class="dumb-control input"
            autocomplete="new-password"
            :required="!secretConfigured"
          />
          <small>
            Keep this private. DUMB stores it in its protected authentication
            configuration and never returns the saved value to the browser.
          </small>
        </label>
        <div v-else class="field">
          <span class="text-[var(--app-text)]">Client secret</span>
          <div class="dumb-panel dumb-panel--inset px-3 py-2 text-[var(--app-text-muted)]">
            {{ managedProviderLinked ? 'Generated and securely configured' : 'Generated automatically when linked' }}
          </div>
          <small>You do not need to generate, copy, or paste this secret.</small>
        </div>

        <label class="field">
          <span class="text-[var(--app-text)]">Redirect URI</span>
          <input
            v-model="form.redirect_uri"
            class="dumb-control input"
            placeholder="https://dumb.example.com/api/auth/oidc/callback"
            required
          />
          <small>
            Copy this exact value into the provider application's allowed callback
            or redirect URI list. Use DUMB's browser-facing HTTPS FQDN—never
            localhost, an IP address, or an embedded service URL.
          </small>
          <small v-if="redirectUriError" class="!text-amber-300">
            {{ redirectUriError }}
          </small>
        </label>

        <label class="field">
          <span class="text-[var(--app-text)]">Scopes</span>
          <input v-model="scopesText" class="dumb-control input" placeholder="openid profile email" />
          <small>
            <code>openid</code> is required. Presets request only the normal profile,
            email, and provider-supported group claims needed for sign-in.
          </small>
        </label>

        <label class="field">
          <span class="text-[var(--app-text)]">Allowed groups <span class="text-[var(--app-text-faint)]">(optional)</span></span>
          <input v-model="allowedGroupsText" class="dumb-control input" placeholder="admins, operators" />
          <small>{{ selectedPreset.groupsHint }}</small>
        </label>

        <div class="dumb-panel dumb-panel--quiet lg:col-span-2 p-3">
          <p class="text-sm font-semibold text-[var(--app-text)]">Provider connection safety</p>
          <p class="mt-1 text-xs text-[var(--app-text-muted)]">
            These options control which provider endpoints the DUMB backend is
            allowed to contact. They do not change browser-to-DUMB TLS.
          </p>
          <div class="mt-3 grid gap-3 lg:grid-cols-3">
            <label class="safety-option">
              <input v-model="form.tls_verify" type="checkbox" class="mt-0.5" />
              <span>
                <strong>Verify provider TLS</strong>
                <small>
                  Validates the provider's HTTPS certificate and hostname. Keep this
                  enabled unless testing a deliberately self-signed internal provider.
                </small>
              </span>
            </label>
            <label class="safety-option">
              <input v-model="form.allow_private_endpoints" type="checkbox" class="mt-0.5" />
              <span>
                <strong>Allow private endpoint IPs</strong>
                <small>
                  Permits provider hostnames that resolve to loopback, RFC1918, or
                  other private addresses. Enable only for a trusted self-hosted IdP.
                </small>
              </span>
            </label>
            <label class="safety-option">
              <input v-model="form.allow_http" type="checkbox" class="mt-0.5" />
              <span>
                <strong>Allow HTTP</strong>
                <small>
                  Permits unencrypted provider endpoints. Use only on an isolated,
                  trusted network when HTTPS is genuinely unavailable.
                </small>
              </span>
            </label>
          </div>
        </div>

        <label
          v-if="form.mode === 'oidc'"
          class="lg:col-span-2 flex items-start gap-2 rounded border border-amber-500/40 bg-amber-950/25 p-3 text-sm text-amber-100"
        >
          <input v-model="form.confirm_oidc_only" type="checkbox" class="mt-0.5" />
          <span>
            I have successfully tested this provider and understand that SSO-only
            mode removes DUMB's local break-glass login.
          </span>
        </label>
      </template>

      <div v-if="message" class="lg:col-span-2 rounded border px-3 py-2 text-sm" :class="messageClass">
        {{ message }}
      </div>

      <div class="lg:col-span-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button
          v-if="form.mode !== 'local'"
          type="button"
          class="dumb-button w-full sm:w-auto"
          :disabled="busy || !providerTestAvailable"
          :title="providerTestAvailable
            ? 'Fetch and validate the provider discovery document without saving'
            : 'Link managed Authelia first so DUMB has its generated client secret'"
          @click="test"
        >
          Check discovery
        </button>
        <button type="submit" class="dumb-button dumb-button--primary w-full sm:w-auto" :disabled="busy">
          {{ busy ? 'Saving…' : saveButtonLabel }}
        </button>
      </div>
      <p v-if="form.mode !== 'local'" class="lg:col-span-2 text-xs text-[var(--app-text-muted)]">
        <strong>Check discovery</strong> validates issuer metadata and endpoint safety
        without changing login. <strong>{{ saveButtonLabel }}</strong> persists the
        provider and selected authentication mode.
      </p>
    </form>
  </div>
</template>

<script setup>
import axios from 'axios'
import {
  autheliaIntegrationRepository,
  getVerifiedManagedAutheliaIssuerUrl,
} from '~/services/autheliaIntegration.js'
import { createUniqueRequestKey } from '~/helper/uniqueRequestKey.js'
import { computed, onMounted, reactive, ref } from 'vue'
import { authRepository } from '@/services/auth'
import { useAuthStore } from '@/stores/auth'
import {
  availableOidcProviderPresets,
  detectOidcProviderPreset,
  getOidcProviderPreset,
} from '~/helper/oidcProviderPresets.js'
import {
  oidcRedirectUriForOrigin,
  validateOidcRedirectUri,
} from '~/helper/oidcRedirectUri.js'

const props = defineProps({
  hybridSupported: {
    type: Boolean,
    default: false,
  },
  managedAutheliaSupported: {
    type: Boolean,
    default: false,
  },
})

const auth = authRepository()
const authStore = useAuthStore()
const loading = ref(true)
const busy = ref(false)
const message = ref('')
const messageKind = ref('info')
const secretConfigured = ref(false)
const currentProviderSource = ref('')
const selectedPresetId = ref('external-authelia')
const managedAutheliaStatus = ref(null)
const managedAutheliaStatusError = ref('')
const scopesText = ref('openid profile email groups')
const allowedGroupsText = ref('')
const form = reactive({
  mode: 'local',
  enabled: true,
  provider_name: 'Authelia',
  source: 'external_authelia',
  issuer_url: '',
  discovery_url: '',
  authorization_endpoint: '',
  token_endpoint: '',
  userinfo_endpoint: '',
  jwks_uri: '',
  client_id: '',
  client_secret: '',
  redirect_uri: '',
  scopes: [],
  username_claim: 'preferred_username',
  groups_claim: 'groups',
  allowed_groups: [],
  tls_verify: true,
  allow_private_endpoints: false,
  allow_http: false,
  timeout_seconds: 10,
  confirm_oidc_only: false,
})

const managedAutheliaConfigured = computed(() => (
  props.managedAutheliaSupported
  && managedAutheliaStatus.value?.managed?.configured === true
))
const managedAutheliaIssuer = computed(() => (
  String(managedAutheliaStatus.value?.managed?.public_url || '').trim()
))
const providerPresetOptions = computed(() => availableOidcProviderPresets({
  managedAutheliaConfigured: (
    managedAutheliaConfigured.value || currentProviderSource.value === 'managed'
  ),
}))
const selectedPreset = computed(() => getOidcProviderPreset(selectedPresetId.value))
const managedAutheliaSelected = computed(() => selectedPresetId.value === 'managed-authelia')
const managedProviderLinked = computed(() => (
  managedAutheliaSelected.value
  && currentProviderSource.value === 'managed'
  && secretConfigured.value
))
const providerTestAvailable = computed(() => (
  form.mode !== 'local'
  && (!managedAutheliaSelected.value || managedProviderLinked.value)
))
const redirectUriError = computed(() => validateOidcRedirectUri(form.redirect_uri))
const saveButtonLabel = computed(() => (
  form.mode !== 'local' && managedAutheliaSelected.value
    ? 'Link managed Authelia'
    : 'Save provider'
))
const authenticationModeHelp = computed(() => {
  if (form.mode === 'local') {
    return 'Only DUMB usernames and passwords are offered. Existing OIDC settings remain stored for later reuse.'
  }
  if (form.mode === 'hybrid') {
    return 'Shows the SSO button and keeps local password login available as a recovery path.'
  }
  return 'Shows only the SSO button. A provider outage or bad configuration can lock you out.'
})

const messageClass = computed(() => ({
  'border-emerald-500/40 bg-emerald-950/25 text-emerald-100': messageKind.value === 'success',
  'border-red-500/40 bg-red-950/25 text-red-100': messageKind.value === 'error',
  'border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-[var(--app-text)]': messageKind.value === 'info',
}))

const list = (value) => String(value || '').split(/[\s,]+/).filter(Boolean)

const payload = () => ({
  ...form,
  scopes: list(scopesText.value),
  allowed_groups: list(allowedGroupsText.value),
})

const callbackUrl = () => {
  const value = String(form.redirect_uri || '').trim()
  const error = validateOidcRedirectUri(value)
  if (error) throw new Error(error)
  return new URL(value)
}

const suggestRedirectUri = () => {
  if (!form.redirect_uri && import.meta.client) {
    form.redirect_uri = oidcRedirectUriForOrigin(window.location.origin)
  }
}

const clearProviderCredentials = () => {
  form.client_secret = ''
  secretConfigured.value = false
  currentProviderSource.value = ''
}

const applyPreset = (presetId) => {
  const preset = getOidcProviderPreset(presetId)
  selectedPresetId.value = preset.id
  form.source = preset.source
  form.provider_name = preset.providerName
  form.issuer_url = preset.id === 'managed-authelia'
    ? managedAutheliaIssuer.value
    : preset.issuerUrl
  form.discovery_url = preset.discoveryUrl
  form.authorization_endpoint = ''
  form.token_endpoint = ''
  form.userinfo_endpoint = ''
  form.jwks_uri = ''
  form.client_id = preset.id === 'managed-authelia' ? 'dumb' : ''
  form.username_claim = preset.usernameClaim
  form.groups_claim = preset.groupsClaim
  scopesText.value = preset.scopes.join(' ')
  allowedGroupsText.value = ''
  form.tls_verify = true
  form.allow_private_endpoints = false
  form.allow_http = false
  form.timeout_seconds = 10
  form.confirm_oidc_only = false
  clearProviderCredentials()
  suggestRedirectUri()
}

const applySelectedPreset = () => {
  message.value = ''
  applyPreset(selectedPresetId.value)
}

let loadGeneration = 0

const loadManagedAuthelia = async ({ fresh = false, bypassPending = false, bypassKey = null, generation = loadGeneration } = {}) => {
  if (generation !== loadGeneration) return
  managedAutheliaStatus.value = null
  managedAutheliaStatusError.value = ''
  if (!props.managedAutheliaSupported) return
  try {
    const loadedStatus = await autheliaIntegrationRepository.getStatus({ fresh, bypassPending, bypassKey })
    if (generation === loadGeneration) managedAutheliaStatus.value = loadedStatus
  } catch (error) {
    if (generation === loadGeneration) {
      managedAutheliaStatusError.value = error.response?.data?.detail || error.message || 'Managed Authelia status is unavailable.'
      console.warn('Managed Authelia status is unavailable:', error)
    }
  }
}

const ensureManagedAutheliaRoute = async () => {
  const saveBypassKey = createUniqueRequestKey('auth-provider-save')
  let integrationStatus
  try {
    integrationStatus = await autheliaIntegrationRepository.getStatus({
      fresh: true,
      bypassPending: true,
      bypassKey: saveBypassKey,
    })
    managedAutheliaStatus.value = integrationStatus
    managedAutheliaStatusError.value = ''
  } catch (error) {
    throw new Error(
      error.response?.data?.detail
        || 'Managed Authelia status could not be verified before linking.',
    )
  }
  const issuerUrl = getVerifiedManagedAutheliaIssuerUrl(integrationStatus)
  const issuerHost = new URL(issuerUrl).hostname.toLowerCase()
  if (integrationStatus?.tpa?.enabled !== true) {
    return { issuerUrl, routeResult: null }
  }
  const discovery = await autheliaIntegrationRepository.getTpaDomains({
    fresh: true,
    bypassPending: true,
    bypassKey: saveBypassKey,
  })
  const applications = Array.isArray(discovery?.route_applications)
    ? discovery.route_applications
    : []
  if (!applications.includes('authelia')) return { issuerUrl, routeResult: null }

  const domains = Array.isArray(discovery?.domains) ? discovery.domains : []
  const domain = domains.find((candidate) => {
    const root = String(candidate?.domain || '').toLowerCase()
    return root && (issuerHost === root || issuerHost.endsWith(`.${root}`))
  })
  if (!domain?.id) return { issuerUrl, routeResult: null }

  const routeResult = (
    await axios.post('/api/integrations/authelia/tpa-route', {
      domain_id: domain.id,
      application: 'authelia',
    })
  ).data
  return { issuerUrl, routeResult }
}

const load = async ({ fresh = false, bypassPending = false, bypassKey = null } = {}) => {
  const generation = ++loadGeneration
  const effectiveBypassKey = bypassKey ?? createUniqueRequestKey('auth-provider')
  loading.value = true
  try {
    await loadManagedAuthelia({
      fresh,
      bypassPending,
      bypassKey: effectiveBypassKey,
      generation,
    })
    if (generation !== loadGeneration) return
    const result = await auth.getAuthProvider()
    if (generation !== loadGeneration) return
    const oidc = result?.oidc || {}
    Object.assign(form, {
      ...form,
      ...oidc,
      mode: result?.mode || 'local',
      client_secret: '',
      confirm_oidc_only: false,
    })
    currentProviderSource.value = String(oidc.source || '')
    secretConfigured.value = oidc.client_secret_configured === true
    scopesText.value = (oidc.scopes || ['openid', 'profile', 'email', 'groups']).join(' ')
    allowedGroupsText.value = (oidc.allowed_groups || []).join(', ')
    suggestRedirectUri()

    const storedProviderPresent = Boolean(
      oidc.source || oidc.issuer_url || oidc.client_id || oidc.client_secret_configured
    )
    if (!storedProviderPresent && managedAutheliaConfigured.value) {
      const mode = form.mode
      const redirectUri = form.redirect_uri
      applyPreset('managed-authelia')
      form.mode = mode
      form.redirect_uri = redirectUri
    } else {
      selectedPresetId.value = detectOidcProviderPreset({
        source: oidc.source,
        issuerUrl: oidc.issuer_url,
      })
      if (selectedPresetId.value === 'managed-authelia' && managedAutheliaIssuer.value) {
        form.source = 'managed'
        form.issuer_url = managedAutheliaIssuer.value
        form.client_id = 'dumb'
      }
    }
  } catch (error) {
    if (generation !== loadGeneration) return
    messageKind.value = 'error'
    message.value = error.response?.data?.detail || 'Unable to load provider settings.'
  } finally {
    if (generation === loadGeneration) loading.value = false
  }
}

const test = async () => {
  busy.value = true
  message.value = ''
  try {
    if (form.mode !== 'local') callbackUrl()
    if (!providerTestAvailable.value) {
      throw new Error('Link managed Authelia first so DUMB can create its client secret.')
    }
    const result = await auth.testAuthProvider(payload())
    messageKind.value = 'success'
    message.value = `Discovery succeeded for ${result.issuer}. No login settings were changed.`
  } catch (error) {
    messageKind.value = 'error'
    message.value = error.response?.data?.detail || error.message || 'Provider discovery failed.'
  } finally {
    busy.value = false
  }
}

const save = async () => {
  busy.value = true
  message.value = ''
  try {
    const redirect = form.mode !== 'local' ? callbackUrl() : null
    if (form.mode !== 'local' && managedAutheliaSelected.value) {
      const { issuerUrl, routeResult } = await ensureManagedAutheliaRoute()
      await axios.post('/api/integrations/authelia/link-dumb', {
        source: 'managed',
        mode: form.mode,
        provider_name: form.provider_name,
        dumb_public_url: redirect.origin,
        issuer_url: issuerUrl,
        discovery_url: form.discovery_url,
        client_id: 'dumb',
        client_secret: '',
        scopes: list(scopesText.value),
        username_claim: form.username_claim,
        groups_claim: form.groups_claim,
        allowed_groups: list(allowedGroupsText.value),
        tls_verify: form.tls_verify,
        allow_private_endpoints: form.allow_private_endpoints,
        allow_http: form.allow_http,
        confirm_oidc_only: form.confirm_oidc_only,
      })
      const routeMessage = routeResult?.created
        ? ' Its public portal route was created in TPA.'
        : routeResult?.reused
          ? ' Its existing TPA portal route was verified.'
          : ''
      message.value = `DUMB-managed Authelia is linked.${routeMessage} Test SSO before removing local fallback.`
    } else {
      await auth.updateAuthProvider(payload())
      message.value = form.mode === 'local'
        ? 'Local authentication mode saved.'
        : 'Authentication provider saved. Test sign-in before ending the current session.'
    }
    await authStore.checkAuthStatus()
    messageKind.value = 'success'
    form.client_secret = ''
    await load({ fresh: true, bypassPending: true })
  } catch (error) {
    messageKind.value = 'error'
    message.value = error.response?.data?.detail || error.message || 'Unable to save provider.'
  } finally {
    busy.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.field {
  display: grid;
  min-width: 0;
  align-content: start;
  gap: .25rem;
  color: var(--app-text-muted);
  font-size: .875rem;
}

.field small {
  color: var(--app-text-faint);
  font-size: .75rem;
  line-height: 1.5rem;
}

.input {
  display: block;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  min-height: 2.55rem;
  border: 1px solid var(--app-border);
  border-radius: .65rem;
  background: var(--app-panel-deep);
  padding: .5rem .75rem;
  color: var(--app-text);
  outline: none;
  transition: border-color 150ms ease, box-shadow 150ms ease, background-color 150ms ease;
}

.input:focus-visible {
  border-color: var(--app-accent);
  outline: 2px solid color-mix(in srgb, var(--app-accent) 42%, transparent);
  outline-offset: 2px;
}

.input[readonly] {
  cursor: default;
  background: var(--app-bg-soft);
  color: var(--app-text-muted);
}

.safety-option {
  display: flex;
  align-items: flex-start;
  gap: .5rem;
  border: 1px solid var(--app-border);
  border-radius: .75rem;
  background: var(--app-panel-deep);
  padding: .75rem;
  color: var(--app-text-muted);
  font-size: .875rem;
}

.safety-option strong {
  display: block;
  color: var(--app-text);
}

.safety-option small {
  display: block;
  margin-top: .25rem;
  color: var(--app-text-faint);
  font-size: .75rem;
  line-height: 1.5rem;
}
</style>
