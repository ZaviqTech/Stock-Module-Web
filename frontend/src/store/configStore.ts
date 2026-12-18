import { create } from 'zustand';

// Target endpoints
export const ENV_API_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || '').trim().replace(/\/+$/, '');
export const TUNNEL_URL = ENV_API_URL || 'https://homestockmodule.bullionkart.com/api';
export const LOCAL_URL = ENV_API_URL || 'http://127.0.0.1:1947/api';

/**
 * ------------------------------------------------------------------
 * BACKEND OPERATION MODE (TRUE = Localhost, FALSE = Cloudflare):
 * ------------------------------------------------------------------
 * - true  : Operate directly on Localhost (http://127.0.0.1:1947/api)
 * - false : Operate via Cloudflare Tunnel (https://homestockmodule.bullionkart.com/api)
 */
export const USE_LOCALHOST: boolean = true;

/**
 * Resolve the API base URL:
 * - When USE_LOCALHOST is true  -> Localhost (http://127.0.0.1:1947/api)
 * - When USE_LOCALHOST is false -> Cloudflare Tunnel (https://homestockmodule.bullionkart.com/api)
 */
export const resolveApiBaseUrl = (): string => {
  if (typeof window === 'undefined') {
    return USE_LOCALHOST ? LOCAL_URL : TUNNEL_URL;
  }

  // Check for local storage override flag if toggled in UI
  try {
    const savedMode = localStorage.getItem('bullionkart_use_localhost');
    if (savedMode !== null) {
      return savedMode === 'true' ? LOCAL_URL : TUNNEL_URL;
    }
    const override = localStorage.getItem('bullionkart_api_override');
    if (override && override.trim()) return override.trim();
  } catch (e) {}

  return USE_LOCALHOST ? LOCAL_URL : TUNNEL_URL;
};

export const serverUrl = typeof window !== 'undefined' ? resolveApiBaseUrl() : (USE_LOCALHOST ? LOCAL_URL : TUNNEL_URL);
export const SERVER_URL = serverUrl;
export const DEFAULT_API_URL = serverUrl;

interface ConfigState {
  apiBaseUrl: string;
  serverUrl: string;
  useLocalhost: boolean;
  hasCustomUrl: boolean;
  setUseLocalhost: (useLocal: boolean) => void;
  setApiBaseUrl: (url: string) => void;
}

export const useConfigStore = create<ConfigState>()((set) => {
  const initialUrl = resolveApiBaseUrl();
  const initialUseLocal = initialUrl.includes('127.0.0.1') || initialUrl.includes('localhost');
  return {
    apiBaseUrl: initialUrl,
    serverUrl: initialUrl,
    useLocalhost: initialUseLocal,
    hasCustomUrl: false,
    setUseLocalhost: (useLocal: boolean) => {
      try {
        localStorage.setItem('bullionkart_use_localhost', useLocal ? 'true' : 'false');
      } catch (e) {}
      const targetUrl = useLocal ? LOCAL_URL : TUNNEL_URL;
      set({ apiBaseUrl: targetUrl, serverUrl: targetUrl, useLocalhost: useLocal });
    },
    setApiBaseUrl: (url: string) => {
      const finalUrl = url || resolveApiBaseUrl();
      const isLocal = finalUrl.includes('127.0.0.1') || finalUrl.includes('localhost');
      set({ apiBaseUrl: finalUrl, serverUrl: finalUrl, useLocalhost: isLocal, hasCustomUrl: true });
    },
  };
});
