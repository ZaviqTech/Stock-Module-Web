'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { useConfigStore } from '@/store/configStore';
import { useAdminDataStore } from '@/store/adminDataStore';
import { resolveDeviceUuid } from '@/lib/device';
import { ShieldAlert, Loader2, KeyRound, ShieldCheck, ArrowRight } from 'lucide-react';
import { APP_VERSION } from '@/config/version';

const AUTH_URL = (process.env.NEXT_PUBLIC_AUTH_URL || 'http://localhost:3001').replace(/\/+$/, '');
const LAST_STORE_KEY_STORAGE = 'zaviq_last_store_id';

export default function AdminLoginForm() {
  const router = useRouter();

  const [loginTab, setLoginTab] = useState<'owner' | 'staff'>('owner');
  const [storeKey, setStoreKey] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);
  const adminLogin = useAuthStore((state) => state.adminLogin);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const savedStoreKey = localStorage.getItem(LAST_STORE_KEY_STORAGE);
      if (savedStoreKey) setStoreKey(savedStoreKey);
    } catch {}
    const ssoErr = sessionStorage.getItem('zaviq_sso_error');
    if (ssoErr) {
      setError(ssoErr);
      sessionStorage.removeItem('zaviq_sso_error');
    }
    const onSsoErr = (ev: Event) => {
      const msg = (ev as CustomEvent<string>).detail;
      if (msg) setError(msg);
      sessionStorage.removeItem('zaviq_sso_error');
    };
    window.addEventListener('zaviq-sso-error', onSsoErr);
    return () => window.removeEventListener('zaviq-sso-error', onSsoErr);
  }, []);

  const handleZavIQAuthLogin = () => {
    if (typeof window === 'undefined') return;
    const returnTo = `${window.location.origin}${window.location.pathname}`;
    window.location.href = `${AUTH_URL}/login?redirect=${encodeURIComponent(returnTo)}`;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = storeKey.trim().toUpperCase();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = password.trim();

    if (!cleanKey || !cleanEmail || !cleanPass) {
      setError('Please enter Store ID, email, and password.');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const uuid = await resolveDeviceUuid();
      const res = await fetch(`${apiBaseUrl}/admin_panel/auth/login/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-UUID': uuid,
          'X-App-Version': APP_VERSION,
        },
        credentials: 'include',
        body: JSON.stringify({
          store_key: cleanKey,
          email: cleanEmail,
          password: cleanPass,
        }),
      });

      if (res.status === 426) {
        const json = await res.json().catch(() => ({}));
        useAdminDataStore.getState().setVersionMismatch(true, json.server_version, json.min_app_version);
        setIsLoading(false);
        return;
      }

      const json = await res.json().catch(() => ({}));
      const payload = json.data !== undefined ? json.data : json;
      const user = payload.user || json.user;
      const token = payload.token || json.token;

      if (res.ok && (json.success || payload.success) && user && token) {
        try {
          localStorage.setItem(LAST_STORE_KEY_STORAGE, cleanKey);
        } catch {}
        adminLogin(user, token);
        router.push('/products');
      } else {
        setError(payload.error || json.error || 'Invalid Store ID, email, or password.');
      }
    } catch {
      setError('Unable to reach server. Please ensure the backend is running.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-md p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-xl p-6 space-y-4 animate-fadeIn">
        <div className="text-center space-y-1">
          <h2 className="text-lg font-bold text-slate-900">Sign In to Stock Module</h2>
          <p className="text-xs text-slate-500">
            Choose Owner Login (ZavIQ Auth) or Staff Login.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setLoginTab('owner');
              setError(null);
            }}
            className={`py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              loginTab === 'owner'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Owner Login
          </button>
          <button
            type="button"
            onClick={() => {
              setLoginTab('staff');
              setError(null);
            }}
            className={`py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              loginTab === 'staff'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Staff Login
          </button>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 space-y-2">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            {/not enabled|access/i.test(error) && (
              <a
                href={AUTH_URL}
                className="inline-flex items-center gap-1 font-bold text-[#2563eb] hover:underline"
              >
                <span>Go to ZavIQ Products</span>
                <ArrowRight className="w-3 h-3" />
              </a>
            )}
          </div>
        )}

        {loginTab === 'owner' ? (
          <div className="space-y-3 pt-1">
            <p className="text-xs text-slate-500 text-center">
              Sign in with your ZavIQ Owner account to manage inventory and staff.
            </p>
            <button
              type="button"
              onClick={handleZavIQAuthLogin}
              className="w-full py-2.5 px-4 bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-bold text-xs rounded-xl shadow-sm transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Sign in with ZavIQ Auth</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <form onSubmit={handleLogin} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Store ID
              </label>
              <div className="relative">
                <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  required
                  type="text"
                  placeholder="ZAV-XXXXXX"
                  value={storeKey}
                  onChange={(e) => setStoreKey(e.target.value.toUpperCase())}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-8 pr-3 py-2 text-xs font-mono font-semibold text-slate-900 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all uppercase"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Staff Email
              </label>
              <input
                required
                type="email"
                autoComplete="email"
                placeholder="staff@store.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Password
              </label>
              <input
                required
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-1 py-2.5 px-4 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl shadow-md transition-all active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                  <span>Signing in...</span>
                </>
              ) : (
                <span>Sign In as Staff</span>
              )}
            </button>
          </form>
        )}

        <div className="pt-2 border-t border-slate-100 flex items-center justify-center">
          <span className="text-[11px] font-mono text-slate-400 font-medium">Stock Manager v{APP_VERSION}</span>
        </div>
      </div>
    </div>
  );
}
