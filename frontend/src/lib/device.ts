// Utility to resolve and cache the client Device UUID on Web
import { APP_VERSION } from '@/config/version';

let cachedDeviceUuid: string = '';

export async function resolveDeviceUuid(): Promise<string> {
  if (cachedDeviceUuid) return cachedDeviceUuid;

  // Persist and reuse localStorage UUID
  if (typeof window !== 'undefined') {
    try {
      const existing = localStorage.getItem('sz_client_device_uuid');
      if (existing && existing.length >= 8) {
        cachedDeviceUuid = existing.trim().toLowerCase();
        return cachedDeviceUuid;
      }
      // Generate a new stable UUID
      const newUuid = 'dev-' + Math.random().toString(36).substring(2, 10) + Math.random().toString(36).substring(2, 10);
      localStorage.setItem('sz_client_device_uuid', newUuid);
      cachedDeviceUuid = newUuid;
      return cachedDeviceUuid;
    } catch {}
  }

  return 'dev-generic';
}

export function getCachedDeviceUuidSync(): string {
  if (cachedDeviceUuid) return cachedDeviceUuid;
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('sz_client_device_uuid');
      if (stored) return stored.trim().toLowerCase();
    } catch {}
  }
  return '';
}

let _interceptorInstalled = false;

export function installGlobalDeviceSecurityInterceptor() {
  if (typeof window === 'undefined' || _interceptorInstalled) return;
  _interceptorInstalled = true;

  const originalFetch = window.fetch;

  window.fetch = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const urlStr = typeof input === 'string' 
      ? input 
      : (input instanceof URL ? input.toString() : (input as Request).url || '');

    // Check if request is targeting backend
    const isApiRequest = urlStr.includes('/api/') || 
                         urlStr.includes('/admin_panel/') || 
                         urlStr.includes('/rates/') || 
                         urlStr.includes('/products/') || 
                         urlStr.includes('/diamond-products/') || 
                         urlStr.includes('1947') || 
                         urlStr.includes('bullionkart.com');

    if (isApiRequest) {
      let uuid = getCachedDeviceUuidSync();
      if (!uuid) {
        uuid = await resolveDeviceUuid();
      }

      const existingHeaders = init?.headers;
      let newHeaders: Record<string, string> = {};

      if (existingHeaders instanceof Headers) {
        existingHeaders.forEach((v, k) => { newHeaders[k] = v; });
      } else if (Array.isArray(existingHeaders)) {
        existingHeaders.forEach(([k, v]) => { newHeaders[k] = v; });
      } else if (existingHeaders) {
        newHeaders = { ...existingHeaders as Record<string, string> };
      }

      if (!newHeaders['X-Device-UUID'] && !newHeaders['x-device-uuid'] && uuid) {
        newHeaders['X-Device-UUID'] = uuid;
      }
      if (!newHeaders['X-App-Version'] && !newHeaders['x-app-version']) {
        newHeaders['X-App-Version'] = APP_VERSION;
      }

      init = {
        ...init,
        headers: newHeaders,
      };
    }

    const response = await originalFetch.call(window, input, init);

    // Global interception for 426 Update Required or VERSION_MISMATCH
    if ((response.status === 426 || response.status === 400 || response.status === 403) && isApiRequest) {
      try {
        const cloned = response.clone();
        const data = await cloned.json();
        if (data.code === 'VERSION_MISMATCH' || data.error === 'Update Required') {
          const { useAdminDataStore } = await import('@/store/adminDataStore');
          useAdminDataStore.getState().setVersionMismatch(true, data.server_version, data.min_app_version);
          return response;
        }
        if (response.status === 403 && (data.code === 'DEVICE_NOT_ALLOWED' || data.error === 'Access Denied')) {
          const { useAdminDataStore } = await import('@/store/adminDataStore');
          const { useAuthStore } = await import('@/store/authStore');
          const uuid = getCachedDeviceUuidSync() || (await resolveDeviceUuid());
          useAdminDataStore.getState().setIsAccessDenied(true, uuid);
          useAuthStore.getState().adminLogout();
        }
      } catch {}
    }

    return response;
  };
}
