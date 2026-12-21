'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useAdminDataStore } from '@/store/adminDataStore';
import { useAuthStore } from '@/store/authStore';
import AdminLoginForm from '@/app/components/AdminLoginForm';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { 
  Menu, 
  X, 
  Package, 
  Plus, 
  Layers, 
  Sparkles, 
  Tag, 
  Pin, 
  PanelLeftClose, 
  RefreshCw,
  Boxes, 
  ShieldCheck, 
  ShieldAlert, 
  LogOut, 
  UserCheck, 
  Settings as SettingsIcon,
  Smartphone,
  Download,
  ServerOff,
  Server,
  Database,
  Bot,
  Activity,
  CheckCircle2,
  Terminal,
  WifiOff,
  Camera,
  Receipt,
  TrendingUp,
  Gem,
  Printer,
  Copy,
  ArrowUpCircle,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { useConfigStore } from '@/store/configStore';
import VisualSearchModal from '@/modals/VisualSearchModal';
import RateModal from '@/modals/RateModal';
import { adminFetch } from '@/app/utils/api';
import { APP_VERSION, isAppVersionCompatible } from '@/config/version';
import { resolveDeviceUuid, installGlobalDeviceSecurityInterceptor } from '@/lib/device';
import toast from 'react-hot-toast';

if (typeof window !== 'undefined') {
  installGlobalDeviceSecurityInterceptor();
}

export default function ClientLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [isHandlingSso, setIsHandlingSso] = useState(false);
  const ssoHandledRef = React.useRef(false);
  const [isSidebarPinned, setIsSidebarPinned] = useState(true);
  const [isSidebarHovered, setIsSidebarHovered] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isVisualSearchOpen, setIsVisualSearchOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [manualMobileBypass, setManualMobileBypass] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const pathname = usePathname();

  const isExpanded = isSidebarPinned || isSidebarHovered;

  const adminUser = useAuthStore((state) => state.adminUser);
  const isAdminAuthenticated = useAuthStore((state) => state.isAdminAuthenticated);
  const adminLogout = useAuthStore((state) => state.adminLogout);

  const operation = useAdminDataStore((state) => state.operation);
  const isSavingProduct = useAdminDataStore((state) => state.isSavingProduct);
  const isUpdatingProduct = useAdminDataStore((state) => state.isUpdatingProduct);
  const isProductsLoading = useAdminDataStore((state) => state.isProductsLoading);
  const isProductsRefreshing = useAdminDataStore((state) => state.isProductsRefreshing);

  const isGlobalBusy = operation.type !== 'idle' || isSavingProduct || isUpdatingProduct || isProductsLoading || isProductsRefreshing;

  const isServerConnected = useAdminDataStore((state) => state.isServerConnected);
  const serverErrorMessage = useAdminDataStore((state) => state.serverErrorMessage);
  const setServerConnected = useAdminDataStore((state) => state.setServerConnected);
  const isAccessDenied = useAdminDataStore((state) => state.isAccessDenied);
  const deviceUuid = useAdminDataStore((state) => state.deviceUuid);
  const setIsAccessDenied = useAdminDataStore((state) => state.setIsAccessDenied);
  const isVersionMismatch = useAdminDataStore((state) => state.isVersionMismatch);
  const serverVersion = useAdminDataStore((state) => state.serverVersion);
  const minAppVersion = useAdminDataStore((state) => state.minAppVersion);
  const setVersionMismatch = useAdminDataStore((state) => state.setVersionMismatch);
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);
  const useLocalhost = useConfigStore((state) => state.useLocalhost);
  const setUseLocalhost = useConfigStore((state) => state.setUseLocalhost);

  const [isRetryingServer, setIsRetryingServer] = useState(false);
  const [retryCountdown, setRetryCountdown] = useState(5);

  const [todayRateData, setTodayRateData] = useState<any>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('bullionkart_cached_today_rate');
        if (cached) return JSON.parse(cached);
      } catch (e) {}
    }
    return null;
  });
  const [isRateModalOpen, setIsRateModalOpen] = useState(false);

  const fetchTodayRate = useCallback(async () => {
    try {
      const res = await adminFetch(`${apiBaseUrl}/rates/today/`);
      const text = await res.text();
      let json: any = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch (e) {
        // Not JSON
      }

      if (res.ok && json) {
        const ratePayload = json?.data || (json?.id ? json : null);
        if (ratePayload && ratePayload.id) {
          setTodayRateData(ratePayload);
          try {
            localStorage.setItem('bullionkart_cached_today_rate', JSON.stringify(ratePayload));
          } catch (e) {}
        } else if (json.data === null) {
          setTodayRateData(null);
          try {
            localStorage.removeItem('bullionkart_cached_today_rate');
          } catch (e) {}
        }
      }
    } catch (e) {
      console.error('Failed to load today rate', e);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    if (mounted) {
      fetchTodayRate();

      const onRateUpdate = (e?: any) => {
        if (e?.detail && (e.detail.id || e.detail.rate_24k || e.detail.rate_22k)) {
          setTodayRateData(e.detail);
          try {
            localStorage.setItem('bullionkart_cached_today_rate', JSON.stringify(e.detail));
          } catch {}
        }
        fetchTodayRate();
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('metal-rates-changed', onRateUpdate);
        window.addEventListener('metal-rates-updated', onRateUpdate);
      }

      return () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('metal-rates-changed', onRateUpdate);
          window.removeEventListener('metal-rates-updated', onRateUpdate);
        }
      };
    }
  }, [mounted, fetchTodayRate, pathname]);

  // Ping Server to check live status
  const checkServerHealth = useCallback(async (isManual = false) => {
    if (isManual) setIsRetryingServer(true);
    try {
      const uuid = await resolveDeviceUuid();
      const pingUrl = `${apiBaseUrl.replace(/\/$/, '')}/ping/`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const res = await fetch(pingUrl, {
        method: 'GET',
        headers: {
          'X-Device-UUID': uuid,
          'X-App-Version': APP_VERSION,
        },
        cache: 'no-store',
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.status === 426) {
        const json = await res.json().catch(() => ({}));
        setVersionMismatch(true, json.server_version || '', json.min_app_version || '');
        setServerConnected(true, '');
        return false;
      }

      if (res.status === 403) {
        const json = await res.json().catch(() => ({}));
        if (json.code === 'VERSION_MISMATCH' || json.error === 'Update Required') {
          setVersionMismatch(true, json.server_version || '', json.min_app_version || '');
          setServerConnected(true, '');
          return false;
        }
        setIsAccessDenied(true, uuid);
        setServerConnected(true, '');
        return false;
      }

      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        const serverVer = json.server_version || '';
        const minAppVer = json.min_app_version || '';
        if (minAppVer && !isAppVersionCompatible(APP_VERSION, minAppVer)) {
          setVersionMismatch(true, serverVer, minAppVer);
          setServerConnected(true, '');
          return false;
        }
        setVersionMismatch(false, serverVer, minAppVer);
        setIsAccessDenied(false, uuid);
        setServerConnected(true, '');
        if (isManual) toast.success('Connected to server successfully!');
        return true;
      } else {
        setServerConnected(false, `Server returned error (${res.status})`);
        return false;
      }
    } catch (err: any) {
      setServerConnected(false, 'Unable to connect to server');
      return false;
    } finally {
      if (isManual) setIsRetryingServer(false);
    }
  }, [apiBaseUrl, setServerConnected, setIsAccessDenied, setVersionMismatch]);

  // Initial ping on app mount
  useEffect(() => {
    if (mounted) {
      checkServerHealth();
    }
  }, [mounted, checkServerHealth]);

  // Automatic retry interval when disconnected
  useEffect(() => {
    if (isServerConnected) {
      setRetryCountdown(5);
      return;
    }

    const interval = setInterval(() => {
      setRetryCountdown((prev) => {
        if (prev <= 1) {
          checkServerHealth();
          return 5;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isServerConnected, checkServerHealth]);

  useEffect(() => {
    setMounted(true);
    resolveDeviceUuid().then((u) => {
      setIsAccessDenied(useAdminDataStore.getState().isAccessDenied, u);
    }).catch(() => {});

    const handlePrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    window.addEventListener('beforeinstallprompt', handlePrompt);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {}
  }, []);

  // Expose apiBaseUrl for global auth store operations
  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any).__bullionkart_api_base = apiBaseUrl;
    }
  }, [apiBaseUrl]);

  // Verify and sync authentication session on mount (including ?token= from ZavIQ Auth SSO)
  useEffect(() => {
    if (!mounted || !isServerConnected) return;

    const handleSsoToken = async () => {
      if (typeof window === 'undefined') return false;
      const params = new URLSearchParams(window.location.search);
      const ssoToken = params.get('token');
      if (!ssoToken) return false;
      if (ssoHandledRef.current) return true;
      ssoHandledRef.current = true;
      const alreadyAuthed = useAuthStore.getState().isAdminAuthenticated;
      if (!alreadyAuthed) {
        setIsHandlingSso(true);
      }

      // Immediately remove token from address bar so it is never exposed
      params.delete('token');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);

      try {
        const uuid = await resolveDeviceUuid();
        const res = await fetch(`${apiBaseUrl}/admin_panel/auth/sso/`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-UUID': uuid,
            'X-App-Version': APP_VERSION,
          },
          credentials: 'include',
          body: JSON.stringify({ token: ssoToken }),
        });
        const json = await res.json().catch(() => ({}));
        const payload = json.data !== undefined ? json.data : json;
        const user = payload.user || json.user;
        const token = payload.token || json.token;

        if (res.ok && (json.success || payload.success) && user && token) {
          useAuthStore.getState().adminLogin(user, token);
          if (!alreadyAuthed && window.location.pathname === '/') {
            router.replace('/products');
          }
          return true;
        }
        if (alreadyAuthed) {
          return true;
        }
        const rawErr = payload.error || json.error || json.message || payload.message || 'Access to Stock Module is not enabled.';
        const errMsg = res.status === 401 ? 'Your ZavIQ Auth session expired. Please sign in again.' : rawErr;
        sessionStorage.setItem('zaviq_sso_error', errMsg);
        window.dispatchEvent(new CustomEvent('zaviq-sso-error', { detail: errMsg }));
        toast.error(errMsg);
      } catch (err: any) {
        if (alreadyAuthed) {
          return true;
        }
        const errMsg = `Unable to verify ZavIQ Auth session (${err?.message || 'network error'}).`;
        sessionStorage.setItem('zaviq_sso_error', errMsg);
        window.dispatchEvent(new CustomEvent('zaviq-sso-error', { detail: errMsg }));
        toast.error(errMsg);
      } finally {
        setIsHandlingSso(false);
      }
      return true;
    };

    const verifyAuth = async () => {
      const handledSso = await handleSsoToken();
      if (handledSso) return;

      const state = useAuthStore.getState();
      if (!state.isAdminAuthenticated || !state.adminUser) {
        return;
      }
      try {
        const res = await adminFetch(`${apiBaseUrl}/admin_panel/auth/me/`);
        if (res.ok) {
          const json = await res.json();
          const payload = json.data !== undefined ? json.data : json;
          if (payload && payload.authenticated && payload.user) {
            useAuthStore.setState({
              adminUser: {
                ...state.adminUser,
                ...payload.user,
              },
              isAdminAuthenticated: true,
            });
          } else if (payload && payload.authenticated === false) {
            useAuthStore.getState().adminLogout();
          }
        }
      } catch (err) {
        // Keep existing credentials during network blips
      }
    };
    verifyAuth();
  }, [mounted, isServerConnected, apiBaseUrl, router]);

  const handleInstallClick = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        setInstallPrompt(null);
      }
    }
  };

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname, isSidebarPinned]);

  const normalizedPath = (pathname || '').replace(/\/+$/, '') || '/';

  const isActive = useCallback((path: string) => {
    const norm = (pathname || '').replace(/\/+$/, '') || '/';
    const target = path.replace(/\/+$/, '') || '/';
    if (target === '/products') {
      return (
        norm === '/' ||
        norm === '/products' ||
        norm.startsWith('/products/[id]') ||
        (norm.startsWith('/products/') &&
          !norm.startsWith('/products/cat') &&
          !norm.startsWith('/products/col') &&
          !norm.startsWith('/products/bra') &&
          !norm.startsWith('/products/new'))
      );
    }
    return norm === target || norm.startsWith(`${target}/`);
  }, [pathname]);

  if (!mounted) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#FAF7F2] select-none font-sans">
        <div className="flex flex-col items-center space-y-4 animate-fadeIn">
          <div className="relative w-14 h-14 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center shadow-lg shadow-amber-500/20 border border-amber-400">
            <Boxes className="w-7 h-7" />
          </div>
          <div className="text-center space-y-1">
            <h1 className="text-lg font-black tracking-wider text-slate-900 font-sans">
              STOCK <span className="text-amber-600">MODULE</span>
            </h1>
          </div>
          <div className="w-32 h-1 bg-slate-200/80 rounded-full overflow-hidden relative">
            <div className="h-full bg-amber-500 rounded-full animate-splash-bar" />
          </div>
        </div>
      </div>
    );
  }

  // ── ACCESS DENIED SCREEN (ONE ICON & SIMPLE TEXT) ──
  if (isAccessDenied) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4 font-sans select-none">
        <div className="max-w-xs w-full bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 text-center space-y-4">
          <div className="w-14 h-14 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-500">
            <ShieldAlert className="w-7 h-7 text-rose-500" />
          </div>

          <h2 className="text-xl font-black text-slate-900 tracking-tight">
            Access Denied
          </h2>

          <div className="pt-1">
            <div 
              onClick={() => {
                const target = deviceUuid || 'unknown';
                if (navigator.clipboard) {
                  navigator.clipboard.writeText(target);
                  toast.success('UUID copied to clipboard!');
                }
              }}
              title="Click to copy device UUID"
              className="group cursor-pointer bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl p-2.5 transition-all flex items-center justify-between gap-2"
            >
              <div className="text-left overflow-hidden">
                <div className="text-[10px] uppercase font-bold text-slate-400">Device UUID</div>
                <div className="text-[11px] font-mono text-slate-700 truncate font-semibold">
                  {deviceUuid || 'Resolving...'}
                </div>
              </div>
              <Copy className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0" />
            </div>
            <p className="text-[10px] text-slate-400 mt-1.5">Click to copy & send to store owner</p>
          </div>

          <button
            type="button"
            onClick={() => checkServerHealth(true)}
            disabled={isRetryingServer}
            className="w-full py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
          >
            {isRetryingServer ? 'Checking...' : 'Check Again'}
          </button>
        </div>
      </div>
    );
  }

  // ── VERSION MISMATCH SCREEN (UPDATE REQUIRED) ──
  if (isVersionMismatch) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4 font-sans select-none">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 text-center space-y-4">
          <div className="w-14 h-14 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-500">
            <ArrowUpCircle className="w-8 h-8 text-amber-500" />
          </div>

          <div className="space-y-1">
            <h2 className="text-xl font-black text-slate-900 tracking-tight">
              Update Required
            </h2>
            <p className="text-xs text-slate-500">
              A newer version of Stock Manager is required to connect to the server.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-left space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium">Your App Version:</span>
              <span className="font-mono font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                v{APP_VERSION}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium">Required Version:</span>
              <span className="font-mono font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                &gt;= v{minAppVersion || '1.0.0'}
              </span>
            </div>
            {serverVersion && (
              <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200/60">
                <span className="text-slate-400">Server Version:</span>
                <span className="font-mono text-slate-600">v{serverVersion}</span>
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-400">
            Please install the latest app build to continue using the software.
          </p>

          <button
            type="button"
            onClick={() => checkServerHealth(true)}
            disabled={isRetryingServer}
            className="w-full py-2.5 px-3 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl shadow-sm transition-all cursor-pointer disabled:opacity-50"
          >
            {isRetryingServer ? 'Checking...' : 'Check Again'}
          </button>
        </div>
      </div>
    );
  }

  if (!isAdminAuthenticated) {
    if (isHandlingSso) {
      return (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#FAF7F2] select-none font-sans">
          <div className="flex flex-col items-center space-y-3">
            <div className="w-10 h-10 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs font-bold text-slate-700">Signing in with ZavIQ Auth...</p>
          </div>
        </div>
      );
    }
    return <AdminLoginForm />;
  }

  interface NavItem {
    label: string;
    href?: string;
    onClick?: () => void;
    icon: any;
    active: boolean;
  }

  const isOwner = adminUser?.role?.toLowerCase() === 'owner';
  const canEdit = isOwner || adminUser?.permission?.toLowerCase() === 'view_edit';

  const navItems: NavItem[] = [
    {
      label: 'Products',
      href: '/products',
      icon: Package,
      active: isActive('/products') && !pathname.startsWith('/diamond'),
    },
    {
      label: 'Diamonds',
      href: '/diamond',
      icon: Gem,
      active: pathname.startsWith('/diamond'),
    },
    {
      label: 'Billing',
      href: '/billing',
      icon: Receipt,
      active: pathname.startsWith('/billing'),
    },
    {
      label: 'Estimate',
      href: '/estimate',
      icon: Printer,
      active: pathname.startsWith('/estimate'),
    },
    {
      label: 'Rates',
      href: '/rates',
      icon: TrendingUp,
      active: pathname.startsWith('/rates'),
    },
    ...(isOwner ? [{
      label: 'Staff & Access',
      href: '/staff',
      icon: ShieldCheck,
      active: pathname.startsWith('/staff'),
    }] : []),
    {
      label: 'Nimo AI',
      href: '/nimo',
      icon: Bot,
      active: pathname.startsWith('/nimo'),
    },
  ];

  return (
    <div className="flex flex-col w-full min-h-screen bg-[#FAF7F2] font-sans print:min-h-0 print:bg-white">
      {/* Top Global Busy Line */}
      {isGlobalBusy && (
        <div className="fixed top-0 left-0 right-0 z-50 h-0.5 bg-amber-100 overflow-hidden print:hidden">
          <div className="h-full bg-gradient-to-r from-amber-400 via-amber-600 to-amber-500 animate-pulse w-full"></div>
        </div>
      )}

      {/* Mobile Top Header Bar (Screens < lg only) */}
      <header className="lg:hidden sticky top-0 z-40 flex items-center justify-between px-3.5 py-2.5 bg-white/95 backdrop-blur-md border-b border-slate-200/90 shadow-2xs pt-safe print:hidden">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="p-1.5 rounded-xl text-slate-800 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <Link href="/products" className="flex items-center gap-1.5 font-sans font-black text-xs tracking-wider">
            <div className="w-6 h-6 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center font-black text-[11px] shadow-xs">
              <Boxes className="w-3.5 h-3.5" />
            </div>
            <span className="text-slate-950">STOCK <span className="text-amber-600">APP</span></span>
          </Link>
        </div>

        <div className="flex items-center gap-1.5">
          {installPrompt && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 rounded-lg shadow-2xs active:scale-95 transition-transform"
            >
              <Download className="w-3 h-3 text-amber-700" />
              <span>Install</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsVisualSearchOpen(true)}
            className="p-1.5 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 active:scale-95 transition-transform shadow-2xs cursor-pointer"
            title="Visual Search"
          >
            <Camera className="w-4 h-4" />
          </button>

          {canEdit && (
            <Link
              href="/products/new"
              className="p-1.5 rounded-lg bg-slate-900 text-amber-400 hover:bg-black font-bold active:scale-95 transition-transform shadow-xs"
              title="Add New Product"
            >
              <Plus className="w-4 h-4" />
            </Link>
          )}
        </div>
      </header>

      {/* Main Workspace: Desktop Compact Left Sidebar + Content */}
      <div className="flex flex-1 w-full relative min-h-screen print:min-h-0">
        {/* Desktop Sidebar Rail Spacer */}
        <div 
          className={`hidden lg:block shrink-0 transition-all duration-200 ease-in-out print:hidden ${
            isSidebarPinned ? 'w-44' : 'w-12'
          }`} 
        />

        {/* Desktop Left Sidebar (Compact) */}
        <aside
          onMouseEnter={() => setIsSidebarHovered(true)}
          onMouseLeave={() => setIsSidebarHovered(false)}
          className={`hidden lg:flex fixed top-0 bottom-0 left-0 z-40 bg-white border-r border-slate-200 transition-all duration-200 ease-in-out flex-col justify-between select-none print:hidden ${
            isExpanded ? 'w-44 shadow-md' : 'w-12 shadow-xs'
          }`}
        >
          {/* Top: Branding & Pin Toggle */}
          <div className="h-11 px-2.5 border-b border-slate-200 flex items-center justify-between shrink-0 overflow-hidden bg-white">
            <Link href="/products" className="flex items-center group min-w-0">
              <div className="w-7 h-7 rounded-lg bg-amber-500 text-slate-900 flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                <Boxes className="w-4 h-4" />
              </div>
              <div className={`flex flex-col min-w-0 transition-all duration-200 ease-in-out overflow-hidden ${
                isExpanded ? 'max-w-[110px] opacity-100 ml-2' : 'max-w-0 opacity-0 ml-0 pointer-events-none'
              }`}>
                <span className="font-bold text-xs tracking-wide text-slate-900 leading-tight whitespace-nowrap">
                  STOCK
                </span>
                <span className="text-[8px] font-bold tracking-widest text-slate-400 uppercase whitespace-nowrap">
                  Module
                </span>
              </div>
            </Link>
            {isExpanded && (
              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>

          {/* Middle: Navigation Items */}
          <nav className="flex-1 py-2 px-1.5 space-y-0.5 overflow-y-auto overflow-x-hidden hide-scrollbar">
            {navItems.map((item) => {
              const Icon = item.icon;
              const content = (
                <>
                  <div className="w-4 flex items-center justify-center shrink-0">
                    <Icon className={`w-3.5 h-3.5 ${
                      item.active ? 'text-amber-400' : 'text-slate-500 group-hover:text-slate-900'
                    }`} />
                  </div>
                  <span className={`whitespace-nowrap font-medium text-xs tracking-normal transition-all duration-200 ease-in-out overflow-hidden flex items-center gap-1.5 ${
                    isExpanded ? 'max-w-[120px] opacity-100 ml-2.5' : 'max-w-0 opacity-0 ml-0 pointer-events-none'
                  }`}>
                    <span>{item.label}</span>
                  </span>
                </>
              );

              const className = `flex items-center h-8 px-2 rounded-lg transition-colors group overflow-hidden w-full text-left cursor-pointer ${
                item.active
                  ? 'bg-slate-900 text-white font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`;

              if (item.onClick) {
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    className={className}
                    title={!isExpanded ? item.label : undefined}
                  >
                    {content}
                  </button>
                );
              }

              return (
                <Link
                  key={item.href}
                  href={item.href!}
                  onClick={(e) => {
                    if (item.href === '/products' && typeof window !== 'undefined') {
                      if (pathname === '/products' || pathname === '/products/') {
                        e.preventDefault();
                        window.history.replaceState({}, '', '/products');
                      }
                      window.dispatchEvent(new Event('zaviq-reset-products-view'));
                    }
                  }}
                  className={className}
                  title={!isExpanded ? item.label : undefined}
                >
                  {content}
                </Link>
              );
            })}
          </nav>

          {/* Bottom Left: Today's Metal Rates Area */}
          <div className="p-2 border-t border-slate-200 bg-white shrink-0">
            {isExpanded ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Today's Rates
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setIsRateModalOpen(true)}
                      className="text-[10px] font-bold text-slate-700 hover:text-black hover:underline cursor-pointer"
                    >
                      {todayRateData ? 'Update' : '+ Enter'}
                    </button>
                  )}
                </div>

                {todayRateData ? (
                  <div className="text-xs font-mono space-y-0.5">
                    <div className="flex items-center justify-between py-1 border-b border-slate-200">
                      <span className="text-[10px] font-bold text-slate-600 uppercase">24k rate:</span>
                      <span className="font-extrabold text-slate-900">
                        {Number(todayRateData.rate_24k) > 0 ? `₹${Number(todayRateData.rate_24k).toLocaleString('en-IN')}` : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1 border-b border-slate-200">
                      <span className="text-[10px] font-bold text-slate-600 uppercase">22k rate:</span>
                      <span className="font-extrabold text-slate-900">
                        {Number(todayRateData.rate_22k) > 0 ? `₹${Number(todayRateData.rate_22k).toLocaleString('en-IN')}` : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1 border-b border-slate-200">
                      <span className="text-[10px] font-bold text-slate-600 uppercase">18k rate:</span>
                      <span className="font-extrabold text-slate-900">
                        {Number(todayRateData.rate_18k) > 0 ? `₹${Number(todayRateData.rate_18k).toLocaleString('en-IN')}` : '—'}
                      </span>
                    </div>
                  </div>
                ) : canEdit ? (
                  <button
                    type="button"
                    onClick={() => setIsRateModalOpen(true)}
                    className="w-full py-1.5 px-2 text-center text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors cursor-pointer"
                  >
                    + Enter Rate
                  </button>
                ) : (
                  <div className="text-[11px] text-slate-400 italic py-1">Rates not entered yet</div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => canEdit && setIsRateModalOpen(true)}
                title={todayRateData ? `Today: 24K: ₹${todayRateData.rate_24k} | 22K: ₹${todayRateData.rate_22k} | 18K: ₹${todayRateData.rate_18k}` : (canEdit ? "Enter Today's Rate" : "Rates not entered yet")}
                className={`w-full flex items-center justify-center p-1.5 text-slate-700 rounded-lg transition-colors ${canEdit ? 'hover:text-black hover:bg-slate-100 cursor-pointer' : 'cursor-default opacity-80'}`}
              >
                <TrendingUp className="w-4 h-4 text-slate-700" />
              </button>
            )}
          </div>

          {/* Bottom: User Profile & Logout */}
          <div className="p-2 border-t border-slate-200 bg-slate-50/70 shrink-0">
            {isExpanded ? (
              <>
                <div className="flex items-center justify-between p-1.5 rounded-lg bg-white border border-slate-200/90 shadow-2xs">
                  <div className="min-w-0 pr-1">
                    <div className="font-bold text-xs text-slate-900 truncate">
                      {(adminUser?.name || 'Staff').replace(/\s*\(owner\)/i, '').trim()}
                    </div>
                    <div className="flex items-center gap-1 mt-0.5">
                      <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded font-mono ${
                        adminUser?.role === 'owner' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {adminUser?.role === 'owner' ? 'Owner' : 'Staff'}
                      </span>
                      {adminUser?.role !== 'owner' && (
                        <span className="text-[10px] text-slate-500 font-medium truncate">
                          {adminUser?.permission === 'view_only' ? 'View Only' : 'Full Edit'}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => adminLogout()}
                    title="Sign Out"
                    aria-label="Sign Out"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 transition-colors cursor-pointer shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Logout</span>
                  </button>
                </div>
                <div className="mt-1 pt-1 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400 font-mono px-1">
                  <span>App Version</span>
                  <span>v{APP_VERSION}</span>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center gap-1">
                <button
                  type="button"
                  onClick={() => adminLogout()}
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="p-1.5 rounded-md text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
                <div className="text-[9px] font-mono text-slate-400 text-center mt-0.5">
                  v{APP_VERSION}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Main Page Content */}
        <main className={`flex-grow flex flex-col w-full max-w-full overflow-x-hidden min-h-screen print:min-h-0 print:pb-0 print:bg-white ${pathname.startsWith('/nimo') ? 'pb-0 h-screen overflow-hidden' : 'pb-4'}`}>
          {children}
        </main>
      </div>

      {/* Mobile Drawer Navigation */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div 
            className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity"
            onClick={() => setIsMobileMenuOpen(false)}
          />

          <div className="relative w-[240px] max-w-[80vw] bg-white h-full shadow-2xl flex flex-col justify-between z-10 border-r border-slate-200 animate-in slide-in-from-left duration-200 pt-safe pb-safe">
            <div className="p-3 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-amber-500 text-slate-900 flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                    <Boxes className="w-4 h-4" />
                  </div>
                  <span className="font-bold text-xs tracking-wider text-slate-900">
                    STOCK MODULE
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1 pt-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const className = `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors w-full text-left cursor-pointer ${
                    item.active
                      ? 'bg-slate-900 text-white font-bold shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`;

                  if (item.onClick) {
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          setIsMobileMenuOpen(false);
                          item.onClick!();
                        }}
                        className={className}
                      >
                        <Icon className={`w-4 h-4 ${item.active ? 'text-amber-400' : 'text-slate-500'}`} />
                        <span>{item.label}</span>
                      </button>
                    );
                  }

                  return (
                    <Link
                      key={item.href || item.label}
                      href={item.href!}
                      onClick={() => setIsMobileMenuOpen(false)}
                      className={className}
                    >
                      <Icon className={`w-4 h-4 ${item.active ? 'text-amber-400' : 'text-slate-500'}`} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>

            <div className="p-3 border-t border-slate-200 bg-slate-50/90 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-bold text-xs text-slate-900 truncate">
                    {(adminUser?.name || 'Staff').replace(/\s*\(owner\)/i, '').trim()}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {adminUser?.role === 'owner' ? 'Owner' : (adminUser?.permission === 'view_only' ? 'Staff • View Only' : 'Staff • Full Edit')}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AI Visual Jewelry Search Modal */}
      <VisualSearchModal
        isOpen={isVisualSearchOpen}
        onClose={() => setIsVisualSearchOpen(false)}
        onSelectProduct={(pid) => router.push(`/products/${pid}`)}
      />

      {/* Metal Rate Modal */}
      <RateModal
        isOpen={isRateModalOpen}
        onClose={() => setIsRateModalOpen(false)}
        initialData={todayRateData?.is_today ? todayRateData : null}
        onSuccess={() => {
          fetchTodayRate();
        }}
      />
    </div>
  );
}
