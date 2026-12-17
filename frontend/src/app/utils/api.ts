import toast from 'react-hot-toast';
import { useAuthStore } from '@/store/authStore';
import { useAdminDataStore } from '@/store/adminDataStore';
import { resolveDeviceUuid } from '@/lib/device';

export const adminFetch = async (url: string | URL | Request, options?: RequestInit): Promise<Response> => {
  const adminState = useAuthStore.getState();
  const adminUser = adminState.adminUser;
  const adminToken = adminState.adminToken || adminUser?.token;
  const adminId = adminUser?.id;

  const deviceUuid = await resolveDeviceUuid();

  const existingHeaders = options?.headers
    ? (options.headers instanceof Headers 
        ? Object.fromEntries(options.headers.entries()) 
        : Array.isArray(options.headers) 
          ? Object.fromEntries(options.headers) 
          : options.headers)
    : {};

  const mergedHeaders: Record<string, string> = {
    'X-Device-UUID': deviceUuid,
    ...(adminToken ? { 
      'Authorization': `Bearer ${adminToken}` 
    } : (adminId ? { 
      'Authorization': `Bearer ${adminId}` 
    } : {})),
    ...(adminId ? { 
      'X-Admin-Id': String(adminId) 
    } : {}),
    ...(existingHeaders as Record<string, string>),
  };

  const mergedOptions: RequestInit = {
    credentials: 'include' as RequestCredentials,
    ...options,
    headers: mergedHeaders,
  };

  try {
    const res = await fetch(url, mergedOptions);

    // If server returned 502 Bad Gateway or 503 Service Unavailable, mark server disconnected
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      useAdminDataStore.getState().setServerConnected(false, `Server gateway error (${res.status})`);
    } else {
      // Successful network connection to backend
      useAdminDataStore.getState().setServerConnected(true, '');
    }

    // If unauthorized or device not allowed
    if (res.status === 403 || res.status === 401) {
      try {
        const clonedRes = res.clone();
        const _resData = await clonedRes.json();
        const data = _resData.success !== undefined ? (_resData.data !== undefined && _resData.data !== null ? _resData.data : _resData.message) : _resData;

        // Check for device access denied
        if (_resData.code === 'DEVICE_NOT_ALLOWED' || _resData.error === 'Access Denied' || data?.code === 'DEVICE_NOT_ALLOWED') {
          useAdminDataStore.getState().setIsAccessDenied(true, deviceUuid);
          useAuthStore.getState().adminLogout();
          return res;
        }

        if (data?.detail === 'Authentication credentials were not provided.' || data?.detail === 'No such admin user' || data?.error === 'Invalid credentials') {
          toast.error('Session expired or account invalid. Please log in again.');
          useAuthStore.getState().adminLogout();
        }
      } catch (e) {
        // Ignored if response is not JSON
      }
    }

    return res;
  } catch (err: any) {
    // Catch connection refused, network failure, offline
    useAdminDataStore.getState().setServerConnected(false, err?.message || 'Could not connect to server');
    throw err;
  }
};
