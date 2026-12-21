'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { RefreshCw, Plus, Edit, Trash2, Calendar, TrendingUp, Table, LineChart } from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfigStore } from '@/store/configStore';
import { useAuthStore } from '@/store/authStore';
import { adminFetch } from '@/app/utils/api';
import RateModal from '@/modals/RateModal';
import ConfirmModal from '@/modals/ConfirmModal';

interface MetalRateRecord {
  id: number;
  rate_date: string;
  rate_24k: number | string;
  rate_22k: number | string;
  rate_18k: number | string;
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export default function RatesPage() {
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);
  const adminUser = useAuthStore((state) => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';

  const [rates, setRates] = useState<MetalRateRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRate, setEditingRate] = useState<MetalRateRecord | null>(null);

  // Custom Delete Modal State
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [rateToDelete, setRateToDelete] = useState<MetalRateRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchRates = useCallback(async (isSilent = false) => {
    if (!isSilent) setIsRefreshing(true);
    try {
      const res = await adminFetch(`${apiBaseUrl}/rates/`);
      const text = await res.text();
      let raw: any = null;
      try {
        raw = text ? JSON.parse(text) : null;
      } catch (parseErr) {
        // Not JSON
      }

      if (res.ok && raw) {
        const list = Array.isArray(raw) ? raw : (raw.results || raw.data || []);
        setRates(list);
      } else {
        if (!isSilent) toast.error(`Failed to load rates (${res.status})`);
      }
    } catch (err) {
      console.error(err);
      if (!isSilent) toast.error('Network error loading rates');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    fetchRates();
  }, [fetchRates]);

  const handleDeleteClick = (record: MetalRateRecord) => {
    setRateToDelete(record);
    setDeleteConfirmOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!rateToDelete) return;
    setIsDeleting(true);
    try {
      const res = await adminFetch(`${apiBaseUrl}/rates/${rateToDelete.id}/`, {
        method: 'DELETE',
      });
      if (res.ok) {
        toast.success('Rate record deleted');
        setRates(prev => prev.filter(r => r.id !== rateToDelete.id));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('metal-rates-changed'));
        }
        setDeleteConfirmOpen(false);
        setRateToDelete(null);
      } else {
        toast.error('Failed to delete rate record');
      }
    } catch (err) {
      console.error(err);
      toast.error('Error deleting rate');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOpenNew = () => {
    setEditingRate(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (record: MetalRateRecord) => {
    setEditingRate(record);
    setModalOpen(true);
  };

  const formatCurrency = (val: any) => {
    const num = parseFloat(val);
    if (isNaN(num) || num === 0) return '—';
    return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatDate = (dateStr: string) => {
    try {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
      return dateStr;
    } catch {
      return dateStr;
    }
  };

  const todayStr = new Date().toISOString().split('T')[0];
  const todayRate = rates.find(r => r.rate_date === todayStr);

  return (
    <div className="px-4 sm:px-6 pt-2 pb-6 max-w-6xl mx-auto w-full space-y-4">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-black text-slate-900 tracking-tight">
            Metal Rates History
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Historical and daily gold rate records
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* View Toggle Tabs */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200 shadow-2xs">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 text-slate-950 shadow-xs">
              <Table className="w-3.5 h-3.5" />
              <span>Table History</span>
            </div>
            <Link
              href="/rates/chart"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-white transition-all cursor-pointer"
            >
              <LineChart className="w-3.5 h-3.5" />
              <span>Trading Chart</span>
            </Link>
          </div>

          <button
            type="button"
            onClick={() => fetchRates()}
            disabled={isRefreshing}
            className="p-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl transition-all shadow-xs active:scale-95 cursor-pointer disabled:opacity-50"
            title="Refresh Rates"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={handleOpenNew}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-black rounded-xl shadow-xs transition-transform active:scale-95 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Enter Rate</span>
            </button>
          )}
        </div>
      </div>

      {/* Today's Rate Snapshot Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 shadow-xs">
        <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Today's Rate
            </span>
            <span className="text-[11px] font-mono text-slate-500">
              ({formatDate(todayStr)})
            </span>
          </div>
          {canEdit && (todayRate ? (
            <button
              type="button"
              onClick={() => handleOpenEdit(todayRate)}
              className="text-[11px] font-bold text-slate-600 hover:text-slate-900 underline cursor-pointer"
            >
              Update Today's Rate
            </button>
          ) : (
            <button
              type="button"
              onClick={handleOpenNew}
              className="text-[11px] font-bold text-amber-700 hover:text-amber-900 underline cursor-pointer"
            >
              + Enter Rate for Today
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">24K Rate</div>
            <div className="text-base sm:text-lg font-black font-mono text-slate-900 mt-0.5">
              {todayRate ? formatCurrency(todayRate.rate_24k) : 'Not entered'}
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">22K Rate</div>
            <div className="text-base sm:text-lg font-black font-mono text-slate-900 mt-0.5">
              {todayRate ? formatCurrency(todayRate.rate_22k) : 'Not entered'}
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">18K Rate</div>
            <div className="text-base sm:text-lg font-black font-mono text-slate-900 mt-0.5">
              {todayRate ? formatCurrency(todayRate.rate_18k) : 'Not entered'}
            </div>
          </div>
        </div>
      </div>

      {/* Historical Rates Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Historical Rates Data
          </span>
          <span className="text-[11px] font-mono text-slate-500">
            {rates.length} {rates.length === 1 ? 'record' : 'records'}
          </span>
        </div>

        {isLoading ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Loading rates data...
          </div>
        ) : rates.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-xs text-slate-500 font-medium">No rate records found.</p>
            <button
              type="button"
              onClick={handleOpenNew}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-black rounded-lg shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Enter First Rate</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/75 text-slate-700 uppercase text-[10px] tracking-wider font-bold">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3 text-right">24K Rate</th>
                  <th className="py-2.5 px-3 text-right">22K Rate</th>
                  <th className="py-2.5 px-3 text-right">18K Rate</th>
                  <th className="py-2.5 px-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rates.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2 px-3 font-mono font-bold text-slate-900">
                      {formatDate(row.rate_date)}
                      {row.rate_date === todayStr && (
                        <span className="ml-2 px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                          Today
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-slate-900 text-right">
                      {formatCurrency(row.rate_24k)}
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-slate-900 text-right">
                      {formatCurrency(row.rate_22k)}
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-slate-900 text-right">
                      {formatCurrency(row.rate_18k)}
                    </td>
                    <td className="py-2 px-3 text-center">
                      {canEdit ? (
                        <div className="flex items-center justify-center gap-1.5">
                          {row.rate_date === todayStr && (
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(row)}
                              className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                              title="Edit Today's Rate"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(row)}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Delete Rate"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400 font-mono">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Rate Entry / Edit Modal */}
      <RateModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        initialData={editingRate}
        onSuccess={() => fetchRates(true)}
      />

      {/* Custom Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={deleteConfirmOpen}
        onClose={() => {
          setDeleteConfirmOpen(false);
          setRateToDelete(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Delete Rate Record"
        message={rateToDelete ? `Are you sure you want to delete the metal rate for ${formatDate(rateToDelete.rate_date)}? This action cannot be undone.` : 'Are you sure you want to delete this rate record?'}
        confirmText="Delete Rate"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isDeleting}
      />
    </div>
  );
}
