<template>
  <main class="dumb-page dumb-auth-screen dumb-login-shell" aria-labelledby="login-page-title">
    <section class="login-story" aria-labelledby="login-page-title">
      <div class="login-story__brand">
        <img src="/images/dumb-logo.png" alt="" aria-hidden="true" class="dumb-auth-logo" />
        <div>
          <p class="login-story__brand-name">{{ projectName }}</p>
          <p class="login-story__brand-caption">Media operations</p>
        </div>
      </div>

      <div class="login-story__message">
        <p class="login-story__signal"><span aria-hidden="true" /> Your control room</p>
        <h1 id="login-page-title">Your media stack,<br /><span>back in focus.</span></h1>
        <p class="login-story__description">
          Sign in to check service health, follow live workflows, and keep your library moving.
        </p>
      </div>

      <ul class="login-story__features" aria-label="DUMB dashboard features">
        <li><span class="material-symbols-rounded" aria-hidden="true">monitor_heart</span><span>Service health</span></li>
        <li><span class="material-symbols-rounded" aria-hidden="true">account_tree</span><span>Live workflows</span></li>
        <li><span class="material-symbols-rounded" aria-hidden="true">sync_alt</span><span>Updates in one place</span></li>
      </ul>
    </section>

    <section class="login-access" aria-labelledby="login-form-title">
      <div class="login-access__heading">
        <p class="login-access__eyebrow">Welcome back</p>
        <h2 id="login-form-title">Sign in to DUMB</h2>
        <p>Use your local account or connected sign-in provider.</p>
      </div>

      <div class="dumb-panel dumb-auth-panel login-access__panel">
        <button
          v-if="authStore.oidcLoginEnabled"
          type="button"
          :disabled="loading"
          class="dumb-button dumb-button--primary login-access__provider"
          @click="handleOidcLogin"
        >
          <span class="material-symbols-rounded" aria-hidden="true">shield_lock</span>
          <span>Continue with {{ authStore.oidcProviderName || 'Single Sign-On' }}</span>
        </button>

        <div v-if="authStore.oidcLoginEnabled && authStore.localLoginEnabled" class="dumb-auth-divider login-access__divider">
          <span>or use a local account</span>
        </div>

        <form v-if="authStore.localLoginEnabled" class="login-access__form" @submit.prevent="handleLogin">
          <div class="login-access__field">
            <label for="username">Username</label>
            <input
              id="username"
              v-model="username"
              type="text"
              required
              autocomplete="username"
              class="dumb-control"
              placeholder="Enter your username"
              :disabled="loading"
            />
          </div>

          <div class="login-access__field">
            <label for="password">Password</label>
            <div class="login-access__password">
              <input
                id="password"
                v-model="password"
                :type="showPassword ? 'text' : 'password'"
                required
                autocomplete="current-password"
                class="dumb-control"
                placeholder="Enter your password"
                :disabled="loading"
              />
              <button
                type="button"
                class="dumb-button login-access__reveal"
                :aria-label="showPassword ? 'Hide password' : 'Show password'"
                :aria-pressed="showPassword"
                @click="showPassword = !showPassword"
              >
                <span class="material-symbols-rounded" aria-hidden="true">{{ showPassword ? 'visibility_off' : 'visibility' }}</span>
              </button>
            </div>
          </div>

          <div class="login-access__options">
            <label class="login-access__remember" for="remember-me">
              <input
                id="remember-me"
                v-model="rememberMe"
                type="checkbox"
                :disabled="loading"
              />
              <span>Remember me</span>
            </label>
          </div>

          <div v-if="errorMessage" class="dumb-alert dumb-alert--danger login-access__error" role="alert" aria-live="assertive">
            {{ errorMessage }}
          </div>

          <button type="submit" :disabled="loading" class="dumb-button dumb-button--primary login-access__submit">
            <span v-if="!loading">Sign in</span>
            <span v-else class="login-access__submitting">
              <svg class="login-access__spinner" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" opacity=".25" />
                <path fill="currentColor" opacity=".85" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z" />
              </svg>
              Signing in…
            </span>
          </button>
        </form>

        <div
          v-if="errorMessage && !authStore.localLoginEnabled"
          class="dumb-alert dumb-alert--danger login-access__error"
          role="alert"
          aria-live="assertive"
        >
          {{ errorMessage }}
        </div>
      </div>
      <p class="login-access__footnote">Distributed Unlimited Media Bridge</p>
    </section>
    <BridgeSignal class="login-bridge-signature" />
  </main>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useProcessesStore } from '@/stores/processes'
import { useRouter } from 'vue-router'
import { safeAuthRedirect } from '~/helper/authRedirect.js'

definePageMeta({
  layout: false, // Don't use default layout for login page
})

const router = useRouter()
const authStore = useAuthStore()
const processesStore = useProcessesStore()

// Get dynamic project name
const projectName = computed(() => processesStore.projectName)

// Form state
const username = ref('')
const password = ref('')
const rememberMe = ref(false)
const loading = ref(false)
const errorMessage = ref('')
const showPassword = ref(false)

const safeRedirect = value => safeAuthRedirect(value, window.location.origin)

const handleOidcLogin = async () => {
  errorMessage.value = ''
  loading.value = true
  const redirectTo = safeRedirect(router.currentRoute.value.query.redirect)
  const started = await authStore.startOidcLogin(redirectTo)
  if (!started) {
    errorMessage.value = authStore.error || 'Unable to start SSO login.'
    loading.value = false
  }
}

/**
 * Handle login form submission
 */
const handleLogin = async () => {
  errorMessage.value = ''
  loading.value = true

  try {
    if (!authStore._initialized) {
      await authStore.initialize()
    }
    if (!authStore.isAuthEnabled) {
      router.replace('/')
      return
    }

    const success = await authStore.login(
      username.value,
      password.value,
      rememberMe.value
    )

    if (success) {
      // Redirect to home page or the page they were trying to access
      // Use window.location to force a full page reload so all stores/connections pick up the new auth tokens
      const redirectTo = safeRedirect(router.currentRoute.value.query.redirect)
      window.location.href = redirectTo
    } else {
      errorMessage.value = authStore.error || 'Login failed. Please check your credentials.'
    }
  } catch (error) {
    errorMessage.value = 'An unexpected error occurred. Please try again.'
    console.error('Login error:', error)
  } finally {
    loading.value = false
  }
}

// The middleware has already verified we need login
// We don't need to check authentication again
// Use the cached project name or its default; inventory requires a signed-in session.
onMounted(async () => {
  if (!authStore._initialized) {
    await authStore.initialize()
  }
  if (!authStore.isAuthEnabled) {
    router.replace('/')
    return
  }

  errorMessage.value = authStore.error || ''
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const oidcError = fragment.get('oidc_error')
  if (oidcError) {
    errorMessage.value = oidcError
    history.replaceState(null, '', window.location.pathname + window.location.search)
  }
  const oidcCode = fragment.get('oidc_code')
  if (oidcCode) {
    loading.value = true
    const returnTo = safeRedirect(fragment.get('return_to'))
    history.replaceState(null, '', window.location.pathname + window.location.search)
    const success = await authStore.exchangeOidcCode(oidcCode)
    if (success) {
      window.location.href = returnTo
      return
    }
    errorMessage.value = authStore.error || 'SSO login failed.'
    loading.value = false
  }
})
</script>

<style scoped>
.dumb-login-shell {
  position: relative;
  isolation: isolate;
  display: grid;
  width: min(100%, 84rem);
  min-height: 100dvh;
  grid-template-columns: minmax(0, 1.12fr) minmax(19rem, .88fr);
  align-items: center;
  gap: clamp(1.25rem, 3vw, 3rem);
  margin-inline: auto;
  padding: clamp(1rem, 3.2vw, 2.75rem);
}
.login-story {
  position: relative;
  isolation: isolate;
  display: flex;
  min-width: 0;
  min-height: min(47rem, calc(100dvh - 5.5rem));
  flex-direction: column;
  justify-content: space-between;
  gap: 3rem;
  overflow: hidden;
  padding: clamp(1.4rem, 4vw, 3.5rem);
  border: 1px solid color-mix(in srgb, #57dfdb 22%, var(--app-border-soft));
  border-radius: 1.55rem;
  background:
    radial-gradient(ellipse at 68% 48%, rgb(55 129 222 / 13%), transparent 42%),
    radial-gradient(ellipse at 4% 91%, rgb(31 208 186 / 9%), transparent 35%),
    linear-gradient(145deg, color-mix(in srgb, var(--app-surface) 96%, #14253b), var(--app-bg));
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 5%), 0 24px 70px rgb(0 0 0 / 18%);
}
.login-story::before {
  position: absolute;
  z-index: -1;
  inset: 0;
  background-image: linear-gradient(rgb(140 178 219 / 4%) 1px, transparent 1px), linear-gradient(90deg, rgb(140 178 219 / 4%) 1px, transparent 1px);
  background-size: 2.6rem 2.6rem;
  content: '';
  mask-image: linear-gradient(135deg, #000, transparent 82%);
  pointer-events: none;
}
.login-story__brand,
.login-story__message,
.login-story__features { position: relative; z-index: 1; }
.login-story__brand { display: flex; align-items: center; gap: .85rem; }
.login-story__brand .dumb-auth-logo {
  width: 3.25rem;
  height: 3.25rem;
  flex: none;
  margin: 0;
  border: 1px solid color-mix(in srgb, #67e1e3 48%, var(--app-border));
  border-radius: 50%;
  box-shadow: 0 0 24px rgb(70 206 244 / 19%);
  object-fit: cover;
}
.login-story__brand-name { margin: 0; color: var(--app-text); font-size: 1.1rem; font-weight: 720; letter-spacing: -.025em; }
.login-story__brand-caption { margin: .15rem 0 0; color: var(--app-text-faint); font-size: .73rem; }
.login-story__message { max-width: 43rem; margin-block: 2rem; }
.login-story__signal,
.login-access__eyebrow {
  display: flex;
  align-items: center;
  gap: .55rem;
  margin: 0 0 1.15rem;
  color: #71ddd7;
  font-size: .78rem;
  font-weight: 680;
}
.login-story__signal > span {
  width: .55rem;
  height: .55rem;
  border-radius: 50%;
  background: #4ae2c1;
  box-shadow: 0 0 0 .28rem rgb(74 226 193 / 12%), 0 0 .9rem rgb(74 226 193 / 43%);
}
.login-story__message h1 {
  max-width: 13ch;
  margin: 0;
  color: var(--app-text);
  font-size: clamp(2.7rem, 6vw, 5rem);
  font-weight: 720;
  letter-spacing: -.075em;
  line-height: .96;
  text-wrap: balance;
}
.login-story__message h1 span {
  background: linear-gradient(96deg, #69e1d3 5%, #77caff 55%, #b3a0ff 100%);
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
}
.login-story__description {
  max-width: 34rem;
  margin: 1.4rem 0 0;
  color: var(--app-text-muted);
  font-size: clamp(1rem, 1.5vw, 1.18rem);
  line-height: 1.65;
  text-wrap: pretty;
}
.dumb-login-shell > .login-bridge-signature {
  position: absolute;
  z-index: 0;
  right: clamp(.5rem, 3vw, 2rem);
  bottom: .35rem;
  width: clamp(12rem, 38vw, 31rem);
  max-height: 12rem;
  opacity: .72;
  pointer-events: none;
}
.login-access { position: relative; z-index: 1; }
.login-story__features {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: .65rem;
  margin: 0;
  padding: 1rem 0 0;
  border-top: 1px solid var(--app-border-soft);
  list-style: none;
}
.login-story__features li { display: flex; align-items: center; gap: .5rem; min-width: 0; color: var(--app-text-muted); font-size: .72rem; line-height: 1.35; }
.login-story__features .material-symbols-rounded { flex: none; color: #79dce8; font-size: 1.1rem; }
.login-access { width: 100%; max-width: 29rem; justify-self: center; }
.login-access__heading { margin: 0 0 1.5rem; }
.login-access__eyebrow { margin-bottom: .6rem; color: var(--app-accent); }
.login-access__heading h2 { margin: 0; color: var(--app-text); font-size: clamp(1.7rem, 3vw, 2.2rem); font-weight: 700; letter-spacing: -.045em; }
.login-access__heading > p:last-child { margin: .55rem 0 0; color: var(--app-text-muted); font-size: .92rem; line-height: 1.5; }
.login-access__panel {
  width: 100%;
  padding: clamp(1.1rem, 2.5vw, 1.65rem);
  border: 1px solid var(--app-border-soft);
  border-radius: 1.05rem;
  background: color-mix(in srgb, var(--app-surface) 94%, #182943);
  box-shadow: 0 22px 65px rgb(0 0 0 / 17%);
}
.login-access__provider,
.login-access__submit { display: inline-flex; min-height: 3rem; align-items: center; justify-content: center; gap: .55rem; width: 100%; border-radius: .72rem; font-weight: 680; }
.login-access__provider .material-symbols-rounded { font-size: 1.15rem; }
.login-access__divider { margin: 1.2rem 0; color: var(--app-text-faint); font-size: .75rem; }
.login-access__form { display: grid; gap: 1.15rem; }
.login-access__field { display: grid; gap: .48rem; }
.login-access__field > label { color: var(--app-text-muted); font-size: .8rem; font-weight: 620; }
.login-access__field .dumb-control { min-height: 2.9rem; width: 100%; padding: .7rem .85rem; border-radius: .68rem; background: var(--app-bg-soft); }
.login-access__field .dumb-control:focus-visible { outline: 2px solid var(--app-accent); outline-offset: 2px; }
.login-access__password { display: flex; align-items: center; gap: .45rem; }
.login-access__password .dumb-control { min-width: 0; flex: 1; }
.login-access__reveal { display: inline-grid; width: 2.9rem; min-height: 2.9rem; flex: none; place-items: center; padding: 0; border-radius: .68rem; }
.login-access__reveal .material-symbols-rounded { font-size: 1.15rem; }
.login-access__reveal:focus-visible,
.login-access__provider:focus-visible,
.login-access__submit:focus-visible { outline: 2px solid var(--app-accent); outline-offset: 3px; }
.login-access__options { display: flex; align-items: center; justify-content: space-between; gap: .75rem; }
.login-access__remember { display: inline-flex; align-items: center; gap: .55rem; color: var(--app-text-muted); font-size: .8rem; cursor: pointer; }
.login-access__remember input { width: 1rem; height: 1rem; margin: 0; accent-color: var(--app-accent); }
.login-access__error { margin: 0; padding: .75rem .85rem; border-radius: .68rem; font-size: .83rem; line-height: 1.45; }
.login-access__submitting { display: inline-flex; align-items: center; gap: .55rem; }
.login-access__spinner { width: 1.1rem; height: 1.1rem; animation: dumb-login-spin 1s linear infinite; }
.login-access__footnote { margin: 1.2rem 0 0; color: var(--app-text-faint); font-size: .72rem; text-align: center; }
@keyframes dumb-login-spin { to { transform: rotate(360deg); } }
@media (max-width: 58rem) {
  .dumb-login-shell { max-width: 46rem; grid-template-columns: minmax(0, 1fr); gap: 1.5rem; align-content: center; }
  .login-story { min-height: 0; gap: 2rem; padding: clamp(1.3rem, 4vw, 2rem); }
  .login-story__message { margin-block: .8rem; }
  .login-story__message h1 { max-width: 14ch; font-size: clamp(2.4rem, 8vw, 4rem); }
  .dumb-login-shell > .login-bridge-signature { right: .45rem; bottom: .25rem; width: clamp(13rem, 38vw, 20rem); max-height: 6rem; opacity: .48; }
  .login-access { max-width: none; }
}
@media (max-width: 34rem) {
  .dumb-login-shell { min-height: 100svh; padding: .75rem; }
  .login-story { gap: 1.5rem; padding: 1.15rem; border-radius: 1rem; }
  .login-story__message { margin-block: .2rem; }
  .login-story__message h1 { font-size: clamp(2.2rem, 10vw, 3rem); }
  .login-story__description { margin-top: .9rem; font-size: .94rem; }
  .login-story__features { grid-template-columns: minmax(0, 1fr); gap: .45rem; padding-top: .8rem; }
  .dumb-login-shell > .login-bridge-signature { right: .25rem; bottom: .15rem; width: clamp(13rem, 56vw, 17rem); max-height: 4.5rem; opacity: .4; }
  .login-access__panel { padding: 1rem; }
}
@media (prefers-reduced-motion: reduce) { .login-access__spinner { animation: none; } }
</style>
