'use client';

import React, { useState, useEffect } from 'react';
import { X, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfigStore } from '@/store/configStore';
import { adminFetch } from '@/app/utils/api';

interface RateModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (savedRate: any) => void;
  initialData?: any;
}

export default function RateModal({ isOpen, onClose, onSuccess, initialData }: RateModalProps) {
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);

  const getTodayStr = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const [rateDate, setRateDate] = useState(getTodayStr());
  const [rate24k, setRate24k] = useState('');
  const [rate22k, setRate22k] = useState('');
  const [rate18k, setRate18k] = useState('');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const todayStr = getTodayStr();
      if (initialData) {
        // If initialData is specifically marked historical, keep its date; otherwise ensure rate applies to today
        setRateDate(initialData.is_historical ? (initialData.rate_date || todayStr) : todayStr);
        setRate24k(initialData.rate_24k !== undefined && initialData.rate_24k !== null ? String(initialData.rate_24k) : '');
        setRate22k(initialData.rate_22k !== undefined && initialData.rate_22k !== null ? String(initialData.rate_22k) : '');
        setRate18k(initialData.rate_18k !== undefined && initialData.rate_18k !== null ? String(initialData.rate_18k) : '');
        setNotes(initialData.notes || '');
      } else {
        setRateDate(todayStr);
        setRate24k('');
        setRate22k('');
        setRate18k('');
        setNotes('');
      }
    }
  }, [isOpen, initialData]);

  if (!isOpen) return null;

  const sanitizeRateInput = (raw: string): string => {
    const cleaned = raw.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    const intPart = (parts[0] || '').slice(0, 8);
    if (parts.length > 1) {
      const decPart = parts.slice(1).join('').slice(0, 2);
      return `${intPart}.${decPart}`;
    }
    return intPart;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n24 = rate24k ? parseFloat(rate24k) : 0;
    const n22 = rate22k ? parseFloat(rate22k) : 0;
    const n18 = rate18k ? parseFloat(rate18k) : 0;

    if (!Number.isFinite(n24) || !Number.isFinite(n22) || !Number.isFinite(n18) || (n24 <= 0 && n22 <= 0 && n18 <= 0)) {
      toast.error('Please enter at least one valid rate greater than 0');
      return;
    }
    if (n24 > 0 && n22 > 0 && n22 >= n24) {
      toast.error('22K rate must be lower than 24K rate');
      return;
    }
    if (n18 > 0 && ((n22 > 0 && n18 >= n22) || (n24 > 0 && n18 >= n24))) {
      toast.error('18K rate must be lower than both 24K and 22K rates');
      return;
    }

    setIsSaving(true);
    try {
      const payload: any = {
        rate_date: rateDate,
        rate_24k: n24,
        rate_22k: n22,
        rate_18k: n18,
        notes: notes.trim(),
      };

      const res = await adminFetch(`${apiBaseUrl}/rates/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const text = await res.text();
      let resData: any = {};
      try {
        resData = text ? JSON.parse(text) : {};
      } catch (parseErr) {
        if (!res.ok) {
          toast.error(`Server error (${res.status}). Please make sure server.exe is running.`);
          return;
        }
      }

      if (res.ok && (resData.success || resData.id)) {
        toast.success(resData.message || 'Rates saved successfully');
        const savedPayload = resData.data || resData;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('metal-rates-changed', { detail: savedPayload }));
          window.dispatchEvent(new CustomEvent('metal-rates-updated', { detail: savedPayload }));
        }
        if (onSuccess) {
          onSuccess(savedPayload);
        }
        onClose();
      } else {
        toast.error(resData?.error || resData?.detail || `Failed to save rate (${res.status})`);
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || 'Network error saving rates');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 animate-in fade-in duration-150">
      <div 
        className="bg-white border border-slate-300 rounded-xl shadow-2xl w-full max-w-sm overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {initialData?.id ? "Update Today's Rate" : "Enter Today's Rate"}
            </h3>
            <p className="text-[11px] text-slate-500">Save today's metal rates</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          {/* Rate Date */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
              Date
            </label>
            <div className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-slate-800 flex items-center justify-between">
              <span>{rateDate}</span>
              <span className="text-[10px] font-sans font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                Today
              </span>
            </div>
          </div>

          {/* 24K Rate */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
              24K Rate (₹)
            </label>
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 76500"
              value={rate24k}
              onChange={(e) => setRate24k(sanitizeRateInput(e.target.value))}
              className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 outline-none focus:border-slate-800"
            />
          </div>

          {/* 22K Rate */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
              22K Rate (₹)
            </label>
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 70125"
              value={rate22k}
              onChange={(e) => setRate22k(sanitizeRateInput(e.target.value))}
              className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 outline-none focus:border-slate-800"
            />
          </div>

          {/* 18K Rate */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
              18K Rate (₹)
            </label>
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 57375"
              value={rate18k}
              onChange={(e) => setRate18k(sanitizeRateInput(e.target.value))}
              className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 outline-none focus:border-slate-800"
            />
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-black rounded-lg shadow-xs transition-transform active:scale-95 cursor-pointer disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save Rate'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
