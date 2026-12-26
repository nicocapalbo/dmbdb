import { createProxyMiddleware, responseInterceptor } from 'http-proxy-middleware';
import {
  AIOSTREAMS_SERVICES,
  MEDIASTORM_SERVICES,
  NZBDAV_SERVICES,
  shouldRouteAioStreamsApi,
  shouldRouteAioStreamsNavigation,
  isMediaStormNavigationPath,
  shouldRouteNzbDavPlaybackNavigation,
  shouldPreferDumbApiRoute,
  isDumbCleanuparrApiPath,
  shouldPreserveExternalServiceRedirect,
  shouldRouteEmbeddedServiceApi,
} from '../utils/embeddedServiceRoutes.js';
import { stripUiProxyCookies } from '../utils/proxyCookies.js';
import { resolveTraefikTarget } from '../utils/traefikTarget.js';
import { contextualizeEmbeddedRequest, embeddedRequestContext, normalizeEmbeddedService } from '../utils/embeddedRequestContext.js';
import { injectEmbeddedBrowserAdapter } from '../utils/embeddedBrowserAdapter.js';
import { injectEmbeddedServiceWorkerAdapter } from '../utils/embeddedServiceWorkerAdapter.js';
import { isSiloService, lookupSiloServiceType, prepareSiloRequest, siloResponseCookies, isSiloExternalLoginRedirect, siloDocumentPolicy, injectSiloDocument } from '../utils/siloEmbedded.js';
import { prepareSabnzbdRequest, sabnzbdResponseCookies } from '../utils/sabnzbdEmbedded.js';
import { prepareChaptarrRequest, chaptarrResponseCookies } from '../utils/chaptarrEmbedded.js';
import { prepareCleanuparrRequest, injectCleanuparrDocument, lookupCleanuparrServiceType } from '../utils/cleanuparrEmbedded.js';
import {
  nativeInfiniDyskUi,
  legacyInfiniDyskUi,
  prepareInfiniDyskV2Request,
  infiniDyskV2ResponseCookies,
  isInfiniDyskV2ExternalLoginRedirect,
  injectInfiniDyskV2Document,
  infiniDyskV2DocumentPolicy,
} from '../utils/infinidyskV2Embedded.js';
import {
  RETIRED_ROOT_SERVICE_WORKER,
  isServiceWorkerScriptRequest,
  serviceWorkerRequestContext,
  embeddedServiceWorkerResponseHeaders,
} from '../utils/embeddedServiceWorkers.js';

let apiProxy;
let uiServiceProxy;
const infiniDyskUiRouting = new Map();
// NOTE: WebSocket proxies (wsProxy, uiServiceWsProxy) have been moved to server/plugins/websocket.ts

const UI_SERVICE_COOKIE = 'dumb_ui_service';
const ARR_API_SERVICES = new Set(['radarr', 'sonarr', 'lidarr', 'sportarr', 'whisparr', 'prowlarr', 'chaptarr']);
const ARR_CLIENT_HEADERS = new Set([
  'x-prowlarr-client',
  'x-sonarr-client',
  'x-radarr-client',
  'x-lidarr-client',
  'x-sportarr-client',
  'x-whisparr-client',
  'x-chaptarr-client',
]);
const WEB_UI_SERVICES = new Set(['emby', 'jellyfin']);
const SEERR_SERVICES = new Set(['seerr', 'jellyseerr', 'overseerr']);
const ROOT_NAVIGATION_SERVICES = new Set(['tautulli', 'bazarr', 'seerr', 'jellyseerr', 'overseerr']);
const ROOT_NAVIGATION_ENTRY_PATHS = new Set(['/home', '/login', '/logout', '/redirect', '/discover', '/movies', '/tv', '/series', '/history', '/wanted', '/blacklist', '/system', '/requests', '/blocklist', '/issues', '/users', '/settings', '/setup', '/profile']);
const ROOT_NAVIGATION_PATH_PREFIXES = ['/auth/', '/discover/', '/movies/', '/movie/', '/tv/', '/series/', '/history/', '/wanted/', '/blacklist/', '/system/', '/requests/', '/request/', '/blocklist/', '/issues/', '/users/', '/user/', '/settings/', '/setup/', '/profile/'];
const MAINTAINERR_SERVICES = new Set(['maintainerr']);
const MAINTAINERR_NAVIGATION_ENTRY_PATHS = new Set(['/overview', '/collections', '/calendar', '/storage-metrics', '/overlays', '/rules', '/settings']);
const MAINTAINERR_NAVIGATION_PATH_PREFIXES = ['/collections/', '/overlays/', '/rules/', '/settings/'];
const ROOT_API_SERVICES = new Set([
  'aiostreams',
  'decypharr',
  'neutarr',
  'cleanuparr',
  'profilarr',
  'pulsarr',
  'maintainerr',
  'mediastorm',
  'bazarr',
  'altmount',
  'traefik',
  'traefik_proxy_admin',
  ...NZBDAV_SERVICES,
]);
const ROOT_ROUTE_SERVICES = new Set(['aiostreams', 'pulsarr', 'maintainerr', 'mediastorm', 'altmount', 'traefik_proxy_admin']);
const ROOT_ROUTE_ENTRY_PATHS = new Set(['/dashboard', '/login', '/logout']);
const REACT_SPA_SERVICES = new Set(['aiostreams', 'pulsarr', 'maintainerr', 'bazarr', 'altmount']);
const NEXT_ROOT_PATH_SERVICES = new Set(['traefik_proxy_admin', 'seerr', 'jellyseerr', 'overseerr']);
const SVELTEKIT_SPA_SERVICES = new Set(['riven_frontend']);
// Services that need base tag injection because they use absolute paths
// (NeutArr uses /static/; InfiniDysk and legacy NzbDAV are React SPAs that need a base for assets;
// Kavita derives its API and hub prefixes from the document base URL.)
const STATIC_PATH_SERVICES = new Set(['neutarr', 'infinidysk', 'nzbdav', 'kavita']);
const DUMB_AUTH_API_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/verify',
  '/api/auth/status',
  '/api/auth/setup',
  '/api/auth/skip-setup',
  '/api/auth/enable',
  '/api/auth/disable',
  '/api/auth/users',
]);
const DUMB_CONFIG_API_PATHS = new Set([
  '/api/config/',
  '/api/config/schema',
  '/api/config/service-config',
  '/api/config/onboarding-status',
  '/api/config/onboarding-completed',
  '/api/config/reset-onboarding',
  '/api/config/process-config/schema',
  '/api/config/service-ui',
  '/api/config/service-ui-map',
]);
const DUMB_PROCESS_API_PATHS = new Set([
  '/api/process/',
  '/api/process/service-status',
  '/api/process/processes',
  '/api/process/start-service',
  '/api/process/stop-service',
  '/api/process/restart-service',
  '/api/process/start-core-service',
  '/api/process/core-services',
  '/api/process/dependency-graph',
  '/api/process/optional-services',
  '/api/process/capabilities',
  '/api/process/startup-status',
  '/api/process/startup-status/recheck',
  '/api/process/runtime-log-level',
  '/api/process/update-status',
  '/api/process/update-notices',
  '/api/process/update-check',
  '/api/process/update-install',
  '/api/process/auto-update/reschedule',
  '/api/process/symlink-backup-status',
  '/api/process/symlink-backup-manifests',
  '/api/process/symlink-manifest-files',
  '/api/process/symlink-backup/reschedule',
  '/api/process/symlink-repair',
  '/api/process/symlink-repair-async',
  '/api/process/symlink-manifest/backup',
  '/api/process/symlink-manifest/backup-async',
  '/api/process/symlink-job-status',
  '/api/process/symlink-job-latest',
  '/api/process/symlink-manifest/restore',
  '/api/process/symlink-manifest/restore-async',
  '/api/process/symlink-manifest/compare',
]);
const DUMB_SEERR_SYNC_API_PATHS = new Set([
  '/api/seerr-sync/status',
  '/api/seerr-sync/failed',
  '/api/seerr-sync/state',
  '/api/seerr-sync/test',
  '/api/seerr-sync/forget-subordinate',
]);

// Helper to check if a service name matches a static path service (supports partial matches like 'sonarr_nzbdav')
const isStaticPathService = (serviceName) => {
  if (!serviceName) return false;
  const normalized = serviceName.toLowerCase();
  if (STATIC_PATH_SERVICES.has(normalized)) return true;
  // Check for partial matches used by generated attached-service names.
  for (const staticService of STATIC_PATH_SERVICES) {
    if (normalized.includes(staticService)) return true;
  }
  return false;
};

const isDumbAuthApiPath = (pathname) => {
  return DUMB_AUTH_API_PATHS.has(pathname) || pathname.startsWith('/api/auth/users/') ||
    pathname === '/api/auth/oidc' || pathname.startsWith('/api/auth/oidc/');
};

const isDumbApiPath = (pathname) => {
  return isDumbCleanuparrApiPath(pathname) || pathname === '/api/preferences/notices' || pathname === '/api/preferences/startup-history' || pathname === '/api/health' ||
    pathname === '/api/logs' ||
    pathname === '/api/metrics' ||
    pathname === '/api/metrics/history_series' ||
    pathname === '/api/metrics/database-health' ||
    isDumbAuthApiPath(pathname) ||
    DUMB_CONFIG_API_PATHS.has(pathname) ||
    pathname.startsWith('/api/config/embedded-ui-routing/') ||
    DUMB_PROCESS_API_PATHS.has(pathname) ||
    ['/api/process/installation-backups', '/api/process/backup-storage', '/api/process/setup', '/api/process/infinidysk-v2']
      .some(prefix => pathname === prefix || pathname.startsWith(prefix + '/')) ||
    DUMB_SEERR_SYNC_API_PATHS.has(pathname);
};

const isRootNavigationServicePath = (pathname) => {
  if (!pathname) return false;
  return ROOT_NAVIGATION_ENTRY_PATHS.has(pathname) ||
    ROOT_NAVIGATION_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
};

const isMaintainerrNavigationPath = (pathname) => {
  if (!pathname) return false;
  return (
    MAINTAINERR_NAVIGATION_ENTRY_PATHS.has(pathname) ||
    MAINTAINERR_NAVIGATION_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
};

const isDumbMainNavigationPath = (pathname) => {
  if (!pathname) return false;
  return pathname === '/' ||
    pathname === '/login' ||
    pathname === '/dumb-security' ||
    pathname.startsWith('/services/') ||
    pathname === '/services' ||
    pathname.startsWith('/_nuxt/') ||
    pathname.startsWith('/__nuxt') ||
    pathname.startsWith('/__vite');
};

const isRootRouteServiceType = (serviceType) => {
  if (!serviceType) return false;
  return ARR_API_SERVICES.has(serviceType) ||
    SEERR_SERVICES.has(serviceType) ||
    ROOT_API_SERVICES.has(serviceType) ||
    ROOT_ROUTE_SERVICES.has(serviceType) ||
    ROOT_NAVIGATION_SERVICES.has(serviceType) ||
    STATIC_PATH_SERVICES.has(serviceType) ||
    SVELTEKIT_SPA_SERVICES.has(serviceType) ||
    REACT_SPA_SERVICES.has(serviceType);
};

const isNextRootPath = (pathname) => {
  if (!pathname) return false;
  return pathname.startsWith('/_next/') ||
    pathname === '/favicon.ico' ||
    pathname === '/robots.txt' ||
    pathname === '/manifest.json' ||
    pathname === '/site.webmanifest' ||
    pathname.startsWith('/manifest') ||
    pathname.startsWith('/apple-touch-icon') ||
    pathname.startsWith('/icon');
};

const isNextAppRoutePath = (pathname) => {
  if (!pathname) return false;
  return pathname === '/' ||
    pathname.startsWith('/services') ||
    pathname.startsWith('/domains') ||
    pathname.startsWith('/security') ||
    pathname.startsWith('/sessions') ||
    pathname.startsWith('/config') ||
    pathname.startsWith('/docs') ||
    pathname.startsWith('/traefik') ||
    pathname.startsWith('/auth');
};

const isNextAppIframeRefererPath = (pathname) => {
  if (!pathname) return false;
  if (pathname === '/services') return true;
  if (pathname === '/services/add') return true;
  if (/^\/services\/[^/]+\/(?:edit|security|sessions?|auth|advanced)(?:\/|$)/.test(pathname)) return true;
  if (pathname.startsWith('/services/')) return false;
  return isNextAppRoutePath(pathname);
};

const isNextRootPathService = (serviceName, serviceType) => {
  const normalizedName = normalizeServiceName(serviceName);
  return NEXT_ROOT_PATH_SERVICES.has(serviceType) || NEXT_ROOT_PATH_SERVICES.has(normalizedName);
};

const rewriteNextAssetReferences = (value, service) => {
  if (!value || !service) return value;
  const normalized = normalizeServiceName(service);
  if (!normalized || !NEXT_ROOT_PATH_SERVICES.has(normalized)) return value;
  const prefix = `/ui/${normalized}`;
  return String(value)
    .replace(/([\"'(<])\/_next\//g, `$1${prefix}/_next/`)
    .replace(/(href|src)=(['\"])\/_next\//gi, `$1=$2${prefix}/_next/`);
};

// In-memory cache to track most recent service per session
// This helps handle the timing issue where cookie hasn't propagated to browser yet
const sessionServiceCache = new Map(); // Map<sessionId, serviceName>

// Service name to config_key mapping (e.g., "sonarr_nzbdav" -> "sonarr")
// This is loaded from the API and cached
let serviceTypeMap = {}; // Map<sanitizedServiceName, configKey>
let serviceTypeMapLoaded = false;

const normalizeServiceName = (value) => {
  if (!value) return null;
  return String(value).toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_');
};

// Helper to get the service type (config_key) from a service name
const getServiceType = (serviceName) => {
  if (!serviceName) return null;
  const normalized = normalizeServiceName(serviceName);
  // Direct lookup
  if (serviceTypeMap[normalized]) {
    return serviceTypeMap[normalized];
  }
  if (serviceTypeMap[serviceName]) {
    return serviceTypeMap[serviceName];
  }
  if (['silo', 'silo_server'].includes(normalized)) return 'silo';
  // Fallback: check if the service name itself is a known type
  if (
    ARR_API_SERVICES.has(normalized) ||
    WEB_UI_SERVICES.has(normalized) ||
    SEERR_SERVICES.has(normalized) ||
    ROOT_API_SERVICES.has(normalized) ||
    ROOT_ROUTE_SERVICES.has(normalized) ||
    ROOT_NAVIGATION_SERVICES.has(normalized) ||
    STATIC_PATH_SERVICES.has(normalized)
  ) {
    return normalized;
  }
  // Fallback: handle names like "prowlarr_indexer" or "sonarr_main"
  for (const arrService of ARR_API_SERVICES) {
    if (normalized && normalized.includes(arrService)) {
      return arrService;
    }
  }
  for (const seerrService of SEERR_SERVICES) {
    if (normalized && normalized.includes(seerrService)) {
      return seerrService;
    }
  }
  for (const rootApiService of ROOT_API_SERVICES) {
    if (normalized && normalized.includes(rootApiService)) {
      return rootApiService;
    }
  }
  for (const rootNavigationService of ROOT_NAVIGATION_SERVICES) {
    if (normalized && normalized.includes(rootNavigationService)) {
      return rootNavigationService;
    }
  }
  for (const rootRouteService of ROOT_ROUTE_SERVICES) {
    if (normalized && normalized.includes(rootRouteService)) {
      return rootRouteService;
    }
  }
  for (const staticPathService of STATIC_PATH_SERVICES) {
    if (normalized && normalized.includes(staticPathService)) {
      return staticPathService;
    }
  }
  return null;
};

// Async function to load service type mapping from API
const loadServiceTypeMap = async (apiUrl, event) => {
  if (serviceTypeMapLoaded) return;
  try {
    // Get auth token from request cookies if available
    const cookies = event?.node?.req?.headers?.cookie || '';
    const headers = {};

    // Extract access token from cookies
    const tokenMatch = cookies.match(/dumb_access_token=([^;]+)/);
    if (tokenMatch) {
      headers['Authorization'] = `Bearer ${tokenMatch[1]}`;
    }

    const response = await fetch(`${apiUrl}/config/service-ui-map`, { headers });
    const contentType = response.headers.get('content-type') || '';
    if (response.ok && contentType.includes('application/json')) {
      serviceTypeMap = await response.json();
      serviceTypeMapLoaded = true;
      console.log('[Service Type Map] Loaded:', serviceTypeMap);
    } else if (response.ok) {
      console.warn('[Service Type Map] Expected JSON but received', contentType || 'unknown content type', 'from service-ui-map; using fallback logic');
      serviceTypeMapLoaded = true;
    } else {
      console.warn('[Service Type Map] Failed to load, using fallback logic');
      serviceTypeMapLoaded = true; // Mark as loaded to avoid repeated attempts
    }
  } catch (error) {
    console.warn('[Service Type Map] Error loading:', error.message);
    serviceTypeMapLoaded = true; // Mark as loaded to avoid repeated attempts
  }
};

// A background worker or iframe cannot borrow the dashboard bearer from its
// parent's browser storage. Resolve a renamed Silo using the public, bounded
// identity endpoint before choosing a credential/storage adapter.
const loadUnknownEmbeddedServiceType = async (apiUrl, service) => {
  const normalized = normalizeEmbeddedService(service);
  if (!normalized || getServiceType(normalized)) return;
  if (await lookupSiloServiceType(apiUrl, normalized, fetch) === 'silo') serviceTypeMap[normalized] = 'silo';
  else if (await lookupCleanuparrServiceType(apiUrl, normalized, fetch) === 'cleanuparr') serviceTypeMap[normalized] = 'cleanuparr';
};

const rejectUnknownEmbeddedService = (res) => {
  res.statusCode = 503;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end('Embedded service routing cannot be confirmed. Retry after the DUMB API is available, or use the direct application address.');
};

const loadLegacyInfiniDyskUiRouting = async (apiUrl, service) => {
  // The old inventory routes require dashboard auth and can regenerate routing.
  // Read only the public API description; never copy dashboard tokens into an
  // iframe cookie or treat a missing native endpoint as proof of a v1 runtime.
  try {
    const response = await fetch(`${apiUrl}/openapi.json`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok || !String(response.headers.get('content-type') || '').includes('application/json')) return null;
    const reader = response.body.getReader();
    const chunks = [];
    let bytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 2 * 1024 * 1024) { await reader.cancel(); return null; }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    return legacyInfiniDyskUi(JSON.parse(Buffer.concat(chunks).toString('utf8')), service);
  } catch { return null; }
};

const loadInfiniDyskUiRouting = async (apiUrl, service) => {
  const normalized = normalizeEmbeddedService(service);
  if (!normalized) return { inventory: null };
  const cached = infiniDyskUiRouting.get(normalized);
  if (cached && Date.now() - cached.checkedAt < 5000) return { inventory: cached.inventory };
  // Dashboard authentication lives in browser storage and is not available to
  // an iframe navigation. Ask the backend for its public, minimal runtime proof
  // rather than copying dashboard credentials into cookies or exposing its
  // private inventory. This endpoint never regenerates routing configuration.
  try {
    const response = await fetch(`${apiUrl}/config/embedded-ui-routing/${encodeURIComponent(normalized)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) {
      infiniDyskUiRouting.delete(normalized);
      const inventory = await loadLegacyInfiniDyskUiRouting(apiUrl, normalized);
      if (inventory) {
        if (infiniDyskUiRouting.size >= 32) infiniDyskUiRouting.delete(infiniDyskUiRouting.keys().next().value);
        infiniDyskUiRouting.set(normalized, { inventory, checkedAt: Date.now() });
        return { inventory };
      }
      return { inventory: null, missingRoutingEndpoint: true };
    }
    if (!response.ok || !String(response.headers.get('content-type') || '').includes('application/json')) throw new Error('Unavailable UI inventory');
    const row = await response.json();
    if (normalizeEmbeddedService(row?.name) !== normalized || !['infinidysk', 'nzbdav'].includes(row?.config_key) || typeof row.runtime_generation !== 'string') throw new Error('Invalid UI routing identity');
    const inventory = { services: [row] };
    if (infiniDyskUiRouting.size >= 32) infiniDyskUiRouting.delete(infiniDyskUiRouting.keys().next().value);
    infiniDyskUiRouting.set(normalized, { inventory, checkedAt: Date.now() });
    return { inventory };
  } catch {
    // An expired runtime proof cannot authorize a native adapter after failure.
    infiniDyskUiRouting.delete(normalized);
    return { inventory: null };
  }
};

const getUiPrefix = (reqUrl) => {
  if (!reqUrl) return null;
  const match = reqUrl.match(/^\/(?:service\/ui|ui)\/([^/]+)(?:\/|$)/);
  if (!match) return null;
  return `/ui/${match[1]}`;
};

const getServiceFromRequestUrl = (reqUrl) => {
  if (!reqUrl) return null;
  const match = reqUrl.match(/^\/(?:service\/ui|ui)\/([^/]+)(?:\/|$)/);
  return match ? match[1].toLowerCase() : null;
};

const getSessionId = (req) => {
  // Try to get a session identifier from cookies
  const cookie = req?.headers?.cookie;
  if (!cookie) return null;
  const entries = cookie.split(';');
  for (const entry of entries) {
    const [rawKey, rawValue] = entry.split('=');
    if (!rawKey) continue;
    const key = rawKey.trim();
    // Look for common session cookie names
    if (key === '_session' || key.startsWith('session') || key === 'connect.sid') {
      return rawValue?.trim() || null;
    }
  }
  // Fallback: use a hash of all cookies as session identifier
  return cookie;
};

const hasCookie = (req, cookieName) => {
  const cookie = req?.headers?.cookie;
  if (!cookie || !cookieName) return false;
  return cookie.split(';').some((entry) => {
    const [rawKey] = entry.split('=');
    return rawKey?.trim() === cookieName;
  });
};

const getCookieService = (req) => {
  const cookie = req?.headers?.cookie;
  if (!cookie) return null;
  const entries = cookie.split(';');
  for (const entry of entries) {
    const [rawKey, rawValue] = entry.split('=');
    if (!rawKey) continue;
    const key = rawKey.trim();
    if (key !== UI_SERVICE_COOKIE) continue;
    const decoded = decodeURIComponent((rawValue || '').trim());
    return decoded.toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_') || null;
  }
  return null;
};

const rewriteUiLocation = (reqUrl, location) => {
  const prefix = getUiPrefix(reqUrl);
  if (!prefix || !location) return null;
  const service = prefix.slice('/ui/'.length);

  let path = location;
  if (/^https?:\/\//i.test(location)) {
    try {
      const url = new URL(location);
      if (shouldPreserveExternalServiceRedirect({
        location,
        serviceName: service,
        serviceType: getServiceType(service),
        requestPathname: new URL(reqUrl, 'http://local').pathname,
      })) {
        return location;
      }
      path = `${url.pathname}${url.search}${url.hash}`;
    } catch {
      path = location;
    }
  }

  if (path.startsWith(`/service/ui/${service}`)) {
    path = path.slice(`/service/ui/${service}`.length);
  } else if (path.startsWith(`/ui/${service}`)) {
    path = path.slice(`/ui/${service}`.length);
  }

  if (getServiceType(service) === 'cleanuparr' && /^\/cleanuparr(?:\/|\?|#|$)/.test(path)) {
    path = path.slice('/cleanuparr'.length) || '/';
  }

  if (!path.startsWith('/')) {
    path = `/${path}`;
  }

  return `${prefix}${path}`;
};

const setUiCookie = (res, service) => {
  if (!res?.setHeader || !service || res.dumbEmbeddedContext) return;
  // Normalize service name: decode URL encoding, lowercase, replace spaces and forward slashes with underscores
  const normalized = decodeURIComponent(service).toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_');
  // Use Path=/ so cookie is sent with all requests (needed for ARR API routing and subrequests)
  const cookieValue = `${UI_SERVICE_COOKIE}=${normalized}; Path=/; SameSite=Lax`;
  const existing = res.getHeader('set-cookie');
  if (!existing) {
    res.setHeader('set-cookie', cookieValue);
    res.setHeader('Set-Cookie', cookieValue);
    return;
  }
  const merged = Array.isArray(existing) ? [...existing, cookieValue] : [existing, cookieValue];
  res.setHeader('set-cookie', merged);
  res.setHeader('Set-Cookie', merged);
};

const clearUiCookie = (res) => {
  if (!res?.setHeader) return;
  const clearCookie = UI_SERVICE_COOKIE + "=; Path=/; Max-Age=0; SameSite=Lax";
  const existing = res.getHeader("set-cookie");
  const merged = existing
    ? Array.isArray(existing)
      ? [...existing, clearCookie]
      : [existing, clearCookie]
    : clearCookie;
  res.setHeader("set-cookie", merged);
  res.setHeader("Set-Cookie", merged);
};

const getServiceFromRefererHeader = (req) => {
  const referer = req?.headers?.referer || req?.headers?.referrer;
  if (!referer) return null;
  try {
    const url = new URL(referer);
    const uiMatch = url.pathname.match(/^\/(?:service\/ui|ui)\/([^/]+)(?:\/|$)/);
    if (uiMatch) {
      // Normalize: decode URL encoding, lowercase, replace spaces and forward slashes with underscores
      return decodeURIComponent(uiMatch[1]).toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_');
    }
    const pageMatch = url.pathname.match(/^\/services\/([^/]+)(?:\/|$)/);
    if (pageMatch) {
      return decodeURIComponent(pageMatch[1]).toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_');
    }
    return null;
  } catch {
    return null;
  }
};

const getUiServiceFromReferer = (req) =>
  embeddedRequestContext({ ...req, url: '/' });

const getPageServiceFromReferer = (req) => {
  const referer = req?.headers?.referer || req?.headers?.referrer;
  if (!referer) return null;
  try {
    const url = new URL(referer);
    const pageMatch = url.pathname.match(/^\/services\/([^/]+)(?:\/|$)/);
    if (pageMatch) {
      // Normalize: decode URL encoding, lowercase, replace spaces and forward slashes with underscores
      return decodeURIComponent(pageMatch[1]).toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_');
    }
    return null;
  } catch {
    return null;
  }
};

export default defineEventHandler(async (event) => {
  const workerRequest = isServiceWorkerScriptRequest(event.node.req);
  const workerContext = workerRequest ? serviceWorkerRequestContext(event.node.req) : null;
  if (workerRequest) {
    const method = String(event.node.req.method || 'GET').toUpperCase();
    if (!['GET', 'HEAD'].includes(method) || !workerContext) {
      // Worker updates can run with no document and cannot follow redirects.
      // A shared cookie, Referer, or routing marker never owns their script.
      let rootPath;
      try { rootPath = new URL(event.node.req.url, 'http://local').pathname; } catch {}
      // The Service-Worker header also appears on imported scripts. Running
      // retirement code there would unregister the importing worker itself.
      const workerDestination = event.node.req.headers['sec-fetch-dest'];
      const topLevelWorker = workerDestination === 'serviceworker' || !workerDestination;
      const retireRootWorker = rootPath === '/sw.js' && topLevelWorker && ['GET', 'HEAD'].includes(method);
      event.node.res.statusCode = !['GET', 'HEAD'].includes(method) ? 405 : retireRootWorker ? 200 : 410;
      event.node.res.setHeader('Content-Type', retireRootWorker ? 'application/javascript; charset=utf-8' : 'text/plain; charset=utf-8');
      event.node.res.setHeader('Cache-Control', 'no-store');
      event.node.res.setHeader('X-Content-Type-Options', 'nosniff');
      event.node.res.setHeader('Vary', 'Service-Worker, Sec-Fetch-Dest');
      if (event.node.res.statusCode === 405) event.node.res.setHeader('Allow', 'GET, HEAD');
      event.node.res.end(method === 'HEAD' ? undefined : retireRootWorker ? RETIRED_ROOT_SERVICE_WORKER : 'A service worker script requires an explicit embedded service path.');
      return;
    }
    event.node.res.dumbEmbeddedContext = workerContext.service;
    event.node.res.dumbServiceWorkerContext = workerContext;
  }

  const apiUrl = process.env.DMB_API_URL || process.env.DUMB_API_URL || 'http://localhost:8000';
  const traefikUrl = resolveTraefikTarget({ apiUrl });

  if (!apiProxy) {
    apiProxy = createProxyMiddleware({
      target: apiUrl,
      changeOrigin: true,
      pathRewrite: { '^/api': '' },
      on: { proxyReq(proxyReq, req) {
        const filtered = { headers: { cookie: req.headers.cookie || '' } };
        prepareInfiniDyskV2Request(filtered);
        prepareSiloRequest(filtered);
        prepareSabnzbdRequest(filtered);
        prepareChaptarrRequest(filtered);
        proxyReq.removeHeader('cookie');
        if (filtered.headers.cookie) proxyReq.setHeader('cookie', filtered.headers.cookie);
      } },
    });
  }

  // TPA owns /api/security in an embedded context. Keep the dashboard's
  // separate, bounded namespace on the trusted DUMB backend regardless of
  // stale embedded cookies or referers. Only the dashboard bearer is needed.
  if (/^\/api\/dumb-security\/(?:status|overview|history|settings|action)(?:\?|$)/.test(event.node.req.url)) {
    event.node.req.url = event.node.req.url.replace('/api/dumb-security/', '/api/security/');
    delete event.node.req.headers.cookie;
    delete event.node.req.headers['x-dumb-ui-service'];
    event.node.res.setHeader('Cache-Control', 'no-store');
    return new Promise((resolve, reject) => {
      apiProxy(event.node.req, event.node.res, error => error ? reject(error) : resolve());
    });
  }

  // Dashboard migration controls never inherit an embedded document, cookie
  // or session owner. Resolve them before any service-context rewriting.
  if (isDumbCleanuparrApiPath(event.node.req.url)) {
    delete event.node.req.headers['x-dumb-ui-service'];
    return new Promise((resolve, reject) => {
      apiProxy(event.node.req, event.node.res, (error) => error ? reject(error) : resolve());
    });
  }

  if (!uiServiceProxy) {
    uiServiceProxy = createProxyMiddleware({
      target: traefikUrl,
      changeOrigin: false,
      selfHandleResponse: true,
      ws: false,  // WebSocket handling moved to server/plugins/websocket.ts
      xfwd: true,  // Preserve X-Forwarded-* headers (Proto, Host, etc) from upstream reverse proxy
      autoRewrite: true,
      hostRewrite: '',
      protocolRewrite: '',
      pathRewrite: (path) => path.replace(/^\/ui\//, '/service/ui/'),
      on: {
        proxyReq: (proxyReq, req) => {
          const service = getServiceFromRequestUrl(req.url);
          const usesArrAuthCookies = ['chaptarr', 'sportarr'].includes(getServiceType(service));
          const isCleanuparr = getServiceType(service) === 'cleanuparr';
          const originalHeaderNames = Object.keys(req.headers);
          prepareChaptarrRequest(req, usesArrAuthCookies ? service : null);
          prepareCleanuparrRequest(req, isCleanuparr ? service : null);
          proxyReq.removeHeader('cookie');
          if (req.headers.cookie) proxyReq.setHeader('cookie', req.headers.cookie);
          if (usesArrAuthCookies || isCleanuparr) {
            for (const name of originalHeaderNames) {
              if (!Object.hasOwn(req.headers, name)) proxyReq.removeHeader(name);
            }
          }
          // If request came via HTTPS (has X-Forwarded-Proto: https), add X-Forwarded-Ssl: on
          // This helps services like Tautulli recognize they're behind HTTPS reverse proxy
          const proto = req.headers['x-forwarded-proto'];
          if (proto === 'https') {
            proxyReq.setHeader('X-Forwarded-Ssl', 'on');
          }
        },
        proxyRes: (proxyRes, req, res) => {
          let headers;
          try {
            headers = embeddedServiceWorkerResponseHeaders(proxyRes?.headers || {}, req, res.dumbServiceWorkerContext || res.dumbEmbeddedResponseContext);
          } catch {
            proxyRes.destroy();
            res.statusCode = 502;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.end('Invalid embedded service worker scope.');
            return;
          }
          // Both response interceptors and the streaming path must copy the
          // bounded scope and purpose-aware cache metadata.
          proxyRes.headers = headers;
          const chaptarrService = getServiceFromRequestUrl(req.url);
          if (getServiceType(chaptarrService) === 'cleanuparr') delete headers['set-cookie'];
          if (['chaptarr', 'sportarr'].includes(getServiceType(chaptarrService))) {
            const cookies = chaptarrResponseCookies(headers['set-cookie'], chaptarrService);
            delete headers['set-cookie'];
            if (cookies.length) headers['set-cookie'] = cookies;
          }
          if (res.dumbSabnzbdService) {
            const cookies = sabnzbdResponseCookies(headers['set-cookie'], res.dumbSabnzbdService);
            delete headers['set-cookie'];
            if (cookies.length) headers['set-cookie'] = cookies;
          }
          const siloService = res.dumbSiloService;
          if (siloService) {
            const cookies = siloResponseCookies(headers['set-cookie'], siloService);
            delete headers['set-cookie'];
            if (cookies.length) headers['set-cookie'] = cookies;
            if (String(headers['content-type'] || '').includes('text/html')) {
              const policy = siloDocumentPolicy(headers);
              headers = policy.headers;
              res.dumbSiloNonce = policy.nonce;
            }
            proxyRes.headers = headers;
          }
          const nativeService = res.dumbInfiniDyskV2Service;
          if (nativeService) {
            const cookies = infiniDyskV2ResponseCookies(headers['set-cookie'], nativeService);
            delete headers['set-cookie'];
            if (cookies.length) headers['set-cookie'] = cookies;
            if (String(headers['content-type'] || '').includes('text/html')) {
              const policy = infiniDyskV2DocumentPolicy(headers);
              headers = policy.headers;
              res.dumbInfiniDyskV2Nonce = policy.nonce;
              proxyRes.headers = headers;
            }
          }
          const responseWorkerContext = res.dumbServiceWorkerContext;
          if (responseWorkerContext) {
            // Worker responses bypass document/redirect adaptation. Scope and
            // cache boundaries also apply to ordinary requests for this URL.
            const mime = String(headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
            const javascriptMime = /^(?:application\/(?:x-)?(?:javascript|ecmascript)|text\/(?:(?:x-)?(?:javascript|ecmascript)|javascript1\.[0-5]|jscript|livescript))$/.test(mime);
            if (proxyRes.statusCode === 200 && javascriptMime) {
              responseInterceptor(async (buffer, _upstream, _request, response) => {
                for (const header of ['etag', 'last-modified', 'content-md5', 'digest', 'content-digest', 'repr-digest']) response.removeHeader(header);
                response.setHeader('Cache-Control', 'no-store');
                response.setHeader('Referrer-Policy', 'same-origin');
                response.setHeader('X-Content-Type-Options', 'nosniff');
                return injectEmbeddedServiceWorkerAdapter(buffer.toString('utf8'), responseWorkerContext.service, { isolateClients: Boolean(siloService) });
              })(proxyRes, req, res);
              return;
            }
            res.statusCode = proxyRes.statusCode || 502;
            for (const [key, value] of Object.entries(headers)) {
              if (value !== undefined) res.setHeader(key, value);
            }
            res.setHeader('Referrer-Policy', 'same-origin');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'no-store');
            const closeUpstream = () => { if (!proxyRes.complete) proxyRes.destroy(); };
            res.once('close', closeUpstream);
            proxyRes.once('end', () => res.removeListener('close', closeUpstream));
            proxyRes.once('error', (error) => res.destroy(error));
            proxyRes.pipe(res);
            return;
          }
          let location = headers.location || headers.Location;
          const requestUrl = req?.url || req?.originalUrl || '';
          const serviceFromUrl = getServiceFromRequestUrl(requestUrl);
          const serviceType = getServiceType(serviceFromUrl);
          const requestPathname = (() => {
            try {
              return new URL(requestUrl, 'http://local').pathname
                .replace(/^\/ui\/[^/]+/, '')
                .replace(/^\/service\/ui\/[^/]+/, '') || '/';
            } catch {
              return requestUrl.split('?')[0] || requestUrl;
            }
          })();

          if (location) {
            const original = Array.isArray(location) ? location[0] : location;
            const preserveExternalRedirect = Boolean(siloService && isSiloExternalLoginRedirect(original, requestPathname)) || Boolean(nativeService && isInfiniDyskV2ExternalLoginRedirect(original, requestPathname)) || shouldPreserveExternalServiceRedirect({
              location: original,
              serviceName: serviceFromUrl,
              serviceType,
              requestPathname,
            });
            let updated = preserveExternalRedirect ? original : rewriteUiLocation(requestUrl, original);

            // CRITICAL FIX: If original request was HTTPS, rewrite HTTP Location headers to HTTPS
            // This fixes Tautulli generating HTTP redirects even when behind HTTPS reverse proxy
            const incomingProto = req.headers['x-forwarded-proto'];
            if (incomingProto === 'https' && updated && !preserveExternalRedirect) {
              const httpMatch = updated.match(/^http:\/\/([^/]+)(\/.*)?$/);
              if (httpMatch) {
                const host = httpMatch[1];
                const path = httpMatch[2] || '/';
                updated = `https://${host}${path}`;
                console.log('[HTTPS Rewrite] Converted HTTP redirect to HTTPS:', original, '->', updated);
              }
            }

            if (updated) {
              headers.location = updated;
              headers.Location = updated;
            }
          }

          if (serviceFromUrl) {
            setUiCookie(res, serviceFromUrl);
            const linkHeader = headers.link || headers.Link;
            if (linkHeader && isNextRootPathService(serviceFromUrl, serviceType)) {
              const rewrittenLink = Array.isArray(linkHeader)
                ? linkHeader.map((value) => rewriteNextAssetReferences(value, serviceFromUrl))
                : rewriteNextAssetReferences(linkHeader, serviceFromUrl);
              headers.link = rewrittenLink;
              headers.Link = rewrittenLink;
            }
          }

          // POST responses and HTML outside the specialized SPA interceptors
          // still need the adapter. Keep non-HTML (including SSE/media) streaming.
          if (String(headers['content-type'] || '').includes('text/html') && serviceFromUrl) {
            responseInterceptor(async (buffer, _upstream, _request, response) => {
              response.removeHeader('etag');
              response.removeHeader('last-modified');
              response.setHeader('Cache-Control', 'no-store');
              response.setHeader('Referrer-Policy', 'same-origin');
              return siloService ? injectSiloDocument(buffer.toString('utf8'), siloService, response.dumbSiloNonce) : nativeService
                ? injectInfiniDyskV2Document(buffer.toString('utf8'), nativeService, response.dumbInfiniDyskV2Nonce)
                : getServiceType(serviceFromUrl) === 'cleanuparr'
                  ? injectCleanuparrDocument(buffer.toString('utf8'), serviceFromUrl)
                  : injectEmbeddedBrowserAdapter(buffer.toString('utf8'), serviceFromUrl);
            })(proxyRes, req, res);
          } else {
            res.statusCode = proxyRes.statusCode || 502;
            for (const [key, value] of Object.entries(headers)) {
              if (value !== undefined) res.setHeader(key, value);
            }
            const closeUpstream = () => { if (!proxyRes.complete) proxyRes.destroy(); };
            res.once('close', closeUpstream);
            proxyRes.once('end', () => res.removeListener('close', closeUpstream));
            proxyRes.once('error', (error) => res.destroy(error));
            proxyRes.pipe(res);
          }
        },
        error: (err, _req, res) => {
          console.error('[UI Proxy Error]:', err?.message || err);
          if (res.writeHead && !res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'text/plain' });
          }
          if (res.end && !res.writableEnded) {
            res.end('UI proxy error: failed to reach Traefik.');
          }
        },
      },
    });
  }

  if (workerContext) {
    // Explicit script identity stays stable for background updates. Skip the
    // service-map fetch, all document redirects, SPA patches and shared state.
    delete event.node.req.headers['x-dumb-ui-service'];
    // A changed adapter must receive a full source body, including when a
    // browser retained a validator from an older, unadapted worker response.
    delete event.node.req.headers['if-none-match'];
    delete event.node.req.headers['if-modified-since'];
    try { await loadUnknownEmbeddedServiceType(apiUrl, workerContext.service); }
    catch { rejectUnknownEmbeddedService(event.node.res); return; }
    stripUiProxyCookies(event.node.req, workerContext.service, getServiceType(workerContext.service));
    prepareInfiniDyskV2Request(event.node.req);
    if (isSiloService(workerContext.service, getServiceType(workerContext.service))) {
      event.node.res.dumbSiloService = workerContext.service;
      prepareSiloRequest(event.node.req, workerContext.service);
    } else prepareSiloRequest(event.node.req);
    return new Promise((resolve, reject) => {
      uiServiceProxy(event.node.req, event.node.res, (error) => error ? reject(error) : resolve());
    });
  }

  // Load service type mapping only for ordinary application requests.
  if (!serviceTypeMapLoaded) {
    await loadServiceTypeMap(apiUrl, event);
  }

  let reqUrl = event.node.req.url || '';

  // SvelteKit can resolve a relative chunk URL one level above its service.
  // Recover that existing compatibility path from this document, not a cookie.
  const referringService = embeddedRequestContext({ ...event.node.req, url: '/' });
  if (reqUrl.startsWith('/ui/_app/') && referringService === 'riven_frontend') {
    reqUrl = `/ui/riven_frontend${reqUrl.slice(3)}`;
    event.node.req.url = reqUrl;
  }

  // Request/document context outranks shared legacy cookies and session state.
  // Redirect root resources so their own relative imports (CSS, module chunks)
  // also have a service-specific browser URL and Referer.
  const explicitContext = contextualizeEmbeddedRequest(event.node.req);
  delete event.node.req.headers['x-dumb-ui-service'];
  if (explicitContext) {
    event.node.res.dumbEmbeddedContext = explicitContext.service;
    const method = String(event.node.req.method || 'GET').toUpperCase();
    const destination = event.node.req.headers['sec-fetch-dest'];
    if (!explicitContext.prefixed && ['GET', 'HEAD'].includes(method) &&
        (destination ? destination !== 'empty' : !reqUrl.startsWith('/api'))) {
      event.node.res.statusCode = 307;
      const marker = destination === 'document'
        ? `${explicitContext.path.includes('?') ? '&' : '?'}__dumb_ui=${encodeURIComponent(explicitContext.service)}`
        : '';
      event.node.res.setHeader('Location', explicitContext.path + marker);
      event.node.res.setHeader('Cache-Control', 'no-store');
      event.node.res.end();
      return;
    }
    reqUrl = explicitContext.path;
    event.node.req.url = reqUrl;
  }

  // NOTE: WebSocket upgrades are now handled in server/plugins/websocket.ts
  // They happen at the HTTP server level before reaching this middleware

  // CRITICAL: Detect if we're in main app context to ignore UI cookie
  // Check referer header to see if request is from main app pages
  const referer = event.node.req.headers.referer || event.node.req.headers.referrer || '';
  const acceptHeader = (event.node.req.headers.accept || '').toString();
  const isHtmlRequest = acceptHeader.includes('text/html');
  const isMainAppContext =
    referer.includes('/services/') ||
    reqUrl.startsWith('/services/') ||
    reqUrl.startsWith('/_nuxt/') ||
    (isHtmlRequest && !reqUrl.startsWith('/ui/') && !reqUrl.startsWith('/service/ui/'));

  // Normalize /ui/{service} URLs early - decode and sanitize service names
  const uiPathMatch = reqUrl.match(/^\/ui\/([^/?]+)(.*)/);
  if (uiPathMatch) {
    const rawService = uiPathMatch[1];
    const pathRemainder = uiPathMatch[2];
    // Normalize: decode URL encoding, lowercase, replace spaces and forward slashes with underscores
    const normalized = decodeURIComponent(rawService).toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_');
    if (normalized !== rawService) {
      const normalizedUrl = `/ui/${normalized}${pathRemainder}`;
      console.log('[URL Normalization]:', reqUrl.split('?')[0], '->', normalizedUrl.split('?')[0]);
      reqUrl = normalizedUrl;
      event.node.req.url = normalizedUrl;
    }
  }

  const fetchDest = (event.node.req.headers['sec-fetch-dest'] || '').toString();
  const isNavigation =
    fetchDest === 'document' ||
    fetchDest === 'iframe' ||
    (!fetchDest && isHtmlRequest);
  const sessionId = explicitContext ? null : getSessionId(event.node.req);

  // IMPORTANT: Set cookie early for /ui/{service} requests to ensure subrequests use correct service
  const urlServiceMatch = reqUrl.match(/^\/ui\/([^/?]+)/);
  if (urlServiceMatch) {
    const urlService = urlServiceMatch[1]; // Already normalized above

    // Prevent direct navigation to /ui/{service} URLs (should only be accessed in iframe)
    // If this is a document navigation (not iframe), redirect to home page
    const uiDocumentRefererPath = (() => {
      try {
        return referer ? new URL(referer).pathname : null;
      } catch {
        return null;
      }
    })();
    const urlServiceType = getServiceType(urlService);
    const cookieServiceForUiDocument = getCookieService(event.node.req);
    const pageRefererServiceForUiDocument = getPageServiceFromReferer(event.node.req);
    const isEmbeddedUiDocumentNavigation =
      Boolean(explicitContext?.documentContext) ||
      Boolean(getUiServiceFromReferer(event.node.req) === urlService) ||
      Boolean(referer && /^https?:\/\/[^/]+\/(?:service\/ui|ui)\//.test(referer)) ||
      Boolean(pageRefererServiceForUiDocument === urlService) ||
      Boolean(
        referer &&
        cookieServiceForUiDocument === urlService &&
        urlServiceType &&
        ROOT_NAVIGATION_SERVICES.has(urlServiceType) &&
        isRootNavigationServicePath(uiDocumentRefererPath)
      );
    if (isNavigation && fetchDest === 'document' && !isEmbeddedUiDocumentNavigation) {
      console.log('[Direct UI Navigation] Redirecting to home:', reqUrl);
      clearUiCookie(event.node.res);
      // Clear the cached service to prevent redirect loop
      if (sessionId) {
        sessionServiceCache.delete(sessionId);
      }
      event.node.res.statusCode = 302;
      event.node.res.setHeader('Location', '/');
      event.node.res.end();
      return;
    }

    // Traefik serves the media web index at the service root without changing
    // the browser URL. Give the document its real directory so relative web
    // assets resolve there without also moving root API calls into /web/.
    const uiEntryUrl = new URL(reqUrl, 'http://local');
    if (WEB_UI_SERVICES.has(urlServiceType) && isNavigation &&
        ['GET', 'HEAD'].includes(String(event.node.req.method || 'GET').toUpperCase()) &&
        /^\/ui\/[^/]+\/?$/.test(uiEntryUrl.pathname)) {
      event.node.res.statusCode = 307;
      const ownerMarker = explicitContext?.documentContext
        ? `${uiEntryUrl.search ? '&' : '?'}__dumb_ui=${encodeURIComponent(urlService)}` : '';
      event.node.res.setHeader('Location', `/ui/${urlService}/web/index.html${uiEntryUrl.search}${ownerMarker}`);
      event.node.res.setHeader('Cache-Control', 'no-store');
      event.node.res.end();
      return;
    }

    setUiCookie(event.node.res, urlService);
    // Also update session cache immediately
    if (sessionId) {
      sessionServiceCache.set(sessionId, urlService);
    }
    console.log('[UI Request Context] Service:', urlService, 'Session:', sessionId ? 'yes' : 'no', 'URL:', reqUrl.split('?')[0]);
  }

  try {

    const uiRefererService = getUiServiceFromReferer(event.node.req);
    const pageRefererService = getPageServiceFromReferer(event.node.req);
    // Existing app-specific rewrites also use the request's service identity.
    const cookieService = explicitContext?.service || getCookieService(event.node.req);
    const reqHeaders = event.node.req.headers || {};
    const hasArrClientHeader = Object.keys(reqHeaders).some((key) => ARR_CLIENT_HEADERS.has(key));
    const hasArrApiKeyHeader = Boolean(reqHeaders['x-api-key']);
    const hasArrApiHeaders = hasArrClientHeader || hasArrApiKeyHeader;

    // Get cached service for this session (helps with timing issue where cookie hasn't updated yet)
    const cachedService = sessionId ? sessionServiceCache.get(sessionId) : null;

    // Get service types for routing decisions
    const cookieServiceType = getServiceType(cookieService);
    const uiRefererServiceType = getServiceType(uiRefererService);
    const cachedServiceType = getServiceType(cachedService);

    const reqPathname = (() => {
      try {
        return new URL(reqUrl, 'http://local').pathname;
      } catch {
        return reqUrl.split('?')[0] || reqUrl;
      }
    })();

    const rootRouteUrl = (() => {
      try {
        return new URL(reqUrl, 'http://local');
      } catch {
        return null;
      }
    })();
    const refererUrl = (() => {
      try {
        return referer ? new URL(referer) : null;
      } catch {
        return null;
      }
    })();
    const refererPathname = refererUrl?.pathname || null;
    const isNextRscRequest = Boolean(rootRouteUrl?.searchParams?.has('_rsc'));
    const nextIframeContextService =
      cookieService && isNextRootPathService(cookieService, cookieServiceType)
        ? cookieService
        : cachedService && isNextRootPathService(cachedService, cachedServiceType)
          ? cachedService
          : null;
    const nextIframeContextServiceType = getServiceType(nextIframeContextService);
    const pageRefererLooksLikeDmbdbService = Boolean(pageRefererService && getServiceType(pageRefererService));
    const isAmbiguousRootReferer = refererPathname === '/';
    const isNextAppIframeContext = Boolean(
      nextIframeContextService &&
      refererPathname &&
      !isAmbiguousRootReferer &&
      isNextAppIframeRefererPath(refererPathname) &&
      !pageRefererLooksLikeDmbdbService
    );

    if (
      fetchDest !== 'document' &&
      uiRefererService &&
      isNextRootPathService(uiRefererService, uiRefererServiceType) &&
      isNextAppRoutePath(reqPathname) &&
      !reqUrl.startsWith('/ui/') &&
      !reqUrl.startsWith('/service/ui/')
    ) {
      const target = `/ui/${uiRefererService}${reqUrl}`;
      console.log('[Next App Route Referer] Rewriting:', reqUrl, '->', target, 'Service:', uiRefererService);
      setUiCookie(event.node.res, uiRefererService);
      if (sessionId) {
        sessionServiceCache.set(sessionId, uiRefererService);
      }
      event.node.req.url = target;
      reqUrl = target;
    } else if (
      fetchDest !== 'document' &&
      (isNextRscRequest || isNextAppIframeContext) &&
      nextIframeContextService &&
      isNextRootPathService(nextIframeContextService, nextIframeContextServiceType) &&
      isNextAppRoutePath(reqPathname) &&
      !reqUrl.startsWith('/ui/') &&
      !reqUrl.startsWith('/service/ui/')
    ) {
      const target = `/ui/${nextIframeContextService}${reqUrl}`;
      console.log('[Next RSC Cookie Route] Rewriting:', reqUrl, '->', target, 'Service:', nextIframeContextService);
      event.node.req.url = target;
      reqUrl = target;
    }

    const isRootRouteEntryPath = ROOT_ROUTE_ENTRY_PATHS.has(reqPathname);
    const isServiceLoginRedirect =
      reqPathname === '/login' &&
      (rootRouteUrl?.searchParams?.has('returnUrl') || rootRouteUrl?.searchParams?.has('returnUrl'.toLowerCase()));
    const isServiceLogoutRedirect = reqPathname === '/logout';
    const isIframeRootNavigation = reqPathname === '/' && fetchDest === 'iframe';
    const isRootDocumentServiceLoginReturn =
      reqPathname === '/' &&
      fetchDest === 'document' &&
      refererPathname === '/login' &&
      Boolean(refererUrl?.searchParams?.has('redirect_uri'));
    const isRootNavigationServiceDocumentPath =
      fetchDest === 'document' &&
      isRootNavigationServicePath(reqPathname);
    const isMaintainerrServiceDocumentPath =
      fetchDest === 'document' &&
      isMaintainerrNavigationPath(reqPathname);
    const isMediaStormServiceDocumentPath =
      fetchDest === 'document' &&
      isMediaStormNavigationPath(reqPathname);
    const isCookieNzbDavPlaybackNavigation = shouldRouteNzbDavPlaybackNavigation({
      isNavigation,
      pathname: reqPathname,
      serviceType: cookieServiceType,
    });
    const isCachedNzbDavPlaybackNavigation = shouldRouteNzbDavPlaybackNavigation({
      isNavigation,
      pathname: reqPathname,
      serviceType: cachedServiceType,
    });
    const isCookieAioStreamsNavigation = shouldRouteAioStreamsNavigation({
      isNavigation,
      fetchDest,
      pathname: reqPathname,
      serviceType: cookieServiceType,
    });
    const isCachedAioStreamsNavigation = shouldRouteAioStreamsNavigation({
      isNavigation,
      fetchDest,
      pathname: reqPathname,
      serviceType: cachedServiceType,
    });
    const rootRouteServiceFromReferer =
      uiRefererService &&
      (uiRefererServiceType ? isRootRouteServiceType(uiRefererServiceType) : true)
        ? uiRefererService
        : null;
    const rootRouteServiceFromCookie =
      (fetchDest !== 'document' ||
        (cookieServiceType &&
          ((ROOT_NAVIGATION_SERVICES.has(cookieServiceType) &&
            isRootNavigationServiceDocumentPath) ||
            (MAINTAINERR_SERVICES.has(cookieServiceType) &&
              isMaintainerrServiceDocumentPath) ||
            (MEDIASTORM_SERVICES.has(cookieServiceType) &&
              isMediaStormServiceDocumentPath) ||
            (AIOSTREAMS_SERVICES.has(cookieServiceType) &&
              isCookieAioStreamsNavigation) ||
            isCookieNzbDavPlaybackNavigation))) &&
      !pageRefererService &&
      isNavigation &&
      cookieService &&
      cookieServiceType &&
      isRootRouteServiceType(cookieServiceType) &&
      (isServiceLoginRedirect ||
        isServiceLogoutRedirect ||
        isIframeRootNavigation ||
        isRootDocumentServiceLoginReturn ||
        isRootNavigationServiceDocumentPath ||
        isMaintainerrServiceDocumentPath ||
        isMediaStormServiceDocumentPath ||
        isCookieAioStreamsNavigation ||
        isCookieNzbDavPlaybackNavigation ||
        (ROOT_ROUTE_SERVICES.has(cookieServiceType) &&
          isRootRouteEntryPath &&
          (!AIOSTREAMS_SERVICES.has(cookieServiceType) || isCookieAioStreamsNavigation)))
        ? cookieService
        : null;
    const rootRouteServiceFromCache =
      (fetchDest !== 'document' ||
        (cachedServiceType &&
          ((ROOT_NAVIGATION_SERVICES.has(cachedServiceType) &&
            isRootNavigationServiceDocumentPath) ||
            (MAINTAINERR_SERVICES.has(cachedServiceType) &&
              isMaintainerrServiceDocumentPath) ||
            (MEDIASTORM_SERVICES.has(cachedServiceType) &&
              isMediaStormServiceDocumentPath) ||
            (AIOSTREAMS_SERVICES.has(cachedServiceType) &&
              isCachedAioStreamsNavigation) ||
            isCachedNzbDavPlaybackNavigation))) &&
      !pageRefererService &&
      isNavigation &&
      cachedService &&
      cachedServiceType &&
      isRootRouteServiceType(cachedServiceType) &&
      (isServiceLoginRedirect ||
        isServiceLogoutRedirect ||
        isIframeRootNavigation ||
        isRootDocumentServiceLoginReturn ||
        isRootNavigationServiceDocumentPath ||
        isMaintainerrServiceDocumentPath ||
        isMediaStormServiceDocumentPath ||
        isCachedAioStreamsNavigation ||
        isCachedNzbDavPlaybackNavigation ||
        (ROOT_ROUTE_SERVICES.has(cachedServiceType) &&
          isRootRouteEntryPath &&
          (!AIOSTREAMS_SERVICES.has(cachedServiceType) || isCachedAioStreamsNavigation)))
        ? cachedService
        : null;
    const tautulliAuthService =
      cookieService &&
      normalizeServiceName(cookieService).includes("tautulli") &&
      reqPathname.startsWith("/auth/")
        ? cookieService
        : null;

    if (tautulliAuthService && !reqUrl.startsWith("/ui/")) {
      const target = "/ui/" + tautulliAuthService + reqUrl;
      console.log("[Tautulli Auth Route] Rewriting:", reqUrl, "->", target, "Service:", tautulliAuthService);
      event.node.req.url = target;
      reqUrl = target;
    }

    const rootRouteService = rootRouteServiceFromReferer || rootRouteServiceFromCookie || rootRouteServiceFromCache;
    const shouldRouteRootNavigation =
      rootRouteService &&
      (isNavigation || isHtmlRequest) &&
      reqUrl.startsWith('/') &&
      !reqUrl.startsWith('/api') &&
      !reqUrl.startsWith('/ws') &&
      !reqUrl.startsWith('/service/ui/') &&
      !reqUrl.startsWith('/ui/') &&
      !reqUrl.startsWith('/_nuxt/') &&
      !reqUrl.startsWith('/services/') &&
      !reqUrl.startsWith('/__nuxt') &&
      !reqUrl.startsWith('/__vite');

    if (shouldRouteRootNavigation) {
      const target = `/ui/${rootRouteService}${reqUrl}`;
      console.log('[Root Route UI Navigation] Redirecting:', reqUrl, '->', target, 'Service:', rootRouteService);
      setUiCookie(event.node.res, rootRouteService);
      if (sessionId) {
        sessionServiceCache.set(sessionId, rootRouteService);
      }
      event.node.res.statusCode = 307;
      event.node.res.setHeader('Location', target);
      event.node.res.end();
      return;
    }

    const webUiService =
      uiRefererService ||
      (cookieService && cookieServiceType && WEB_UI_SERVICES.has(cookieServiceType) ? cookieService : null);

    if (webUiService && reqUrl.startsWith('/ui/web')) {
      const suffix = reqUrl.slice('/ui'.length);
      const target = `/ui/${webUiService}${suffix}`;
      event.node.req.url = target;
      reqUrl = target;
    } else if (
      webUiService &&
      reqUrl.startsWith('/web/') &&
      !reqUrl.startsWith(`/ui/${webUiService}/web/`)
    ) {
      const target = `/ui/${webUiService}${reqUrl}`;
      event.node.req.url = target;
      reqUrl = target;
    } else if (
      webUiService &&
      reqUrl.startsWith('/web') &&
      !reqUrl.startsWith(`/ui/${webUiService}/web`)
    ) {
      // Handle /web without trailing slash (e.g., /web?param=value or just /web)
      const target = `/ui/${webUiService}${reqUrl}`;
      event.node.req.url = target;
      reqUrl = target;
    }


    // Handle Emby/Jellyfin WebSocket paths (e.g., /embywebsocket, /jellyfinwebsocket)
    // Only rewrite if it's actually a WebSocket request matching the expected pattern
    if (event.node.req.headers.upgrade === 'websocket') {
      if (reqUrl.startsWith('/embywebsocket') || reqUrl.startsWith('/jellyfinwebsocket')) {
        console.log('[Emby/Jellyfin WS Debug] reqUrl:', reqUrl, 'cookieService:', cookieService, 'cookieServiceType:', cookieServiceType, 'hasWS:', cookieServiceType && WEB_UI_SERVICES.has(cookieServiceType));
        if (cookieService && cookieServiceType && WEB_UI_SERVICES.has(cookieServiceType)) {
          const wsPath = `/${cookieServiceType}websocket`;
          if (reqUrl.startsWith(wsPath) && !reqUrl.startsWith(`/ui/${cookieService}/`)) {
            const target = `/ui/${cookieService}${reqUrl}`;
            console.log('[Emby/Jellyfin WebSocket] Rewriting:', reqUrl, '->', target, 'Service:', cookieService);
            event.node.req.url = target;
            reqUrl = target;
          }
        }
      }
    }

    // Handle Emby/Jellyfin API paths (e.g., /emby/*, /jellyfin/*)
    if (cookieService && cookieServiceType && WEB_UI_SERVICES.has(cookieServiceType)) {
      if (reqUrl.startsWith(`/${cookieServiceType}/`) && !reqUrl.startsWith(`/ui/${cookieService}/`)) {
        const target = `/ui/${cookieService}${reqUrl}`;
        console.log('[Web UI Service API] Rewriting:', reqUrl, '->', target, 'Service:', cookieService, 'Type:', cookieServiceType);
        event.node.req.url = target;
        reqUrl = target;
      }
    }

    if (reqUrl.startsWith('/api')) {
      const arrApiPath = /^\/api\/v[0-9]+\//.test(reqUrl);
      const uiRefererServiceType = getServiceType(uiRefererService);
      const tpaApiPath = reqUrl.startsWith('/api/services') ||
        reqUrl.startsWith('/api/domains') ||
        reqUrl.startsWith('/api/security') ||
        reqUrl.startsWith('/api/sessions') ||
        reqUrl.startsWith('/api/traefik') ||
        reqUrl.startsWith('/api/backup') ||
        reqUrl.startsWith('/api/auth/admin') ||
        reqUrl.startsWith('/api/auth/sso') ||
        reqUrl.startsWith('/api/auth/shared-link');
      const dumbApiPath = isDumbApiPath(reqPathname);
      const embeddedApiContextService = uiRefererService || (nextIframeContextService && tpaApiPath ? nextIframeContextService : null);
      // AIOStreams' SPA strips /ui/aiostreams from browser history, so login and
      // later fetches can report /login or the outer /services page as Referer.
      // Its versioned API namespace does not overlap DUMB's API routes, making
      // the service cookie/cache a safe, deliberately narrow routing signal.
      const aioStreamsApiContextService =
        shouldRouteAioStreamsApi({
          isNavigation,
          pathname: reqPathname,
          serviceType: cookieServiceType,
        })
          ? cookieService
          : shouldRouteAioStreamsApi({
              isNavigation,
              pathname: reqPathname,
              serviceType: cachedServiceType,
            })
            ? cachedService
            : null;
      const apiRoutingService = embeddedApiContextService || aioStreamsApiContextService || (!isMainAppContext && !pageRefererService ? cookieService || cachedService : null);
      const apiRoutingServiceType = embeddedApiContextService
        ? getServiceType(embeddedApiContextService)
        : cookieService && apiRoutingService === cookieService
          ? cookieServiceType
          : cachedServiceType;
      const isTpaCookieApi =
        !isNavigation &&
        tpaApiPath &&
        apiRoutingService === 'traefik_proxy_admin' &&
        hasCookie(event.node.req, 'tpa-admin-session');
      const isEmbeddedServiceApiRequest = shouldRouteEmbeddedServiceApi({
        hasExplicitEmbeddedContext: Boolean(embeddedApiContextService),
        isNavigation,
        serviceType: apiRoutingServiceType,
        isTpaApiPath: tpaApiPath,
      });
      const isAioStreamsApiRequest = shouldRouteAioStreamsApi({
        isNavigation,
        pathname: reqPathname,
        serviceType: apiRoutingServiceType,
      });
      const isRootServiceApiRequest =
        !isNavigation &&
        !['/login', '/setup'].includes(refererPathname) &&
        apiRoutingServiceType &&
        ROOT_API_SERVICES.has(apiRoutingServiceType);
      const shouldRouteServiceApi =
        apiRoutingService &&
        (
          isEmbeddedServiceApiRequest ||
          isAioStreamsApiRequest ||
          isRootServiceApiRequest ||
          isTpaCookieApi ||
          (apiRoutingServiceType && arrApiPath && (SEERR_SERVICES.has(apiRoutingServiceType) || ARR_API_SERVICES.has(apiRoutingServiceType) || hasArrApiHeaders))
        );
      const shouldRouteDumbApiFirst = shouldPreferDumbApiRoute({
        isKnownDumbApiPath: dumbApiPath,
        hasExplicitEmbeddedContext: isEmbeddedServiceApiRequest,
        isTpaCookieApi,
      });

      if (shouldRouteDumbApiFirst) {
        return new Promise((resolve, reject) => {
          apiProxy(event.node.req, event.node.res, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      } else if (shouldRouteServiceApi) {
        const target = `/ui/${apiRoutingService}${reqUrl}`;
        event.node.req.url = target;
        reqUrl = target;
      } else if (dumbApiPath) {
        return new Promise((resolve, reject) => {
          apiProxy(event.node.req, event.node.res, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      }
    }

    const refererService = getServiceFromRefererHeader(event.node.req);

    // Determine which service context to use for subrequests
    // Priority order:
    // 1. Referer header (most reliable)
    // 2. Page referer (parent page context)
    // 3. Cached service (handles timing when cookie hasn't updated yet)
    // 4. Cookie service (fallback - but NOT if pageRefererService exists, as that indicates main app)
    let subrequestService = refererService;
    if (isNextAppIframeContext && subrequestService && !getServiceType(subrequestService)) {
      subrequestService = null;
    }
    if (!subrequestService && isNextAppIframeContext) {
      subrequestService = nextIframeContextService;
    }
    if (!subrequestService && pageRefererService) {
      // Use the parent page's service context (e.g., /services/pgAdmin4)
      subrequestService = pageRefererService;
    }
    if (!subrequestService && cachedService && (!isNavigation || isNextRootPath(reqPathname)) && (!isHtmlRequest || isNextRootPath(reqPathname))) {
      // Use cached service from session only for subrequests (not top-level navigations)
      subrequestService = cachedService;
      // Only log if this might actually be used for routing (not for /api or /ws paths)
      if (!reqUrl.startsWith('/api') && !reqUrl.startsWith('/ws')) {
        console.log('[Using Cached Service] Service:', cachedService, 'URL:', reqUrl);
      }
    }
    // Only use cookie for subrequests, not for top-level navigations.
    // pageRefererService indicates main app, and HTML navigations should not reuse iframe cookie.
    if (!subrequestService && !pageRefererService && (!isNavigation || isNextRootPath(reqPathname)) && (!isHtmlRequest || isNextRootPath(reqPathname)) && cookieService) {
      subrequestService = cookieService;
    }

    const subrequestServiceType = getServiceType(subrequestService);
    const nextRootPathService =
      subrequestService &&
      isNextRootPath(reqPathname) &&
      isNextRootPathService(subrequestService, subrequestServiceType)
        ? subrequestService
        : null;

    if (nextRootPathService && !reqUrl.startsWith('/ui/')) {
      const target = `/ui/${nextRootPathService}${reqUrl}`;
      console.log('[Next Root Asset] Rewriting:', reqUrl, '->', target, 'Service:', nextRootPathService);
      event.node.req.url = target;
      reqUrl = target;
    }

    const isSplitViewRequest = (() => {
      try {
        const url = new URL(reqUrl, 'http://local');
        return url.searchParams.get('split') === '1';
      } catch {
        return false;
      }
    })();
    const isUiSubrequest =
      !isSplitViewRequest &&
      subrequestService &&
      reqUrl.startsWith('/') &&
      !reqUrl.startsWith('/api') &&
      !reqUrl.startsWith('/ws') &&
      !reqUrl.startsWith('/service/ui/') &&
      !reqUrl.startsWith('/ui/') &&
      !reqUrl.startsWith('/_nuxt/') &&  // Exclude Nuxt frontend assets
      !reqUrl.startsWith('/services/') &&  // Exclude main app service pages
      !reqUrl.startsWith('/__nuxt') &&  // Exclude Nuxt internal routes like __nuxt_devtools__
      !reqUrl.startsWith('/__vite');  // Exclude Vite internal routes

    if (isUiSubrequest) {
      const target = `/ui/${subrequestService}${reqUrl}`;
      console.log('[UI Subrequest] Rewriting:', reqUrl, '->', target, 'Service:', subrequestService);
      if (isNavigation) {
        event.node.res.statusCode = 307;
        event.node.res.setHeader('Location', target);
        event.node.res.end();
        return;
      }
      event.node.req.url = target;
      reqUrl = target;
    } else if (reqUrl.startsWith('/assets/')) {
      console.log('[Assets Debug] Not rewriting:', reqUrl, 'Cookie:', cookieService, 'Referer:', refererService, 'Page:', pageRefererService, 'Subrequest:', subrequestService, 'isNav:', isNavigation, 'fetchDest:', fetchDest);
    }

    // Riven's UI and API are separate upstreams. Preserve its backend/origin
    // adaptation after the browser adapter prefixes the API request.
    if (/^\/ui\/riven_frontend\/api(?:[/?]|$)/.test(reqUrl)) {
      reqUrl = reqUrl.replace('/ui/riven_frontend/', '/ui/riven_backend/');
      event.node.req.url = reqUrl;
      if (event.node.req.headers.referer) event.node.req.headers.referer = 'http://localhost:3000/';
      if (event.node.req.headers.origin) event.node.req.headers.origin = 'http://localhost:3000';
    }

    // Handle API requests
    if (reqUrl.startsWith('/api')) {
      // CRITICAL: Check if this is a Riven frontend API request
      // Riven frontend needs API calls routed to Riven backend, not DUMB backend
      if (cookieService === 'riven_frontend') {
        // Route to Riven backend via Traefik
        const rivenApiUrl = `/service/ui/riven_backend${reqUrl}`;
        console.log('[Riven API] Routing to Riven backend:', reqUrl, '->', rivenApiUrl);
        event.node.req.url = rivenApiUrl;
        reqUrl = rivenApiUrl;

        // CRITICAL: Rewrite Referer and Origin headers to bypass CSRF protection
        // Riven backend checks these headers for POST requests
        const originalReferer = event.node.req.headers['referer'];
        const originalOrigin = event.node.req.headers['origin'];

        if (originalReferer) {
          // Rewrite referer to appear as if coming from Riven frontend directly
          event.node.req.headers['referer'] = 'http://localhost:3000/';
          console.log('[Riven API] Rewriting Referer:', originalReferer, '->', event.node.req.headers['referer']);
        }

        if (originalOrigin) {
          // Rewrite origin to match Riven's expected origin
          event.node.req.headers['origin'] = 'http://localhost:3000';
          console.log('[Riven API] Rewriting Origin:', originalOrigin, '->', event.node.req.headers['origin']);
        }

        // Fall through to UI service proxy below instead of using apiProxy
      } else {
        // Normal DUMB backend API request
        return new Promise((resolve, reject) => {
          apiProxy(event.node.req, event.node.res, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      }
    }

    // NOTE: All WebSocket handling has been moved to server/plugins/websocket.ts
    // WebSocket upgrades happen at the HTTP server level and never reach this middleware

    // Ignore unrelated requests EXCEPT for navigation to clear cookies
    const isProxyRequest =
      reqUrl.startsWith('/api') ||
      reqUrl.startsWith('/ws') ||
      reqUrl.startsWith('/service/ui/') ||
      reqUrl.startsWith('/ui/');

    if (
      !isProxyRequest &&
      (isNavigation || isHtmlRequest) &&
      cookieService &&
      cookieServiceType &&
      ROOT_NAVIGATION_SERVICES.has(cookieServiceType) &&
      isRootNavigationServicePath(reqPathname)
    ) {
      const target = '/ui/' + cookieService + reqUrl;
      console.log('[Root Navigation Cookie Fallback] Redirecting:', reqUrl, '->', target, 'Service:', cookieService);
      setUiCookie(event.node.res, cookieService);
      if (sessionId) {
        sessionServiceCache.set(sessionId, cookieService);
      }
      event.node.res.statusCode = 307;
      event.node.res.setHeader('Location', target);
      event.node.res.end();
      return;
    }

    // Clear UI service cookie when navigating to non-UI pages (main app pages).
    // Never clear on root service asset paths; some embedded UIs preload them with HTML-like headers.
    if (!isProxyRequest && isDumbMainNavigationPath(reqPathname) && (isNavigation || isHtmlRequest) && cookieService) {
      // User is navigating to a main app page while having a UI service cookie set
      // Clear the cookie to prevent interference
      clearUiCookie(event.node.res);
      console.log('[Cookie Clear] Clearing UI service cookie for main app navigation:', reqUrl);
      if (sessionId) {
        sessionServiceCache.delete(sessionId);
      }
    }

    if (!isProxyRequest) {
      return;
    }

    if (reqUrl.startsWith('/service/ui/') || reqUrl.startsWith('/ui/')) {
      // CRITICAL FIX: Handle broken SvelteKit paths like /ui/_app/...
      // When SvelteKit apps dynamically load assets, they may use incorrect paths
      // If we detect /ui/_app/... and have a riven_frontend cookie, rewrite to correct path
      if (reqUrl.startsWith('/ui/_app/') && cookieService === 'riven_frontend') {
        const correctedUrl = reqUrl.replace('/ui/_app/', '/ui/riven_frontend/_app/');
        console.log('[SvelteKit Fix] Rewriting broken path:', reqUrl, '->', correctedUrl);
        reqUrl = correctedUrl;
        event.node.req.url = correctedUrl;
      }

      // Set cookie BEFORE proxying by calling the middleware
      // We need to wrap the call to ensure cookie is set first
      const serviceFromUrl = getServiceFromRequestUrl(reqUrl);
      const accept = event.node.req.headers.accept || '';
      console.log('[UI Service Request]:', reqUrl.split('?')[0], 'Service:', serviceFromUrl, 'Accept:', accept);
      try { await loadUnknownEmbeddedServiceType(apiUrl, serviceFromUrl); }
      catch { rejectUnknownEmbeddedService(event.node.res); return; }

      prepareChaptarrRequest(event.node.req, ['chaptarr', 'sportarr'].includes(getServiceType(serviceFromUrl)) ? serviceFromUrl : null);
      prepareCleanuparrRequest(event.node.req, getServiceType(serviceFromUrl) === 'cleanuparr' ? serviceFromUrl : null);
      if (getServiceType(serviceFromUrl) === 'cleanuparr') {
        return new Promise((resolve, reject) => {
          uiServiceProxy(event.node.req, event.node.res, error => error ? reject(error) : resolve());
        });
      }

      if (getServiceType(serviceFromUrl) === 'sabnzbd') {
        event.node.res.dumbSabnzbdService = serviceFromUrl;
        prepareInfiniDyskV2Request(event.node.req);
        prepareSiloRequest(event.node.req);
        prepareSabnzbdRequest(event.node.req, serviceFromUrl);
        return new Promise((resolve, reject) => {
          uiServiceProxy(event.node.req, event.node.res, error => error ? reject(error) : resolve());
        });
      }
      prepareSabnzbdRequest(event.node.req);

      if (['infinidysk', 'nzbdav'].includes(getServiceType(serviceFromUrl))) {
        const { inventory, missingRoutingEndpoint } = await loadInfiniDyskUiRouting(apiUrl, serviceFromUrl);
        if (!inventory) {
          event.node.res.statusCode = 503;
          event.node.res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          event.node.res.setHeader('Cache-Control', 'no-store');
          event.node.res.end(missingRoutingEndpoint
            ? 'InfiniDysk UI routing cannot be confirmed. This dashboard requires a compatible DUMB backend with embedded routing support. Update the backend and retry, or use Open in New Tab.'
            : 'InfiniDysk UI routing cannot be confirmed. Retry after the DUMB API is available.');
          return;
        }
        const native = nativeInfiniDyskUi(inventory, serviceFromUrl);
        if (native) {
          if (!native.supported) {
            event.node.res.statusCode = 503;
            event.node.res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            event.node.res.setHeader('Cache-Control', 'no-store');
            event.node.res.end('This InfiniDysk runtime does not have a compatible embedded UI adapter. Use its direct root URL.');
            return;
          }
          event.node.res.dumbInfiniDyskV2Service = native.service;
          prepareInfiniDyskV2Request(event.node.req, native.service);
          return new Promise((resolve, reject) => {
            uiServiceProxy(event.node.req, event.node.res, error => error ? reject(error) : resolve());
          });
        }
      }
      if (isSiloService(serviceFromUrl, getServiceType(serviceFromUrl))) {
        event.node.res.dumbSiloService = serviceFromUrl;
        prepareInfiniDyskV2Request(event.node.req);
        prepareSiloRequest(event.node.req, serviceFromUrl);
        return new Promise((resolve, reject) => {
          uiServiceProxy(event.node.req, event.node.res, error => error ? reject(error) : resolve());
        });
      }
      prepareInfiniDyskV2Request(event.node.req);
      prepareSiloRequest(event.node.req);

      // Add X-Forwarded-Ssl header for Tautulli HTTPS detection
      // If request came via HTTPS (has X-Forwarded-Proto: https), add X-Forwarded-Ssl: on
      const proto = event.node.req.headers['x-forwarded-proto'];
      if (proto === 'https') {
        event.node.req.headers['x-forwarded-ssl'] = 'on';
      }

      if (serviceFromUrl) {
        setUiCookie(event.node.res, serviceFromUrl);
      }

      const reqPath = reqUrl.split('?')[0];
      // NeutArr: force stats loader kick-off for embedded UI if it never triggers
      const neutarrMainPath = '/static/js/new-main.js';
      if (serviceFromUrl && serviceFromUrl.toLowerCase().includes('neutarr') && reqPath.endsWith(neutarrMainPath)) {
        const proxyUrl = `${traefikUrl}${reqUrl.replace(/^\/ui\//, '/service/ui/')}`;
        try {
          const response = await fetch(proxyUrl, {
            method: event.node.req.method,
            headers: {
              ...event.node.req.headers,
              host: new URL(traefikUrl).host,
            },
          });

          if (response.ok) {
            let body = await response.text();
            body += `\n;(function(){\n  if (window.__dumbStatsKickoff) return;\n  window.__dumbStatsKickoff = true;\n  window.addEventListener('load', function(){\n    if (window.neutarrUI && typeof window.neutarrUI.loadMediaStats === 'function') {\n      try { window.neutarrUI.loadMediaStats(); } catch (_) {}\n    }\n  });\n})();\n`;
            event.node.res.statusCode = response.status;
            Object.entries(embeddedServiceWorkerResponseHeaders(Object.fromEntries(response.headers), event.node.req)).forEach(([key, value]) => {
              const lowerKey = key.toLowerCase();
              if (lowerKey !== 'content-length' &&
                  lowerKey !== 'content-encoding' &&
                  lowerKey !== 'transfer-encoding') {
                event.node.res.setHeader(key, value);
              }
            });
            event.node.res.end(body);
            return;
          }
        } catch (err) {
          console.error('[NeutArr Main Patch] Failed to intercept:', err?.message || err);
          // Fall through to normal proxy
        }
      }

      // CRITICAL FIX: For Tautulli, intercept navigation requests to rewrite HTTP redirects to HTTPS
      // This is necessary because Tautulli doesn't respect X-Forwarded-Proto/X-Forwarded-Ssl headers
      const incomingProto = event.node.req.headers['x-forwarded-proto'];
      if (serviceFromUrl === 'tautulli' && incomingProto === 'https' && !reqUrl.includes('.')) {
        // This looks like a navigation request (no file extension)
        const proxyUrl = `${traefikUrl}${reqUrl.replace(/^\/ui\//, '/service/ui/')}`;

        try {
          const response = await fetch(proxyUrl, {
            method: event.node.req.method,
            headers: {
              ...event.node.req.headers,
              host: new URL(traefikUrl).host,
            },
            redirect: 'manual', // Don't follow redirects, we need to rewrite them
          });

          // Check if it's a redirect response
          if (response.status >= 300 && response.status < 400) {
            let location = response.headers.get('location');
            if (location) {
              // Rewrite HTTP to HTTPS and replace internal host with external host
              const urlMatch = location.match(/^https?:\/\/([^/]+)(\/.*)?$/);
              if (urlMatch) {
                const path = urlMatch[2] || '/';
                const externalHost = event.node.req.headers['x-forwarded-host'] || event.node.req.headers['host'];
                location = `https://${externalHost}${path}`;
              }

              event.node.res.statusCode = response.status;
              event.node.res.setHeader('Location', location);
              Object.entries(embeddedServiceWorkerResponseHeaders(Object.fromEntries(response.headers), event.node.req)).forEach(([key, value]) => {
                const lowerKey = key.toLowerCase();
                // Exclude headers that shouldn't be copied for redirect responses
                if (lowerKey !== 'location' &&
                    lowerKey !== 'content-length' &&
                    lowerKey !== 'content-encoding' &&
                    lowerKey !== 'transfer-encoding') {
                  event.node.res.setHeader(key, value);
                }
              });
              event.node.res.end();
              return; // Exit - don't call uiServiceProxy
            }
          }

          // Not a redirect, fall through to normal proxy
        } catch (err) {
          console.error('[Tautulli HTTPS Fix] Failed to intercept redirect:', err.message);
          // Fall through to normal proxy
        }
      }

      // ARR apps: strip /ui/{service} prefix before the SPA boots to avoid initial NotFound route
      // We only do this for HTML navigations; asset/API requests are unaffected.
      const serviceType = getServiceType(serviceFromUrl);
      // Filter before any manual HTML interception so copied fetch headers obey
      // the same cross-service cookie boundary as the normal proxy path.
      stripUiProxyCookies(event.node.req, serviceFromUrl, serviceType);
      const isArrService = serviceType && ARR_API_SERVICES.has(serviceType);
      if (isArrService) {
        const accept = event.node.req.headers.accept || '';
        const method = String(event.node.req.method || 'GET').toUpperCase();
        const isHtmlNavigation = accept.includes('text/html') && (method === 'GET' || method === 'HEAD');
        if (isHtmlNavigation) {
          const proxyUrl = `${traefikUrl}${reqUrl.replace(/^\/ui\//, '/service/ui/')}`;
          const proxyHeaders = {
            ...event.node.req.headers,
            host: new URL(traefikUrl).host,
            'accept-encoding': 'identity',
          };
          delete proxyHeaders['content-length'];
          delete proxyHeaders['if-none-match'];
          delete proxyHeaders['if-modified-since'];

          try {
            const response = await fetch(proxyUrl, {
              method: event.node.req.method,
              headers: proxyHeaders,
              redirect: 'manual',
            });

            if (response.status >= 300 && response.status < 400) {
              const location = response.headers.get('location');
              if (location) {
                const rewritten = rewriteUiLocation(reqUrl, location) || location;
                event.node.res.statusCode = response.status;
                event.node.res.setHeader('Location', rewritten);
                Object.entries(embeddedServiceWorkerResponseHeaders(Object.fromEntries(response.headers), event.node.req)).forEach(([key, value]) => {
                  const lowerKey = key.toLowerCase();
                  if (lowerKey !== 'location' &&
                      lowerKey !== 'content-length' &&
                      lowerKey !== 'content-encoding' &&
                      lowerKey !== 'transfer-encoding') {
                    event.node.res.setHeader(key, rewriteNextAssetReferences(value, serviceFromUrl));
                  }
                });
                if (['chaptarr', 'sportarr'].includes(serviceType)) {
                  const cookies = chaptarrResponseCookies(response.headers.getSetCookie(), serviceFromUrl);
                  event.node.res.removeHeader('set-cookie');
                  if (cookies.length) event.node.res.setHeader('Set-Cookie', cookies);
                }
                event.node.res.end();
                return;
              }
            }

            if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
              let body = await response.text();
              const routerFixScript = `<script>
(function() {
  var path = window.location.pathname;
  if (path.indexOf("/ui/") === 0) {
    var rest = path.slice(4);
    var slashIndex = rest.indexOf("/");
    var newPath = slashIndex === -1 ? "/" : rest.slice(slashIndex);
    if (!newPath.startsWith("/")) newPath = "/" + newPath;
    window.history.replaceState(null, "", newPath + window.location.search + window.location.hash);
  }
})();
</script>`;

              const headMatch = body.match(/<head[^>]*>/i);
              if (headMatch) {
                const headTag = headMatch[0];
                const headEndPos = headMatch.index + headTag.length;
                body = body.substring(0, headEndPos) + routerFixScript + body.substring(headEndPos);
              } else if (/<html[^>]*>/i.test(body)) {
                body = body.replace(/<html[^>]*>/i, (match) => `${match}<head>${routerFixScript}</head>`);
              }

              event.node.res.statusCode = response.status;
              Object.entries(embeddedServiceWorkerResponseHeaders(Object.fromEntries(response.headers), event.node.req)).forEach(([key, value]) => {
                const lowerKey = key.toLowerCase();
                if (lowerKey !== 'content-length' &&
                    lowerKey !== 'content-encoding' &&
                    lowerKey !== 'transfer-encoding' &&
                    lowerKey !== 'content-security-policy' &&
                    lowerKey !== 'content-security-policy-report-only') {
                  event.node.res.setHeader(key, value);
                }
              });
              const responseCookies = ['chaptarr', 'sportarr'].includes(serviceType)
                ? chaptarrResponseCookies(response.headers.getSetCookie(), serviceFromUrl)
                : response.headers.getSetCookie();
              event.node.res.removeHeader('set-cookie');
              if (responseCookies.length) event.node.res.setHeader('Set-Cookie', responseCookies);
              event.node.res.removeHeader('etag');
              event.node.res.removeHeader('last-modified');
              event.node.res.setHeader('Cache-Control', 'no-store');
              event.node.res.setHeader('Referrer-Policy', 'same-origin');
              event.node.res.end(serviceType === 'cleanuparr' ? injectCleanuparrDocument(body, serviceFromUrl) : injectEmbeddedBrowserAdapter(body, serviceFromUrl));
              return;
            }
          } catch (err) {
            console.error('[ARR Router Fix] Failed to intercept:', err?.message || err);
          }
        }
      }

      // All embedded documents need request context. Retain base/router patches
      // only for the SPA families that already require them.
      const isNextRootPathApp = serviceFromUrl && isNextRootPathService(serviceFromUrl, serviceType);
      const needsSpaBase = serviceFromUrl &&
        (isNextRootPathApp || REACT_SPA_SERVICES.has(serviceFromUrl) || SVELTEKIT_SPA_SERVICES.has(serviceFromUrl) ||
         isStaticPathService(serviceFromUrl) || isStaticPathService(serviceType));

      if (serviceFromUrl) {
        const accept = event.node.req.headers.accept || '';
        // Check if this is a manifest or data request (not HTML navigation)
        // React Router uses _manifest paths and __* query parameters
        const urlPath = reqUrl.split('?')[0]; // Path without query string
        const fullUrl = reqUrl; // Full URL with query string
        const isManifestOrDataRequest =
          urlPath.includes('manifest') ||
          urlPath.includes('__') ||  // Paths with __ like __manifestPatches
          fullUrl.includes('__manifest') ||  // Query params like ?__manifestPatches=...
          accept.includes('application/json') ||
          accept === '*/*';  // React Router manifest fetches use Accept: */*
        const method = String(event.node.req.method || 'GET').toUpperCase();
        const isHtmlNavigation = accept.includes('text/html') && !isManifestOrDataRequest && (method === 'GET' || method === 'HEAD');

        // Debug logging for manifest requests
        if (isManifestOrDataRequest) {
          console.log('[SPA] Skipping interception for data request:', reqUrl, 'Accept:', accept);
        }

        if (isHtmlNavigation) {
          console.log('[SPA] Intercepting HTML for:', serviceFromUrl, reqUrl);

          // Proxy the request manually to intercept the response
          const proxyUrl = `${traefikUrl}${reqUrl.replace(/^\/ui\//, '/service/ui/')}`;
          const proxyHeaders = {
            ...event.node.req.headers,
            host: new URL(traefikUrl).host,
            'accept-encoding': 'identity',
          };
          delete proxyHeaders['content-length'];
          delete proxyHeaders['if-none-match'];
          delete proxyHeaders['if-modified-since'];

          try {
            const response = await fetch(proxyUrl, {
              method: event.node.req.method,
              headers: proxyHeaders,
              redirect: 'manual',
            });

            console.log('[SPA] Response status:', response.status, 'Content-Type:', response.headers.get('content-type'));

            if (response.status >= 300 && response.status < 400) {
              const location = response.headers.get('location');
              if (location) {
                const rewritten = rewriteUiLocation(reqUrl, location) || location;
                event.node.res.statusCode = response.status;
                event.node.res.setHeader('Location', rewritten);
                Object.entries(embeddedServiceWorkerResponseHeaders(Object.fromEntries(response.headers), event.node.req)).forEach(([key, value]) => {
                  const lowerKey = key.toLowerCase();
                  if (lowerKey !== 'location' &&
                      lowerKey !== 'content-length' &&
                      lowerKey !== 'content-encoding' &&
                      lowerKey !== 'transfer-encoding') {
                    event.node.res.setHeader(key, value);
                  }
                });
                event.node.res.end();
                return;
              }
            }

            // Only inject base tag if we got HTML (2xx status and HTML content type)
            if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
              let body = await response.text();
              const basePath = getServiceType(serviceFromUrl) === 'kavita'
                ? `/ui/${serviceFromUrl}/kavita/`
                : `/ui/${serviceFromUrl}/`;
              const baseTag = !needsSpaBase || isNextRootPathApp ? '' : `<base href="${basePath}">`;
              if (baseTag) body = body.replace(/<base\b[^>]*>/gi, '');

              // For embedded SPAs, strip /ui/{service} before the client router hydrates.
              // Next apps otherwise render SSR HTML but leave click handlers dead because the client
              // route does not exist at the proxied /ui/{service}/... path.
              const isReactSPA = REACT_SPA_SERVICES.has(serviceFromUrl) ||
                REACT_SPA_SERVICES.has(serviceType) ||
                (isStaticPathService(serviceFromUrl) && /infinidysk|nzbdav/i.test(serviceFromUrl));
              // Audiobookshelf's Nuxt router must see its compiled native base,
              // without the outer dashboard service prefix.
              const needsRouterPrefixStrip = isReactSPA || isNextRootPathApp ||
                serviceFromUrl === 'audiobookshelf' || serviceType === 'audiobookshelf';
              const routerFixScript = needsRouterPrefixStrip ? `<script>
(function() {
  var base = "${basePath.replace(/\/$/,'')}";
  var path = window.location.pathname;
  if (path === base || path.indexOf(base + "/") === 0) {
    var newPath = path.slice(base.length) || '/';
    if (newPath.charAt(0) !== '/') newPath = '/' + newPath;
    var newUrl = newPath + window.location.search + window.location.hash;
    window.history.replaceState(null, '', newUrl);
  }
})();
</script>` : '';

              const storageGuardScript = `<script>
(function() {
  var protectedPrefixes = ['dumb_', 'sidebar.', 'dashboard.', 'metrics.'];
  var protectedExact = ['theme'];
  function shouldProtect(key) {
    key = String(key || '');
    if (protectedExact.indexOf(key) !== -1) return true;
    for (var i = 0; i < protectedPrefixes.length; i += 1) {
      if (key.indexOf(protectedPrefixes[i]) === 0) return true;
    }
    return false;
  }
  try {
    var proto = window.Storage && window.Storage.prototype;
    if (!proto || proto.__dumbEmbeddedGuarded) return;
    var removeItem = proto.removeItem;
    var clear = proto.clear;
    proto.removeItem = function(key) {
      if (shouldProtect(key)) return;
      return removeItem.call(this, key);
    };
    proto.clear = function() {
      var kept = [];
      for (var i = 0; i < this.length; i += 1) {
        var key = this.key(i);
        if (shouldProtect(key)) kept.push([key, this.getItem(key)]);
      }
      clear.call(this);
      for (var j = 0; j < kept.length; j += 1) {
        try { this.setItem(kept[j][0], kept[j][1]); } catch (_) {}
      }
    };
    try { Object.defineProperty(proto, '__dumbEmbeddedGuarded', { value: true }); } catch (_) {}
  } catch (_) {}
})();
</script>`;

              console.log('[SPA] Injecting base tag:', baseTag, 'Router prefix strip:', needsRouterPrefixStrip);
              console.log('[SPA] Original HTML length:', body.length);

              // Inject base tag, storage guard, and router fix script right after <head> opening tag
              const injection = baseTag + storageGuardScript + routerFixScript;
              const headMatch = body.match(/<head[^>]*>/i);
              if (headMatch) {
                const headTag = headMatch[0];
                const headEndPos = headMatch.index + headTag.length;
                body = body.substring(0, headEndPos) + injection + body.substring(headEndPos);
                console.log('[SPA] Injected tags after <head>');
              } else if (/<html[^>]*>/i.test(body)) {
                body = body.replace(/<html[^>]*>/i, (match) => `${match}<head>${injection}</head>`);
                console.log('[SPA] Injected tags in new <head>');
              } else {
                console.log('[SPA] Could not find <head> or <html> tag');
              }

              console.log('[SPA] Modified HTML length:', body.length);
              console.log('[SPA] First 200 chars of modified HTML:', body.substring(0, 200));

              event.node.res.statusCode = response.status;
              Object.entries(embeddedServiceWorkerResponseHeaders(Object.fromEntries(response.headers), event.node.req)).forEach(([key, value]) => {
                const lowerKey = key.toLowerCase();
                // Exclude content-length, content-encoding, and transfer-encoding
                // because we're sending uncompressed modified HTML
                if (lowerKey !== 'content-length' &&
                    lowerKey !== 'content-encoding' &&
                    lowerKey !== 'transfer-encoding') {
                  event.node.res.setHeader(key, rewriteNextAssetReferences(value, serviceFromUrl));
                }
              });
              const responseCookies = serviceType === 'cleanuparr' ? [] : response.headers.getSetCookie();
              if (responseCookies.length) event.node.res.setHeader('Set-Cookie', responseCookies);
              event.node.res.removeHeader('etag');
              event.node.res.removeHeader('last-modified');
              event.node.res.setHeader('Cache-Control', 'no-store');
              event.node.res.setHeader('Referrer-Policy', 'same-origin');
              event.node.res.end(serviceType === 'cleanuparr' ? injectCleanuparrDocument(body, serviceFromUrl) : injectEmbeddedBrowserAdapter(body, serviceFromUrl));
              console.log('[SPA] Response sent and handler exiting, body length:', body.length);
              return; // Exit the handler - don't call uiServiceProxy
            } else {
              console.log('[SPA] Not HTML or non-OK status, falling through to normal proxy');
              // Fall through to normal proxy
            }
          } catch (err) {
            console.error('[SPA] Failed to intercept:', err);
            // Fall through to normal proxy
          }
        }
      }

      if (serviceFromUrl && isNextRootPathApp && reqUrl.includes('/_next/')) {
        const assetPath = reqUrl.replace(new RegExp(`^/ui/${serviceFromUrl}`), '');
        const candidates = [
          `${traefikUrl}/service/ui/${serviceFromUrl}${assetPath}`,
          `http://127.0.0.1:3004${assetPath}`,
        ];
        for (const assetUrl of candidates) {
          try {
            const response = await fetch(assetUrl, {
              method: event.node.req.method,
              headers: {
                ...event.node.req.headers,
                host: new URL(assetUrl).host,
              },
              redirect: 'manual',
            });
            if (response.ok) {
              event.node.res.statusCode = response.status;
              Object.entries(embeddedServiceWorkerResponseHeaders(Object.fromEntries(response.headers), event.node.req)).forEach(([key, value]) => {
                const lowerKey = key.toLowerCase();
                if (lowerKey !== 'content-length' &&
                    lowerKey !== 'content-encoding' &&
                    lowerKey !== 'transfer-encoding') {
                  event.node.res.setHeader(key, rewriteNextAssetReferences(value, serviceFromUrl));
                }
              });
              const buffer = Buffer.from(await response.arrayBuffer());
              event.node.res.end(buffer);
              return;
            }
          } catch (err) {
            console.error('[TPA Asset Fallback] Failed:', assetUrl, err?.message || err);
          }
        }
      }

      // Call the proxy middleware and wait for it to complete
      return new Promise((resolve, reject) => {
        const callback = (err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        };

        try {
          // The HTTP proxy mutates req.url while rewriting /ui to the
          // upstream /service/ui route. Keep the browser namespace for scopes.
          event.node.res.dumbEmbeddedResponseContext = serviceWorkerRequestContext(event.node.req);
          uiServiceProxy(event.node.req, event.node.res, callback);
        } catch (err) {
          console.error('[Proxy invocation error]:', err);
          reject(err);
        }
      });
    }

  } catch (error) {
    console.error('[Proxy Middleware Error]:', error);
    throw error;
  }
});
