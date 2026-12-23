import { createProxyMiddleware } from 'http-proxy-middleware';
import {
  isDumbWebSocketPath,
  isNzbDavWebSocketPath,
  NZBDAV_SERVICES,
} from '../utils/embeddedServiceRoutes.js';
import { stripUiProxyCookies } from '../utils/proxyCookies.js';
import { resolveTraefikTarget } from '../utils/traefikTarget.js';
import { contextualizeEmbeddedRequest } from '../utils/embeddedRequestContext.js';
import { prepareInfiniDyskV2Request } from '../utils/infinidyskV2Embedded.js';
import { isSiloService, lookupSiloServiceType, prepareSiloRequest } from '../utils/siloEmbedded.js';
import { prepareSabnzbdRequest } from '../utils/sabnzbdEmbedded.js';
import { prepareChaptarrRequest } from '../utils/chaptarrEmbedded.js';
import { prepareCleanuparrRequest, lookupCleanuparrServiceType } from '../utils/cleanuparrEmbedded.js';

const redactWebSocketUrl = (value: string): string => value.replace(/([?&](?:token|apikey|api_key|access_token)=)[^&#]*/gi, '$1[REDACTED]');

// Helper to extract cookie value
const getCookieValue = (req: any, cookieName: string): string | null => {
  const cookie = req?.headers?.cookie;
  if (!cookie) return null;
  const entries = cookie.split(';');
  for (const entry of entries) {
    const [rawKey, rawValue] = entry.split('=');
    if (!rawKey) continue;
    const key = rawKey.trim();
    if (key !== cookieName) continue;
    let decoded: string;
    try {
      decoded = decodeURIComponent((rawValue || '').trim());
    } catch {
      return null;
    }
    return decoded.toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_') || null;
  }
  return null;
};

export default defineNitroPlugin(async (nitroApp) => {
  const apiUrl = process.env.DMB_API_URL || process.env.DUMB_API_URL || 'http://localhost:8000';
  const traefikUrl = resolveTraefikTarget({ apiUrl });

  const UI_SERVICE_COOKIE = 'dumb_ui_service';
  const WEB_UI_SERVICES = new Set(['emby', 'jellyfin']);
  const ARR_API_SERVICES = new Set(['radarr', 'sonarr', 'lidarr', 'sportarr', 'whisparr', 'prowlarr', 'chaptarr']);

  // Load service name to config_key mapping
  // Note: This runs at server startup before any auth context is available
  // If auth is enabled, this will fail with 401, but we'll fall back to default logic
  let serviceTypeMap: Record<string, string> = {};
  try {
    const response = await fetch(`${apiUrl}/config/service-ui-map`);
    const contentType = response.headers.get('content-type') || '';
    if (response.ok && contentType.includes('application/json')) {
      serviceTypeMap = await response.json();
      console.log('[WebSocket Plugin] Service type map loaded:', serviceTypeMap);
    } else if (response.ok) {
      console.warn('[WebSocket Plugin] Expected JSON but received', contentType || 'unknown content type', 'from service-ui-map; using fallback logic');
    } else if (response.status === 401) {
      console.log('[WebSocket Plugin] Auth required for service-ui-map, using fallback logic');
    } else {
      console.warn('[WebSocket Plugin] Failed to load service type map (status:', response.status, '), using fallback logic');
    }
  } catch (error: any) {
    console.warn('[WebSocket Plugin] Error loading service type map:', error.message);
  }

  const normalizeServiceName = (value: string | null): string | null => {
    if (!value) return null;
    return String(value).toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_');
  };

  // Helper to get the service type (config_key) from a service name
  const getServiceType = (serviceName: string | null): string | null => {
    if (!serviceName) return null;
    const normalized = normalizeServiceName(serviceName);
    // Direct lookup
    if (normalized && serviceTypeMap[normalized]) {
      return serviceTypeMap[normalized];
    }
    if (serviceTypeMap[serviceName]) {
      return serviceTypeMap[serviceName];
    }
    if (['silo', 'silo_server'].includes(normalized || '')) return 'silo';
    if (/^cleanuparr(?:_|$)/.test(normalized || '')) return 'cleanuparr';
    // Fallback: check if the service name itself is a known type
    if (
      normalized &&
      (ARR_API_SERVICES.has(normalized) ||
        WEB_UI_SERVICES.has(normalized) ||
        NZBDAV_SERVICES.has(normalized))
    ) {
      return normalized;
    }
    // Fallback: handle names like "prowlarr_indexer" or "sonarr_main"
    if (normalized) {
      for (const arrService of ARR_API_SERVICES) {
        if (normalized.includes(arrService)) {
          return arrService;
        }
      }
    }
    return null;
  };

  // Create WebSocket proxy for DUMB's own endpoints
  const dumbWsProxy = createProxyMiddleware({
    target: apiUrl,
    changeOrigin: true,
    ws: true,
  });

  // Create WebSocket proxy for UI services via Traefik
  const uiWsProxy = createProxyMiddleware({
    target: traefikUrl,
    changeOrigin: false,
    ws: true,
    pathRewrite: (path: string) => path.replace(/^\/ui\//, '/service/ui/'),
  });

  // Hook into the Node.js server's upgrade event
  nitroApp.hooks.hook('request', (event) => {
    const server = (event.node.req.socket as any)?.server;

    if (server && !(server as any).__wsHandlerAttached) {
      console.log('[WebSocket Plugin] Attaching upgrade handler to server');
      (server as any).__wsHandlerAttached = true;

      server.on('upgrade', async (req: any, socket: any, head: any) => {
        // SABnzbd has no native WebSocket transport. Its root-scoped private
        // login cookies must never enter another service's handshake.
        prepareSabnzbdRequest(req);
        prepareInfiniDyskV2Request(req);
        const context = contextualizeEmbeddedRequest(req);
        delete req.headers['x-dumb-ui-service'];
        if (context) req.url = context.path;
        const url = req.url || '';
        // If url has token, anonymize it in the log output
        const logUrl = redactWebSocketUrl(url);
        console.log('[WebSocket Upgrade] URL:', logUrl);

        // Handle DUMB's registered WebSocket endpoints first without claiming
        // InfiniDysk's root /ws endpoint.
        if (isDumbWebSocketPath(url)) {
          prepareChaptarrRequest(req);
          prepareSiloRequest(req);
          console.log('[DUMB WebSocket] Routing to DUMB API:', logUrl);
          (dumbWsProxy as any).upgrade(req, socket, head);
          return;
        }

        // Handle UI service WebSockets that already have /ui/ prefix
        if (url.startsWith('/ui/')) {
          const serviceFromUrl = url.match(/^\/ui\/([^/?]+)/)?.[1] || null;
          if (serviceFromUrl && !getServiceType(serviceFromUrl)) {
            try {
              if (await lookupSiloServiceType(apiUrl, serviceFromUrl, fetch) === 'silo') serviceTypeMap[serviceFromUrl] = 'silo';
              else if (await lookupCleanuparrServiceType(apiUrl, serviceFromUrl, fetch) === 'cleanuparr') serviceTypeMap[serviceFromUrl] = 'cleanuparr';
            } catch { socket.destroy(); return; }
          }
          prepareChaptarrRequest(req, ['chaptarr', 'sportarr'].includes(getServiceType(serviceFromUrl)) ? serviceFromUrl : null);
          prepareCleanuparrRequest(req, getServiceType(serviceFromUrl) === 'cleanuparr' ? serviceFromUrl : null);
          stripUiProxyCookies(req, serviceFromUrl, getServiceType(serviceFromUrl));
          prepareSiloRequest(req, isSiloService(serviceFromUrl, getServiceType(serviceFromUrl)) ? serviceFromUrl : null);
          console.log('[UI WebSocket] Routing to Traefik:', logUrl);
          (uiWsProxy as any).upgrade(req, socket, head);
          return;
        }

        // Handle service WebSocket paths that need /ui/ prefix based on cookie
        // Examples: /socket (Jellyfin), /embywebsocket (Emby), /signalr (Servarr)
        const cookieService = getCookieValue(req, UI_SERVICE_COOKIE);
        const cookieServiceType = getServiceType(cookieService);
        console.log('[WebSocket] Cookie service:', cookieService, 'Type:', cookieServiceType, 'URL:', logUrl);

        if (cookieService) {
          // Check if this is a service-specific WebSocket path
          let shouldRoute = false;

          // Jellyfin uses /socket
          if (url.startsWith('/socket') && cookieServiceType && WEB_UI_SERVICES.has(cookieServiceType)) {
            shouldRoute = true;
          }
          // Emby uses /embywebsocket
          else if (cookieServiceType && url.startsWith(`/${cookieServiceType}websocket`)) {
            shouldRoute = true;
          }
          // Servarr apps use /signalr
          else if (url.startsWith('/signalr') && cookieServiceType && ARR_API_SERVICES.has(cookieServiceType)) {
            shouldRoute = true;
          }
          // Current InfiniDysk connects at /ws; retain / for older builds.
          else if (
            isNzbDavWebSocketPath(url) &&
            (
              ['infinidysk', 'nzbdav'].includes(cookieServiceType)
              || (cookieService && /infinidysk|nzbdav/i.test(cookieService))
            )
          ) {
            shouldRoute = true;
          }

          if (shouldRoute) {
            // Rewrite the URL to include /ui/{service} prefix
            req.url = `/ui/${cookieService}${url}`;
            console.log('[Service WebSocket] Rewriting:', logUrl, '->', redactWebSocketUrl(req.url), 'Service:', cookieService, 'Type:', cookieServiceType);
            prepareChaptarrRequest(req, ['chaptarr', 'sportarr'].includes(cookieServiceType) ? cookieService : null);
            stripUiProxyCookies(req, cookieService, cookieServiceType);
            (uiWsProxy as any).upgrade(req, socket, head);
            return;
          }
        }

        // If we get here, it's an unknown WebSocket path
        console.log('[WebSocket] Unknown path, destroying socket:', url);
        socket.destroy();
      });
    }
  });
});
