'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { 
  Download, 
  FileSpreadsheet, 
  FileText, 
  Database, 
  RefreshCw, 
  Loader2,
  Lock,
  Wifi,
  Server,
  CheckCircle2,
  XCircle
} from 'lucide-react';
import toast from 'react-hot-toast';
import { adminFetch } from '../utils/api';
import { useConfigStore } from '@/store/configStore';
import { useAdminDataStore } from '@/store/adminDataStore';
import { useAuthStore } from '@/store/authStore';

export default function SettingsPage() {
  const router = useRouter();
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);
  const setApiBaseUrl = useConfigStore((state) => state.setApiBaseUrl);
  const useLocalhost = useConfigStore((state) => state.useLocalhost);
  const setUseLocalhost = useConfigStore((state) => state.setUseLocalhost);
  const { setProducts, setCollections, setCategories } = useAdminDataStore();
  const adminUser = useAuthStore((state) => state.adminUser);

  const [serverUrlInput, setServerUrlInput] = useState(apiBaseUrl);
  const [isTestingUrl, setIsTestingUrl] = useState(false);
  const [urlTestResult, setUrlTestResult] = useState<'ok' | 'fail' | null>(null);

  useEffect(() => { setServerUrlInput(apiBaseUrl); }, [apiBaseUrl]);

  const [isExporting, setIsExporting] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const isOwner = adminUser?.role === 'owner';

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const [pRes, cRes, colRes] = await Promise.all([
        adminFetch(`${apiBaseUrl}/products/?page_size=100`, { credentials: 'include' }),
        adminFetch(`${apiBaseUrl}/categories/?page_size=100`, { credentials: 'include' }),
        adminFetch(`${apiBaseUrl}/collections/?page_size=100`, { credentials: 'include' }),
      ]);
      if (pRes.ok) {
        const d = await pRes.json();
        setProducts(d.data?.results || d.results || d.data || []);
      }
      if (cRes.ok) {
        const d = await cRes.json();
        setCategories(d.data?.results || d.results || d.data || []);
      }
      if (colRes.ok) {
        const d = await colRes.json();
        setCollections(d.data?.results || d.results || d.data || []);
      }
      toast.success('Data synced');
    } catch (e) {
      toast.error('Sync failed');
    } finally {
      setIsRefreshing(false);
    }
  };

  // Helper to open native file save modal to choose folder/location and save
  const saveWithFileLocationPicker = async (blob: Blob, defaultFileName: string, format: string) => {
    const mimeTypes: Record<string, string> = {
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      csv: 'text/csv',
      json: 'application/json',
    };

    const descriptions: Record<string, string> = {
      xlsx: 'Excel Workbook (*.xlsx)',
      csv: 'CSV Spreadsheet (*.csv)',
      json: 'JSON Backup (*.json)',
    };

    if (typeof window !== 'undefined' && 'showSaveFilePicker' in window) {
      try {
        const mime = mimeTypes[format] || 'application/octet-stream';
        const fileHandle = await (window as any).showSaveFilePicker({
          suggestedName: defaultFileName,
          types: [
            {
              description: descriptions[format] || `${format.toUpperCase()} File`,
              accept: {
                [mime]: [`.${format}`],
              },
            },
          ],
        });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        return true;
      } catch (err: any) {
        if (err.name === 'AbortError') {
          return null;
        }
        console.warn('showSaveFilePicker error, falling back to standard download:', err);
      }
    }

    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
    return true;
  };

  // Export handler
  const handleExport = async (format: 'xlsx' | 'csv' | 'json') => {
    setIsExporting(format);
    try {
      const res = await adminFetch(`${apiBaseUrl}/products/export/?format=${format}`, {
        credentials: 'include'
      });
      if (!res.ok) throw new Error('Export request failed');
      const blob = await res.blob();
      const dateStr = new Date().toISOString().slice(0, 10);
      const defaultFileName = `Stock_Inventory_${dateStr}.${format}`;
      const saved = await saveWithFileLocationPicker(blob, defaultFileName, format);
      if (saved) {
        toast.success(`Saved .${format.toUpperCase()}`);
      }
    } catch (err: any) {
      console.error(err);
      toast.error('Failed to export data');
    } finally {
      setIsExporting(null);
    }
  };



  if (!isOwner) {
    return (
      <div className="w-full flex items-center justify-center p-8 min-h-[50vh]">
        <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-sm max-w-sm w-full space-y-3">
          <Lock className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">Restricted Access</h3>
          <p className="text-xs text-slate-500">Only Admin can access Settings.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full p-6 space-y-6">
      {/* Title Bar */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-200">
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">Settings</h1>
        <button
          onClick={handleRefresh}
          disabled={isRefreshing}
          title="Refresh"
          className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-amber-600' : ''}`} />
        </button>
      </div>

      {/* SERVER STATUS & CONNECTION MODE TOGGLE */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">
            {useLocalhost ? <Server className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
          </div>
          <div>
            <h2 className="text-xs font-bold text-slate-900">
              {useLocalhost ? 'Localhost Backend (127.0.0.1:1947)' : 'Cloudflare Private Network'}
            </h2>
            <p className="text-[11px] text-slate-500">
              {useLocalhost ? 'Direct local server connection' : 'Secure end-to-end encrypted remote tunnel'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setUseLocalhost(true);
                toast.success('Switched to Localhost (127.0.0.1:1947)');
              }}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                useLocalhost ? 'bg-amber-500 text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Localhost
            </button>
            <button
              type="button"
              onClick={() => {
                setUseLocalhost(false);
                toast.success('Switched to Cloudflare Tunnel');
              }}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                !useLocalhost ? 'bg-amber-500 text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cloudflare
            </button>
          </div>
        </div>
      </div>

      {/* EXPORT DATA SECTION */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4 max-w-xl">
        <div className="flex items-center gap-2">
          <Download className="w-4 h-4 text-emerald-600" />
          <h2 className="text-sm font-bold text-slate-900">Export Stock Inventory Data</h2>
        </div>
        <p className="text-xs text-slate-500">
          Download your current stock inventory records, weights, making charges, purity, and items in your preferred format.
        </p>

        <div className="space-y-2.5 pt-2">
          <button
            onClick={() => handleExport('xlsx')}
            disabled={isExporting !== null}
            className="w-full flex items-center justify-between px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-all shadow-xs cursor-pointer disabled:opacity-50"
          >
            <span className="flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4" />
              Export Excel Spreadsheet (.xlsx)
            </span>
            {isExporting === 'xlsx' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          </button>

          <button
            onClick={() => handleExport('csv')}
            disabled={isExporting !== null}
            className="w-full flex items-center justify-between px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium transition-all shadow-2xs cursor-pointer disabled:opacity-50"
          >
            <span className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-600" />
              Export CSV (.csv)
            </span>
            {isExporting === 'csv' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          </button>

          <button
            onClick={() => handleExport('json')}
            disabled={isExporting !== null}
            className="w-full flex items-center justify-between px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium transition-all shadow-2xs cursor-pointer disabled:opacity-50"
          >
            <span className="flex items-center gap-2">
              <Database className="w-4 h-4 text-amber-600" />
              Export JSON Backup (.json)
            </span>
            {isExporting === 'json' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          </button>
        </div>
      </div>
    </div>
  );
}
