import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

interface User {
  id: string;
  email_address?: string;
  mobile_number?: string;
  first_name?: string;
  last_name?: string;
  is_email_verified?: boolean;
}

interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number;
}

export interface AdminUser {
  id: number | string;
  name: string;
  email?: string;
  username: string;
  role: 'owner' | 'staff';
  permission: 'all' | 'view_only' | 'view_edit';
  store_id?: number | string | null;
  store_key?: string | null;
  store_name?: string | null;
  store_gstin?: string | null;
  estimate_shop_name?: string | null;
  estimate_address?: string | null;
  token?: string;
}

interface AuthState {
  user: User | null;
  session: Session | null;
  isAuthenticated: boolean;
  
  adminUser: AdminUser | null;
  adminToken: string | null;
  isAdminAuthenticated: boolean;
  _hasHydrated: boolean;
  setHasHydrated: (state: boolean) => void;

  login: (session: Session, user: User) => void;
  logout: () => void;
  adminLogin: (adminUser: AdminUser, token?: string) => void;
  adminLogout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      session: null,
      isAuthenticated: false,
      adminUser: null,
      adminToken: null,
      isAdminAuthenticated: false,
      _hasHydrated: false,
      setHasHydrated: (val: boolean) => set({ _hasHydrated: val }),

      login: (session, user) => set({ session, user, isAuthenticated: true }),
      logout: () => set({ session: null, user: null, isAuthenticated: false }),
      adminLogin: (adminUser, token) => {
        const resolvedToken = token || adminUser.token || null;
        try {
          if (typeof window !== 'undefined') {
            localStorage.setItem('bullionkart-admin-user', JSON.stringify(adminUser));
            if (resolvedToken) {
              localStorage.setItem('bullionkart-admin-token', resolvedToken);
            }
            if (adminUser?.store_key) {
              localStorage.setItem('zaviq_last_store_id', String(adminUser.store_key).trim().toUpperCase());
            }
          }
        } catch (e) {}
        set({ 
          adminUser, 
          adminToken: resolvedToken, 
          isAdminAuthenticated: true 
        });
      },
      adminLogout: () => {
        try {
          if (typeof window !== 'undefined') {
            document.cookie = 'staff_token=; Max-Age=0; path=/;';
            localStorage.removeItem('bullionkart-auth-storage');
            localStorage.removeItem('bullionkart-admin-user');
            localStorage.removeItem('bullionkart-admin-token');
            sessionStorage.clear();

            // Notify backend to clear server-side session/cookie
            const { useAdminDataStore } = require('./adminDataStore');
            useAdminDataStore.getState().resetAllDataCache();
            const { useConfigStore } = require('./configStore');
            const apiBase = useConfigStore.getState().apiBaseUrl || 'http://127.0.0.1:1947/api';
            fetch(`${apiBase}/admin_panel/auth/logout/`, {
              method: 'POST',
              credentials: 'include',
            }).catch(() => {});
          }
        } catch (e) {}
        set({ adminUser: null, adminToken: null, isAdminAuthenticated: false });
      },
    }),
    {
      name: 'bullionkart-auth-storage',
      storage: createJSONStorage(() => localStorage),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);
