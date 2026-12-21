'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Image from 'next/image';
import {
  Receipt,
  Plus,
  Search,
  CheckCircle2,
  Trash2,
  Phone,
  Tag,
  Package,
  RefreshCw,
  AlertCircle,
  Calendar,
  X,
  ArrowRight,
  Sparkles,
  Scale,
  Gem
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useSearchParams } from 'next/navigation';
import { useConfigStore } from '@/store/configStore';
import { useAuthStore } from '@/store/authStore';
import { adminFetch } from '@/app/utils/api';

interface BilledItemPiece {
  id: number;
  name: string;
  huid: string;
  gross_weight: number;
  weight: number;
  tag?: string;
}

interface BilledItem {
  id: number;
  tag: string;
  bill_number: string;
  phone_number: string;
  quantity: number;
  product_title: string;
  product_sku: string;
  product_weight: number | string;
  primary_image_url?: string;
  deducted_stock?: boolean;
  created_at: string;
  product?: number | null;
  billed_pieces_detail?: BilledItemPiece[];
}

export interface ProductPieceComponent {
  id: number;
  name: string;
  huid: string;
  gross_weight: number;
  weight: number;
  metal_type?: string;
  purity?: string;
  tag?: string;
  is_billed: boolean;
  bill_number?: string;
}

interface ProductPreview {
  id: number;
  title: string;
  sku: string;
  tag: string;
  weight: number;
  gross_weight: number;
  metal_type: string;
  purity: string;
  addon_price: number;
  primary_image_url: string | null;
  quantity: number;
  availability_status: string;
  is_diamond?: boolean;
  components?: ProductPieceComponent[];
}

export default function BillingManagement() {
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);
  const adminUser = useAuthStore((state) => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useState<'list' | 'add'>('list');
  const [bills, setBills] = useState<BilledItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Add Bill Form State
  const [tagInput, setTagInput] = useState<string>('');
  const [isLookingUp, setIsLookingUp] = useState<boolean>(false);
  const [matchedProduct, setMatchedProduct] = useState<ProductPreview | null>(null);
  const [selectedComponentIds, setSelectedComponentIds] = useState<number[]>([]);
  const [lookupError, setLookupError] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [deductQuantity, setDeductQuantity] = useState<boolean>(false);
  const [phoneNumber, setPhoneNumber] = useState<string>('');
  const [billNumber, setBillNumber] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const pieceSelectionRef = useRef<HTMLDivElement>(null);

  // Auto-scroll down to piece selection whenever product with pieces is matched
  useEffect(() => {
    if (matchedProduct && Array.isArray(matchedProduct.components) && matchedProduct.components.length > 0) {
      setTimeout(() => {
        pieceSelectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 120);
    }
  }, [matchedProduct]);

  // Selected components calculations
  const selectedComponents = useMemo(() => {
    if (!matchedProduct?.components) return [];
    return matchedProduct.components.filter((c) => selectedComponentIds.includes(c.id));
  }, [matchedProduct, selectedComponentIds]);

  const selectedNetWeight = useMemo(() => {
    if (!matchedProduct?.components || matchedProduct.components.length === 0) {
      return matchedProduct?.weight || 0;
    }
    return selectedComponents.reduce((acc, c) => acc + (c.weight || 0), 0);
  }, [matchedProduct, selectedComponents]);

  const selectedGrossWeight = useMemo(() => {
    if (!matchedProduct?.components || matchedProduct.components.length === 0) {
      return matchedProduct?.gross_weight || 0;
    }
    return selectedComponents.reduce((acc, c) => acc + (c.gross_weight || c.weight || 0), 0);
  }, [matchedProduct, selectedComponents]);

  // Delete Confirmation State
  const [itemToDelete, setItemToDelete] = useState<BilledItem | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Helper to normalize image URL
  const getFullImageUrl = useCallback((url?: string | null) => {
    if (!url) return '';
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    const base = apiBaseUrl.replace(/\/api\/?$/, '');
    return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
  }, [apiBaseUrl]);

  // Helper to call billing endpoints with fallback
  const fetchBillingApi = useCallback(async (path: string, options?: RequestInit) => {
    const base = apiBaseUrl.replace(/\/+$/, '');
    const cleanPath = path.replace(/^\/+/, '');
    
    // First try base/cleanPath
    try {
      const res1 = await adminFetch(`${base}/${cleanPath}`, options);
      if (res1.status !== 404) {
        return res1;
      }
    } catch (e) {
      // ignore and try fallback
    }

    // If 404 and cleanPath starts with 'billed', try 'products/billed'
    if (cleanPath.startsWith('billed')) {
      const altPath = `products/${cleanPath}`;
      try {
        return await adminFetch(`${base}/${altPath}`, options);
      } catch (e) {
        // rethrow or return failed response
      }
    }

    return await adminFetch(`${base}/${cleanPath}`, options);
  }, [apiBaseUrl]);

  // Bill Number Uniqueness State
  const [isCheckingBillNum, setIsCheckingBillNum] = useState<boolean>(false);
  const [billNumStatus, setBillNumStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [billNumMessage, setBillNumMessage] = useState<string>('');

  // Check bill number uniqueness
  const checkBillNumberUniqueness = useCallback(async (num: string) => {
    const trimmed = num.trim();
    if (!trimmed) {
      setBillNumStatus('idle');
      setBillNumMessage('');
      return;
    }

    setIsCheckingBillNum(true);
    setBillNumStatus('checking');

    try {
      const res = await fetchBillingApi(`billed/check-number/?bill_number=${encodeURIComponent(trimmed)}`);
      if (res.ok) {
        const data = await res.json();
        const exists = data?.exists !== undefined ? Boolean(data.exists) : Boolean(data?.data?.exists);
        if (exists) {
          setBillNumStatus('taken');
          setBillNumMessage(`Bill #${trimmed} already exists. Please choose another.`);
        } else {
          setBillNumStatus('available');
          setBillNumMessage('Bill number is available.');
        }
      } else {
        setBillNumStatus('idle');
        setBillNumMessage('');
      }
    } catch (err) {
      setBillNumStatus('idle');
      setBillNumMessage('');
    } finally {
      setIsCheckingBillNum(false);
    }
  }, [fetchBillingApi]);

  // Debounced check when billNumber changes
  useEffect(() => {
    if (activeTab !== 'add' || !billNumber.trim()) return;

    const timer = setTimeout(() => {
      checkBillNumberUniqueness(billNumber);
    }, 350);

    return () => clearTimeout(timer);
  }, [billNumber, activeTab, checkBillNumberUniqueness]);

  // Fetch all billed records
  const fetchBills = useCallback(async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    else setIsRefreshing(true);

    try {
      const res = await fetchBillingApi('billed/');
      if (res.ok) {
        const raw = await res.json();
        const list = Array.isArray(raw) ? raw : (raw.results || raw.data || []);
        setBills(list);
      } else {
        toast.error('Failed to load billed records.');
      }
    } catch (err: any) {
      toast.error('Network error loading bills.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [fetchBillingApi]);

  useEffect(() => {
    fetchBills();
  }, [fetchBills]);

  // Lookup product by tag, returns the product or null
  const handleLookupTag = useCallback(async (codeToLookup?: string): Promise<ProductPreview | null> => {
    const code = (codeToLookup !== undefined ? codeToLookup : tagInput).trim();
    if (!code) {
      setMatchedProduct(null);
      setLookupError('Please enter a tag number.');
      return null;
    }

    setIsLookingUp(true);
    setLookupError('');

    try {
      const res = await fetchBillingApi(`billed/lookup/?tag=${encodeURIComponent(code)}`);
      const data = await res.json();

      // Resolve product from direct, data envelope, or nested payload
      const prod = data?.product || data?.data?.product || (data?.data && data.data.id ? data.data : null);

      if (res.ok && prod) {
        setMatchedProduct(prod);
        setLookupError('');
        if (prod.components && prod.components.length > 0) {
          const unbilled = prod.components.filter((c: any) => !c.is_billed).map((c: any) => c.id);
          setSelectedComponentIds(unbilled);
          setQuantity(unbilled.length || 1);
        } else {
          setSelectedComponentIds([]);
          setQuantity(1);
        }
        return prod;
      } else {
        setMatchedProduct(null);
        setSelectedComponentIds([]);
        let errorText = '';
        if (data?.message && data.message !== 'Success' && data.message !== 'Product found') {
          errorText = data.message;
        } else if (data?.error && data.error !== 'Success') {
          errorText = data.error;
        } else if (data?.data?.message && data.data.message !== 'Success') {
          errorText = data.data.message;
        } else {
          errorText = `Product with tag "${code}" not found in stock.`;
        }
        setLookupError(errorText);
        return null;
      }
    } catch (err: any) {
      setLookupError('Network error checking tag.');
      return null;
    } finally {
      setIsLookingUp(false);
    }
  }, [tagInput, fetchBillingApi]);

  // Debounced auto-lookup when tagInput changes (only fires once per tag change)
  const lastAutoLookupTagRef = useRef<string>('');
  useEffect(() => {
    if (activeTab !== 'add') return;
    const clean = tagInput.trim();
    if (!clean || clean.length < 2) {
      lastAutoLookupTagRef.current = '';
      return;
    }
    if (lastAutoLookupTagRef.current.toLowerCase() === clean.toLowerCase()) return;

    const timer = setTimeout(() => {
      lastAutoLookupTagRef.current = clean;
      handleLookupTag(clean);
    }, 500);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagInput, activeTab]);

  // Switch to Add Bill page (clean inputs, manual bill number entry)
  const handleOpenAddTab = useCallback(() => {
    setTagInput('');
    setMatchedProduct(null);
    setSelectedComponentIds([]);
    setLookupError('');
    setQuantity(1);
    setDeductQuantity(false); // default OFF
    setPhoneNumber('');
    setBillNumber('');
    setBillNumStatus('idle');
    setBillNumMessage('');
    setActiveTab('add');
  }, []);

  // Sync tab with URL search params if navigated with ?tab=add
  useEffect(() => {
    if (searchParams?.get('tab') === 'add' || searchParams?.get('action') === 'add') {
      handleOpenAddTab();
    }
  }, [searchParams, handleOpenAddTab]);

  // Submit new bill
  const handleSubmitBill = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const cleanTag = tagInput.trim();
    if (!cleanTag) {
      toast.error('Please enter a product tag number.');
      return;
    }

    let prod = matchedProduct;
    if (!prod) {
      prod = await handleLookupTag(cleanTag);
      if (!prod) {
        toast.error('Please verify the product tag before saving.');
        return;
      }
    }

    const currentBillNo = billNumber.trim();
    if (!currentBillNo) {
      toast.error('Please enter a bill number.');
      return;
    }

    const hasComponents = Boolean(prod.components && prod.components.length > 0);
    if (hasComponents && selectedComponentIds.length === 0) {
      toast.error('Please select at least one piece to bill.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        product_id: prod.id,
        is_diamond: Boolean(prod.is_diamond),
        tag: prod.tag || cleanTag,
        quantity: hasComponents ? selectedComponentIds.length : (quantity || 1),
        phone_number: phoneNumber.trim(),
        bill_number: currentBillNo,
        deduct_quantity: deductQuantity,
        selected_component_ids: hasComponents ? selectedComponentIds : undefined,
      };

      const res = await fetchBillingApi('billed/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (res.ok && (data.success || data.id)) {
        const deducted = data.deducted_stock ?? deductQuantity;
        toast.success(data.message || (deducted ? `Successfully billed ${quantity} item(s)! Stock deducted.` : `Successfully billed ${quantity} item(s)! Stock kept unchanged.`));
        await fetchBills(true);
        setActiveTab('list');
      } else {
        const errorMsg = data.error || data.detail || data.message || 'Failed to create bill.';
        toast.error(typeof errorMsg === 'object' ? JSON.stringify(errorMsg) : String(errorMsg));
      }
    } catch (err: any) {
      toast.error('Network error creating bill.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Delete bill and restore stock
  const handleConfirmDelete = async () => {
    if (!itemToDelete) return;

    setIsDeleting(true);
    try {
      const res = await fetchBillingApi(`billed/${itemToDelete.id}/`, {
        method: 'DELETE',
      });

      if (res.ok || res.status === 204) {
        toast.success(`Bill #${itemToDelete.bill_number} deleted. Stock restored!`);
        setItemToDelete(null);
        await fetchBills(true);
      } else {
        toast.error('Failed to delete bill.');
      }
    } catch (err: any) {
      toast.error('Error deleting bill.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Filter bills by search query
  const filteredBills = useMemo(() => {
    if (!searchQuery.trim()) return bills;
    const q = searchQuery.toLowerCase().trim();
    return bills.filter((b) =>
      b.bill_number.toLowerCase().includes(q) ||
      b.tag.toLowerCase().includes(q) ||
      (b.product_title && b.product_title.toLowerCase().includes(q)) ||
      (b.phone_number && b.phone_number.includes(q))
    );
  }, [bills, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const totalBills = bills.length;
    const totalQty = bills.reduce((acc, b) => acc + (b.quantity || 1), 0);
    const totalWeight = bills.reduce((acc, b) => acc + (parseFloat(String(b.product_weight)) || 0), 0);
    return {
      totalBills,
      totalQty,
      totalWeight: totalWeight.toFixed(3),
    };
  }, [bills]);

  return (
    <div className="w-full px-4 sm:px-8 pt-2 pb-6 space-y-6 bg-white min-h-screen text-zinc-900">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-zinc-200 pb-3">
        <h1 className="text-lg font-bold text-black tracking-tight flex items-center gap-2.5">
          <span className="p-2 rounded-lg bg-black text-white shadow-xs">
            <Receipt className="w-4 h-4" />
          </span>
          Billing Management
        </h1>

        {/* View / Add Tab Switcher */}
        <div className="flex items-center gap-1.5 self-start sm:self-auto bg-zinc-100 p-1.5 rounded-xl border border-zinc-200">
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'list'
                ? 'bg-black text-white shadow-xs'
                : 'text-zinc-600 hover:text-black'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>View Bills</span>
            <span className={`ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
              activeTab === 'list' ? 'bg-zinc-800 text-zinc-200' : 'bg-zinc-200 text-zinc-700'
            }`}>
              {bills.length}
            </span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={handleOpenAddTab}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activeTab === 'add'
                  ? 'bg-black text-white shadow-xs'
                  : 'text-zinc-600 hover:text-black'
              }`}
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Add Bill</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: ALL BILLS LIST (Compact, Minimal, Full Width) */}
      {activeTab === 'list' && (
        <div className="space-y-4 w-full">
          {/* Summary Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-2xs flex items-center justify-between">
              <div>
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Total Bills</p>
                <p className="text-lg font-bold text-slate-900 mt-0.5">{stats.totalBills}</p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                <Receipt className="w-4 h-4" />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-2xs flex items-center justify-between">
              <div>
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Items Billed</p>
                <p className="text-lg font-bold text-slate-900 mt-0.5">{stats.totalQty} <span className="text-xs font-normal text-slate-500">pcs</span></p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                <Package className="w-4 h-4" />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-2xs flex items-center justify-between">
              <div>
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Total Weight Billed</p>
                <p className="text-lg font-bold text-slate-900 mt-0.5">{stats.totalWeight} <span className="text-xs font-normal text-slate-500">g</span></p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                <Scale className="w-4 h-4" />
              </div>
            </div>
          </div>

          {/* Search Bar & Actions */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search by Bill No, Tag Code, Customer Phone, or Product..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-800 text-slate-900"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-900 text-xs font-semibold cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => fetchBills(true)}
                disabled={isRefreshing}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>

              {canEdit && (
                <button
                  type="button"
                  onClick={handleOpenAddTab}
                  className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs active:scale-95"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>Add Bill</span>
                </button>
              )}
            </div>
          </div>

          {/* Bills Table */}
          {isLoading ? (
            <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-2xs">
              <RefreshCw className="w-6 h-6 text-slate-700 animate-spin mx-auto mb-2" />
              <p className="text-xs font-semibold text-slate-700">Loading bills...</p>
            </div>
          ) : filteredBills.length === 0 ? (
            <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-2xs space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center mx-auto">
                <Receipt className="w-5 h-5" />
              </div>
              <h3 className="text-xs font-bold text-slate-900">
                {searchQuery ? 'No matching bills found' : 'No bills recorded yet'}
              </h3>
              <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                {searchQuery
                  ? 'Try adjusting your search query.'
                  : canEdit
                    ? 'Click "Add Bill" above to create your first customer bill.'
                    : 'No customer bills have been recorded yet.'}
              </p>
              {!searchQuery && canEdit && (
                <button
                  type="button"
                  onClick={handleOpenAddTab}
                  className="mt-1 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-2xs transition-all active:scale-95 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create First Bill</span>
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden w-full">
              <div className="overflow-x-auto w-full">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-semibold text-slate-600 uppercase tracking-wider">
                      <th className="py-2.5 px-4">Bill No</th>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Tag Code</th>
                      <th className="py-2.5 px-4">Product Details</th>
                      <th className="py-2.5 px-4 text-center">Qty</th>
                      <th className="py-2.5 px-4">Weight</th>
                      <th className="py-2.5 px-4">Customer Phone</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredBills.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-2.5 px-4 font-mono font-bold text-slate-900">
                          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-xs">
                            {b.bill_number}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-500 text-[11px] whitespace-nowrap">
                          {b.created_at ? new Date(b.created_at).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          }) : '—'}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-900 font-medium border border-slate-200 text-xs font-mono">
                            <CheckCircle2 className="w-3 h-3 text-slate-700" />
                            <span>{b.tag}</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2.5">
                            {b.primary_image_url ? (
                              <div className="w-8 h-8 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0 relative">
                                <Image
                                  src={getFullImageUrl(b.primary_image_url)}
                                  alt={b.product_title}
                                  fill
                                  sizes="32px"
                                  className="object-cover"
                                  unoptimized
                                />
                              </div>
                            ) : (
                              <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-400 flex items-center justify-center shrink-0 border border-slate-200">
                                <Package className="w-3.5 h-3.5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate max-w-[240px] text-xs">{b.product_title}</p>
                              {b.billed_pieces_detail && b.billed_pieces_detail.length > 0 ? (
                                <p className="text-[10px] text-emerald-700 font-semibold truncate max-w-[240px]">
                                  Pieces: {b.billed_pieces_detail.map((p) => p.name).join(', ')}
                                </p>
                              ) : b.product_sku ? (
                                <p className="text-[10px] text-slate-400 font-mono">SKU: {b.product_sku}</p>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <span className="font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded text-xs font-mono border border-slate-200">
                            {b.quantity || 1}
                          </span>
                          {b.deducted_stock ? (
                            <span className="block text-[9px] text-blue-700 font-semibold mt-0.5">Deducted</span>
                          ) : (
                            <span className="block text-[9px] text-slate-400 font-normal mt-0.5">Stock intact</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-800 text-xs">
                          {b.product_weight ? `${parseFloat(String(b.product_weight)).toFixed(3)} g` : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 text-xs">
                          {b.phone_number ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                              <Phone className="w-3 h-3 text-slate-400" />
                              {b.phone_number}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() => setItemToDelete(b)}
                              title="Delete Bill (restores stock)"
                              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-300">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ADD BILL PAGE VIEW (CLEAN, MINIMAL, FULL WIDTH) */}
      {activeTab === 'add' && (
        <div className="w-full space-y-4 animate-in fade-in">
          {/* Full Width 2-Column Grid */}
          <form onSubmit={handleSubmitBill} className="w-full grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            
            {/* Left Column (8 cols): Inputs */}
            <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 shadow-2xs p-5 sm:p-6 space-y-5">
              <div className="border-b border-slate-100 pb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <Plus className="w-4 h-4 text-slate-600 stroke-[2]" />
                    <span>Create Customer Bill</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Enter the bill number, verify the product tag code, and specify quantity to bill.
                  </p>
                </div>

                {/* Top-Right Toggle: Deduct from Quantity */}
                <div className="flex items-center gap-2 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 px-2.5 py-1.5 rounded-lg transition-colors">
                  <span className="text-xs text-slate-700 font-medium select-none">
                    Deduct from Quantity
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={deductQuantity}
                    onClick={() => setDeductQuantity(!deductQuantity)}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      deductQuantity ? 'bg-slate-900' : 'bg-slate-300'
                    }`}
                    title="If ON: deducts from product quantity in stock. If OFF: records bill without reducing stock."
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                        deductQuantity ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Bill Number Input */}
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 block">
                  Bill Number <span className="text-red-500">*</span>
                </label>
                
                <div className="relative">
                  <Receipt className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={billNumber}
                    onChange={(e) => setBillNumber(e.target.value)}
                    placeholder="Enter bill number (e.g. 1045, INV-001)"
                    className={`w-full pl-8 pr-9 py-2 text-xs rounded-lg focus:outline-none transition-colors ${
                      billNumStatus === 'taken'
                        ? 'bg-red-50/50 border border-red-300 text-slate-900'
                        : billNumStatus === 'available'
                        ? 'bg-slate-50/50 border border-slate-300 text-slate-900'
                        : 'bg-white border border-slate-300 text-slate-900 focus:border-slate-800 focus:ring-1 focus:ring-slate-800'
                    }`}
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center">
                    {isCheckingBillNum ? (
                      <RefreshCw className="w-3.5 h-3.5 text-slate-400 animate-spin" />
                    ) : billNumStatus === 'available' && billNumber.trim() ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    ) : billNumStatus === 'taken' ? (
                      <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                    ) : null}
                  </div>
                </div>

                {/* Uniqueness Feedback Message */}
                {billNumStatus === 'taken' && (
                  <p className="text-[11px] text-red-600 flex items-center gap-1 font-medium pt-0.5">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{billNumMessage || `Bill #${billNumber} already exists. Please choose another.`}</span>
                  </p>
                )}
                {billNumStatus === 'available' && billNumber.trim() && (
                  <p className="text-[11px] text-emerald-600 flex items-center gap-1 font-medium pt-0.5">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    <span>Bill number is available.</span>
                  </p>
                )}
              </div>

              {/* Tag Code Input with Verification */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">
                    Product Tag Code <span className="text-red-500">*</span>
                  </label>
                  <span className="text-[11px] text-slate-400">Scan or type tag</span>
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="e.g. TAG-001 or KUNDAN-NECK-102"
                      value={tagInput}
                      onChange={(e) => {
                        setTagInput(e.target.value);
                        setMatchedProduct(null);
                        setLookupError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (matchedProduct) {
                            handleSubmitBill();
                          } else {
                            handleLookupTag();
                          }
                        }
                      }}
                      className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-800 focus:border-slate-800 text-slate-900"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleLookupTag()}
                    disabled={isLookingUp || !tagInput.trim()}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shrink-0 shadow-2xs"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLookingUp ? 'animate-spin' : ''}`} />
                    <span>Verify Tag</span>
                  </button>
                </div>

                {lookupError && (
                  <p className="text-[11px] text-red-600 flex items-center gap-1 font-medium pt-0.5">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{lookupError}</span>
                  </p>
                )}
                {matchedProduct && !lookupError && (
                  <p className="text-[11px] text-emerald-600 flex items-center gap-1 font-medium pt-0.5">
                    <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-600" />
                    <span>Product Verified: {matchedProduct.title || matchedProduct.tag}</span>
                  </p>
                )}
              </div>

              {/* Component-Wise Piece Selection */}
              {matchedProduct && matchedProduct.components && matchedProduct.components.length > 0 && (
                <div ref={pieceSelectionRef} className="space-y-2 pt-2.5 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <span>Select Pieces to Bill</span>
                      <span className="text-[10px] font-mono font-bold text-slate-800 bg-amber-100/80 px-2 py-0.5 rounded border border-amber-300">
                        {selectedComponentIds.length} of {matchedProduct.components.filter(c => !c.is_billed).length} unbilled selected
                      </span>
                    </label>
                  </div>

                  {/* Piece Selection Cards List (Compact with Auto-Scrollable Box) */}
                  <div className="max-h-52 overflow-y-auto pr-1 space-y-1.5 border border-slate-200/90 rounded-lg p-1.5 bg-slate-50/60 scrollbar-thin">
                    {matchedProduct.components.map((comp) => {
                      const isBilledAlready = Boolean(comp.is_billed);
                      const isSelected = selectedComponentIds.includes(comp.id);
                      const gwtVal = parseFloat(String(comp.gross_weight || comp.weight || 0));
                      const nwtVal = parseFloat(String(comp.weight || 0));

                      return (
                        <div
                          key={comp.id}
                          onClick={() => {
                            if (isBilledAlready) return;
                            setSelectedComponentIds((prev) => {
                              const next = isSelected ? prev.filter((id) => id !== comp.id) : [...prev, comp.id];
                              setQuantity(next.length || 1);
                              return next;
                            });
                          }}
                          className={`px-2.5 py-1.5 rounded-md border transition-all flex items-center justify-between gap-2 ${
                            isBilledAlready
                              ? 'bg-slate-100/70 border-slate-200 opacity-60 cursor-not-allowed'
                              : isSelected
                              ? 'bg-slate-900 text-white border-slate-900 shadow-2xs cursor-pointer'
                              : 'bg-white border-slate-200 hover:border-slate-400 text-slate-900 cursor-pointer shadow-2xs'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {/* Selection Indicator */}
                            <div
                              className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border transition-colors ${
                                isBilledAlready
                                  ? 'border-slate-300 bg-slate-200'
                                  : isSelected
                                  ? 'border-white bg-white text-slate-900'
                                  : 'border-slate-400 bg-white'
                              }`}
                            >
                              {isSelected && <CheckCircle2 className="w-3 h-3 fill-current" />}
                            </div>

                            {/* Name - HUID - Gross Weight - Net Weight */}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`text-xs font-bold capitalize truncate ${isSelected ? 'text-white' : 'text-slate-900'}`}>
                                  {comp.name}
                                </span>
                                {comp.huid ? (
                                  <span
                                    className={`text-[9px] font-mono px-1.5 py-0.2 rounded border ${
                                      isSelected
                                        ? 'bg-slate-800 text-slate-200 border-slate-700'
                                        : 'bg-slate-100 text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    HUID: {comp.huid}
                                  </span>
                                ) : (
                                  <span className={`text-[9px] font-mono ${isSelected ? 'text-slate-400' : 'text-slate-400'}`}>
                                    HUID: —
                                  </span>
                                )}
                              </div>

                              <div className={`flex items-center gap-2 text-[10px] font-mono mt-0.5 ${isSelected ? 'text-slate-300' : 'text-slate-600'}`}>
                                <span>
                                  Gross: <strong className={isSelected ? 'text-white' : 'text-slate-900'}>{gwtVal.toFixed(3)}g</strong>
                                </span>
                                <span>•</span>
                                <span>
                                  Net: <strong className={isSelected ? 'text-white' : 'text-slate-900'}>{nwtVal.toFixed(3)}g</strong>
                                </span>
                                {comp.purity && (
                                  <>
                                    <span>•</span>
                                    <span>{comp.purity}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Billed or Selection Badge */}
                          <div className="shrink-0">
                            {isBilledAlready ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                Billed #{comp.bill_number || '—'}
                              </span>
                            ) : isSelected ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-white/20 text-white border border-white/30">
                                Selected
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400 hover:text-slate-600 font-medium">
                                Choose
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Selected Pieces Live Totals */}
                  {selectedComponentIds.length > 0 && (
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-950">
                      <span>
                        Selected <strong>{selectedComponentIds.length} piece(s)</strong> for billing
                      </span>
                      <div className="flex items-center gap-3 font-mono text-[11px]">
                        <span>Gross: <strong>{selectedGrossWeight.toFixed(3)}g</strong></span>
                        <span>•</span>
                        <span>Net (Gold Deducted): <strong>{selectedNetWeight.toFixed(3)}g</strong></span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Customer Phone Number & Quantity */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                {/* Customer Phone Number */}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Customer Phone Number
                  </label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      placeholder="e.g. 9876543210"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-800 focus:border-slate-800 text-slate-900 font-mono"
                    />
                  </div>
                </div>

                {/* Quantity Counter */}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Quantity to Bill <span className="text-red-500">*</span>
                  </label>
                  {matchedProduct && matchedProduct.components && matchedProduct.components.length > 0 ? (
                    <div className="h-9 px-3 py-1.5 bg-slate-100 rounded-lg border border-slate-200 flex items-center justify-between text-xs font-mono">
                      <span className="font-bold text-slate-900">{selectedComponentIds.length} piece(s) selected</span>
                      <span className="text-[10px] text-slate-500">Auto from pieces above</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5">
                      <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden bg-white">
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                          className="px-2.5 py-1.5 hover:bg-slate-100 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={matchedProduct ? matchedProduct.quantity : 9999}
                          value={quantity}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/^0+(?=\d)/, '');
                            const num = parseInt(raw);
                            setQuantity(isNaN(num) ? 1 : Math.max(1, num));
                          }}
                          className="w-12 py-1.5 text-center text-xs font-bold bg-transparent focus:outline-none text-slate-900 font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (matchedProduct && quantity >= matchedProduct.quantity) {
                              toast.error(`Cannot exceed available stock (${matchedProduct.quantity})`);
                              return;
                            }
                            setQuantity((q) => q + 1);
                          }}
                          className="px-2.5 py-1.5 hover:bg-slate-100 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                        >
                          +
                        </button>
                      </div>

                      {matchedProduct && (
                        <span className="text-[11px] text-slate-500">
                          Remaining: <strong className="text-slate-800">{Math.max(0, matchedProduct.quantity - quantity)} pcs</strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right Column (4 cols): Product Summary & Confirm */}
            <div className="lg:col-span-4 bg-slate-50/70 rounded-xl border border-slate-200 p-5 space-y-4 shadow-2xs sticky top-6">
              <div className="border-b border-slate-200 pb-2.5">
                <h3 className="text-xs font-semibold text-slate-900">
                  Item Preview &amp; Order
                </h3>
              </div>

              {matchedProduct ? (
                <div className="space-y-3">
                  {/* Verified Badge */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-medium">
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        Tag Verified
                      </span>
                      {matchedProduct.is_diamond && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                          <Gem className="w-3 h-3 text-amber-600" />
                          Diamond
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200">
                      In Stock: {matchedProduct.quantity}
                    </span>
                  </div>

                  {/* Product Details Card */}
                  <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2.5">
                    <div className="flex items-center gap-3">
                      {matchedProduct.primary_image_url ? (
                        <div className="w-14 h-14 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 relative shrink-0">
                          <Image
                            src={getFullImageUrl(matchedProduct.primary_image_url)}
                            alt={matchedProduct.title}
                            fill
                            sizes="56px"
                            className="object-cover"
                            unoptimized
                          />
                        </div>
                      ) : (
                        <div className="w-14 h-14 rounded-lg bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center shrink-0">
                          <Package className="w-5 h-5" />
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <h4 className="font-semibold text-slate-900 text-xs truncate">{matchedProduct.title}</h4>
                        <p className="text-[10px] text-slate-500 font-mono mt-0.5">SKU: {matchedProduct.sku}</p>
                        <p className="text-[10px] text-slate-500 font-mono">Tag: {matchedProduct.tag}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                      <div>
                        <span className="text-slate-400 block text-[10px]">
                          {matchedProduct.components && matchedProduct.components.length > 0 ? 'Selected Net Wt' : 'Net Weight'}
                        </span>
                        <span className="font-mono text-slate-900 font-bold">
                          {matchedProduct.components && matchedProduct.components.length > 0
                            ? `${selectedNetWeight.toFixed(3)} g`
                            : `${matchedProduct.weight} g`}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">
                          {matchedProduct.components && matchedProduct.components.length > 0 ? 'Selected Gross Wt' : 'Gross Weight'}
                        </span>
                        <span className="font-mono text-slate-900 font-bold">
                          {matchedProduct.components && matchedProduct.components.length > 0
                            ? `${selectedGrossWeight.toFixed(3)} g`
                            : `${matchedProduct.gross_weight} g`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Billing Summary List */}
                  <div className="space-y-1.5 pt-1 text-xs border-t border-slate-200">
                    <div className="flex justify-between text-slate-600">
                      <span>Billed Quantity</span>
                      <span className="font-mono font-medium text-slate-900">
                        {matchedProduct.components && matchedProduct.components.length > 0
                          ? `${selectedComponentIds.length} pcs (Pieces)`
                          : `${quantity} pcs`}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Bill Number</span>
                      <span className="font-mono font-medium text-slate-900">{billNumber || '—'}</span>
                    </div>
                    <div className="flex justify-between items-center text-slate-600 gap-2">
                      <span className="shrink-0">Remaining in Stock</span>
                      <span className="font-mono font-medium text-slate-900 text-right text-[11px]">
                        {(() => {
                          if (matchedProduct.components && matchedProduct.components.length > 0) {
                            const comps = matchedProduct.components;
                            const unbilledAfter = comps.filter(
                              (c: any) => !c.is_billed && !selectedComponentIds.includes(c.id)
                            );
                            if (unbilledAfter.length === 0) return '0 (Out of Stock)';

                            const allTypes = Array.from(
                              new Set(comps.map((c: any) => (c.component_type || c.name || 'piece').toLowerCase().trim()))
                            );
                            if (allTypes.length > 1) {
                              const typeCounts: Record<string, number> = {};
                              unbilledAfter.forEach((c: any) => {
                                const t = (c.component_type || c.name || 'piece').toLowerCase().trim();
                                typeCounts[t] = (typeCounts[t] || 0) + 1;
                              });
                              const completeSets = Math.min(...allTypes.map(t => typeCounts[t] || 0));
                              const loosePieces = unbilledAfter.length - (completeSets * allTypes.length);

                              if (completeSets > 0 && loosePieces > 0) {
                                return `${completeSets} set${completeSets > 1 ? 's' : ''} (+ ${loosePieces} loose piece${loosePieces > 1 ? 's' : ''})`;
                              } else if (completeSets > 0) {
                                return `${completeSets} complete set${completeSets > 1 ? 's' : ''}`;
                              } else {
                                return `0 sets (${loosePieces} loose piece${loosePieces > 1 ? 's' : ''} in stock)`;
                              }
                            } else {
                              return `${unbilledAfter.length} pcs in stock`;
                            }
                          }
                          return `${Math.max(0, matchedProduct.quantity - quantity)} pcs`;
                        })()}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-8 text-center space-y-1.5 border border-dashed border-slate-200 rounded-lg p-3 bg-white">
                  <Tag className="w-5 h-5 text-slate-400 mx-auto" />
                  <p className="text-xs font-medium text-slate-700">No Tag Verified</p>
                  <p className="text-[11px] text-slate-400">
                    Enter a tag code on the left and click Verify Tag.
                  </p>
                </div>
              )}

              {/* Submit / Cancel Actions */}
              <div className="space-y-2 pt-1">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-medium text-xs rounded-lg shadow-2xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isSubmitting ? 'Recording Bill...' : (deductQuantity ? 'Confirm Bill & Deduct Stock' : 'Confirm Bill')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('list')}
                  className="w-full py-2 bg-white hover:bg-slate-50 text-slate-700 text-xs rounded-lg border border-slate-200 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {itemToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full border border-zinc-300 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-black">
              <div className="w-10 h-10 rounded-xl bg-zinc-100 border border-zinc-200 flex items-center justify-center">
                <Trash2 className="w-5 h-5 text-black" />
              </div>
              <h3 className="font-bold text-sm text-black">Delete Bill &amp; Restore Stock?</h3>
            </div>

            <p className="text-xs text-zinc-600 leading-relaxed">
              Are you sure you want to delete Bill <strong>#{itemToDelete.bill_number}</strong> for Tag <strong>{itemToDelete.tag}</strong>?
              This will automatically <strong>restore {itemToDelete.quantity} item(s)</strong> back to the product inventory.
            </p>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setItemToDelete(null)}
                disabled={isDeleting}
                className="flex-1 py-2.5 border border-zinc-300 text-black hover:bg-zinc-100 font-bold text-xs rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="flex-1 py-2.5 bg-black hover:bg-zinc-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeleting ? 'Deleting...' : 'Yes, Delete & Restore'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
