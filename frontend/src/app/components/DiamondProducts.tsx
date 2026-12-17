'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Gem,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  CheckCircle2,
  Trash2,
  Edit,
  Eye,
  Globe,
  Loader2,
  Package,
  Layers,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X,
  Sparkles,
  Camera,
  Scale
} from 'lucide-react';
import toast from 'react-hot-toast';
import { adminFetch } from '../utils/api';
import { useConfigStore } from '@/store/configStore';
import { useAdminDataStore } from '@/store/adminDataStore';
import ConfirmModal from '@/modals/ConfirmModal';
import { resolveImageUrl } from '../utils/imageUtils';

// Helper for Image Status Badge
const getImageStatusBadge = (prod: any): { key: 'N' | 'T' | 'Y'; label: string; className: string } => {
  const status = String(prod?.image_status || '').toLowerCase().trim();
  const hasImages = Boolean(
    (Array.isArray(prod?.images) && prod.images.length > 0) || prod?.primary_image_url
  );

  if (hasImages) {
    return {
      key: 'Y',
      label: 'Uploaded',
      className: 'bg-blue-50 text-blue-700 border-blue-200 shadow-2xs font-bold font-mono'
    };
  }
  if (status === 'taken_not_uploaded' || status === 'taken' || status === 't') {
    return {
      key: 'T',
      label: 'Taken, Not Uploaded',
      className: 'bg-amber-50 text-amber-800 border-amber-300 font-bold font-mono shadow-2xs'
    };
  }
  return {
    key: 'N',
    label: 'Not Taken',
    className: 'bg-slate-100 text-slate-400 border-slate-200 font-bold font-mono'
  };
};

export default function DiamondProducts() {
  const router = useRouter();
  const apiBaseUrl = useConfigStore(state => state.apiBaseUrl);
  const API_BASE_URL = `${apiBaseUrl}/admin_panel`;

  // State (backed by Zustand cache so tab switches don't re-fetch)
  const {
    diamondProducts: products,
    diamondTotalPages: totalPages,
    diamondCurrentPage: page,
    diamondTotalCount: totalCount,
    isDiamondsLoaded,
    diamondFilterOptions: filterOptions,
    isDiamondFilterOptionsLoaded,
    setDiamondProducts,
    appendDiamondProducts,
    setDiamondFilterOptions,
  } = useAdminDataStore();

  const setPage = useCallback((p: number) => useAdminDataStore.setState({ diamondCurrentPage: p }), []);
  const setTotalCount = useCallback(
    (updater: number | ((prev: number) => number)) =>
      useAdminDataStore.setState((s) => ({
        diamondTotalCount: typeof updater === 'function' ? updater(s.diamondTotalCount) : updater,
      })),
    []
  );
  const setProducts = useCallback(
    (updater: any[] | ((prev: any[]) => any[])) =>
      useAdminDataStore.setState((s) => ({
        diamondProducts: typeof updater === 'function' ? updater(s.diamondProducts) : updater,
      })),
    []
  );

  const [isLoading, setIsLoading] = useState(!isDiamondsLoaded);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const infiniteScrollSentinelRef = useRef<HTMLDivElement | null>(null);
  const [pageSize, setPageSize] = useState(20);
  const hasMountedRef = useRef(false);

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [filterShape, setFilterShape] = useState('');
  const [filterCert, setFilterCert] = useState('');
  const [filterPurity, setFilterPurity] = useState('');
  const [filterChecked, setFilterChecked] = useState('');
  const [filterWebsite, setFilterWebsite] = useState('');
  const [filterItem, setFilterItem] = useState('');

  // Selection
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Action Modals & Loading
  const [deleteProductId, setDeleteProductId] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pushProductId, setPushProductId] = useState<number | null>(null);
  const [removeProductId, setRemoveProductId] = useState<number | null>(null);
  const [pushingId, setPushingId] = useState<number | null>(null);
  const [updatingCheckedId, setUpdatingCheckedId] = useState<number | null>(null);
  const [isVerifyingWebsite, setIsVerifyingWebsite] = useState(false);
  const [isBulkWebsiteLoading, setIsBulkWebsiteLoading] = useState(false);

  // Drag Scroll Refs
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const [isHoldingTable, setIsHoldingTable] = useState(false);

  const startDrag = (
    e: React.MouseEvent,
    ref: React.RefObject<HTMLDivElement | null>,
    setIsHolding: (val: boolean) => void
  ) => {
    const slider = ref.current;
    if (!slider) return;
    setIsHolding(true);
    const startX = e.pageX - slider.offsetLeft;
    const scrollLeft = slider.scrollLeft;

    const onMouseMove = (moveEvent: MouseEvent) => {
      moveEvent.preventDefault();
      const x = moveEvent.pageX - slider.offsetLeft;
      const walk = (x - startX) * 1.5;
      slider.scrollLeft = scrollLeft - walk;
    };

    const onMouseUp = () => {
      setIsHolding(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Fetch Filter Options (cached in Zustand)
  useEffect(() => {
    if (isDiamondFilterOptionsLoaded) return;
    const fetchOptions = async () => {
      try {
        const res = await adminFetch(`${API_BASE_URL}/diamond-products/filter-options/`);
        if (res.ok) {
          const raw = await res.json();
          const data = raw?.data && typeof raw.data === 'object' ? raw.data : raw;
          setDiamondFilterOptions({
            items: data.items || [],
            shapes: data.shapes || ['Round', 'Princess', 'Pears', 'Baguette', 'Marquise'],
            certificates: data.certificates || ['IGI', 'GIA'],
            purities: data.purities || ['18K', '14K'],
            collections: data.collections || []
          });
        }
      } catch (err) {
        console.error(err);
      }
    };
    fetchOptions();
  }, [API_BASE_URL, isDiamondFilterOptionsLoaded, setDiamondFilterOptions]);

  // Fetch Products
  const fetchDiamondProducts = useCallback(
    async (targetPage = 1, query = activeSearch, purityOverride?: string, isAppend = false) => {
      if (isAppend) {
        setIsLoadingMore(true);
      } else {
        setIsLoading(targetPage === 1);
        setIsRefreshing(true);
      }
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          page_size: String(pageSize)
        });

        if (query.trim()) params.set('q', query.trim());
        if (filterItem) params.set('item', filterItem);
        if (filterShape) params.set('shape', filterShape);
        if (filterCert) params.set('certificate', filterCert);

        const currentPurity = purityOverride !== undefined ? purityOverride : filterPurity;
        if (currentPurity) params.set('purity', currentPurity);

        if (filterChecked) params.set('is_checked', filterChecked);
        if (filterWebsite) params.set('is_on_website', filterWebsite);

        const res = await adminFetch(`${API_BASE_URL}/diamond-products/?${params.toString()}`);
        if (res.ok) {
          const raw = await res.json();
          // Support both CustomJSONRenderer { success: true, data: { results: [...] } }
          // and direct DRF paginated structure { results: [...], count: ... }
          const payload = raw?.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw;
          const list = Array.isArray(payload) ? payload : (payload.results || raw.results || []);
          const count = payload.count ?? raw.count ?? list.length;
          const totalPages = payload.total_pages ?? raw.total_pages ?? 1;
          const currentPage = payload.current_page ?? raw.current_page ?? targetPage;

          if (isAppend) {
            appendDiamondProducts(list, totalPages, currentPage, count);
          } else {
            setDiamondProducts(list, totalPages, currentPage, count);
          }
        } else {
          toast.error('Failed to load diamond products');
        }
      } catch (err: any) {
        toast.error(`Error loading diamonds: ${err.message || 'Network error'}`);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
        setIsLoadingMore(false);
      }
    },
    [API_BASE_URL, activeSearch, filterItem, filterShape, filterCert, filterPurity, filterChecked, filterWebsite, pageSize, setDiamondProducts, appendDiamondProducts]
  );

  useEffect(() => {
    const hasFilters = Boolean(activeSearch || filterItem || filterShape || filterCert || filterPurity || filterChecked || filterWebsite);
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (isDiamondsLoaded && !hasFilters) {
        setIsLoading(false);
        return;
      }
    }
    fetchDiamondProducts(1, activeSearch);
  }, [fetchDiamondProducts, isDiamondsLoaded, activeSearch, filterItem, filterShape, filterCert, filterPurity, filterChecked, filterWebsite]);

  // Infinite scroll trigger when scrolling near bottom
  useEffect(() => {
    const sentinel = infiniteScrollSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      entries => {
        const first = entries[0];
        if (
          first.isIntersecting &&
          !isLoading &&
          !isLoadingMore &&
          !isRefreshing &&
          page < totalPages
        ) {
          fetchDiamondProducts(page + 1, activeSearch, undefined, true);
        }
      },
      { rootMargin: '300px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [isLoading, isLoadingMore, isRefreshing, page, totalPages, activeSearch, fetchDiamondProducts]);

  // Search trigger
  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setActiveSearch(searchQuery);
    setPage(1);
    fetchDiamondProducts(1, searchQuery);
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setActiveSearch('');
    setFilterItem('');
    setFilterShape('');
    setFilterCert('');
    setFilterPurity('');
    setFilterChecked('');
    setFilterWebsite('');
    setPage(1);
    fetchDiamondProducts(1, '', '');
  };

  // Aggregated Counts for Header Bar
  const stats = useMemo(() => {
    let count18k = 0;
    let weight18k = 0;
    let count14k = 0;
    let weight14k = 0;
    let totalNetWeight = 0;
    let totalDiamondCts = 0;

    products.forEach((p: any) => {
      const pPurity = String(p.purity || p.components?.[0]?.purity || '').toUpperCase();
      const nwt = parseFloat(p.weight || 0) || 0;
      totalNetWeight += nwt;

      if (pPurity.includes('18')) {
        count18k += 1;
        weight18k += nwt;
      } else if (pPurity.includes('14')) {
        count14k += 1;
        weight14k += nwt;
      }

      // Diamond carats
      const seenDiaIds = new Set<string | number>();
      if (Array.isArray(p.components)) {
        p.components.forEach((c: any) => {
          if (Array.isArray(c.diamonds)) {
            c.diamonds.forEach((d: any) => {
              if (d.id) seenDiaIds.add(d.id);
              totalDiamondCts += parseFloat(d.weight || 0) || 0;
            });
          }
        });
      }
      if (Array.isArray(p.diamonds)) {
        p.diamonds.forEach((d: any) => {
          if (d.id && seenDiaIds.has(d.id)) return;
          if (d.component && (p.components || []).some((c: any) => c.id === d.component)) return;
          totalDiamondCts += parseFloat(d.weight || 0) || 0;
        });
      }
    });

    return {
      count18k,
      weight18k,
      count14k,
      weight14k,
      totalNetWeight,
      totalDiamondCts
    };
  }, [products]);

  // Toggle Checked in Stock
  const handleToggleChecked = async (id: number, currentVal: boolean) => {
    setUpdatingCheckedId(id);
    try {
      const res = await adminFetch(`${API_BASE_URL}/diamond-products/${id}/toggle-checked/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_checked: !currentVal })
      });
      if (res.ok) {
        const data = await res.json();
        setProducts(prev =>
          prev.map(p =>
            p.id === id ? { ...p, is_checked: data.is_checked, checked_at: data.checked_at } : p
          )
        );
        toast.success(data.is_checked ? 'Marked as checked in stock ✓' : 'Marked as unchecked');
      }
    } catch (err) {
      toast.error('Failed to toggle checked status');
    } finally {
      setUpdatingCheckedId(null);
    }
  };

  // Delete Diamond Product
  const executeDelete = async () => {
    if (!deleteProductId) return;
    setIsDeleting(true);
    try {
      const res = await adminFetch(`${API_BASE_URL}/diamond-products/${deleteProductId}/`, {
        method: 'DELETE'
      });
      if (res.ok) {
        toast.success('Diamond product deleted successfully');
        setProducts(prev => prev.filter(p => p.id !== deleteProductId));
        setSelectedIds(prev => prev.filter(id => id !== deleteProductId));
        setTotalCount(prev => Math.max(0, prev - 1));
      } else {
        toast.error('Failed to delete diamond product');
      }
    } catch (err) {
      toast.error('Error deleting product');
    } finally {
      setIsDeleting(false);
      setDeleteProductId(null);
    }
  };

  // Website Actions
  const executePushToWebsite = async (id: number) => {
    const prod = products.find(p => p.id === id);
    if (!prod) return;
    setPushProductId(null);
    setPushingId(prod.id);
    const toastId = `push-diamond-${prod.id}`;
    try {
      toast.loading(`Pushing Diamond ${prod.tag} to website...`, { id: toastId });
      const res = await adminFetch(`${API_BASE_URL}/diamond-products/${prod.id}/push-website/`, {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok && data.success !== false) {
        toast.success(`Diamond ${prod.tag} published on website!`, { id: toastId });
        setProducts(prev => prev.map(p => (p.id === prod.id ? { ...p, is_on_website: true } : p)));
      } else {
        toast.error(data.error || data.message || 'Failed to push to website', { id: toastId });
      }
    } catch (err: any) {
      toast.error(`Network error: ${err.message || 'Push failed'}`, { id: toastId });
    } finally {
      setPushingId(null);
    }
  };

  const executeRemoveFromWebsite = async (id: number) => {
    const prod = products.find(p => p.id === id);
    if (!prod) return;
    setRemoveProductId(null);
    setPushingId(prod.id);
    const toastId = `rem-diamond-${prod.id}`;
    try {
      toast.loading(`Removing Diamond ${prod.tag} from website...`, { id: toastId });
      const res = await adminFetch(`${API_BASE_URL}/diamond-products/${prod.id}/remove-website/`, {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok && data.success !== false) {
        toast.success(`Diamond ${prod.tag} removed from website`, { id: toastId });
        setProducts(prev => prev.map(p => (p.id === prod.id ? { ...p, is_on_website: false } : p)));
      } else {
        toast.error(data.error || data.message || 'Failed to remove from website', { id: toastId });
      }
    } catch (err: any) {
      toast.error(`Network error: ${err.message || 'Removal failed'}`, { id: toastId });
    } finally {
      setPushingId(null);
    }
  };

  // Bulk Website Push/Remove
  const handleBulkWebsiteAction = async (action: 'push' | 'remove') => {
    if (selectedIds.length === 0) return;
    setIsBulkWebsiteLoading(true);
    const isPush = action === 'push';
    const toastId = 'bulk-diamond-web';
    toast.loading(isPush ? 'Pushing selected diamonds to website...' : 'Removing selected diamonds from website...', {
      id: toastId
    });
    try {
      const res = await adminFetch(`${API_BASE_URL}/diamond-products/bulk-push-website/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_ids: selectedIds,
          is_on_website: isPush
        })
      });
      const data = await res.json();
      if (res.ok && data.success !== false) {
        toast.success(
          data.message || `${isPush ? 'Pushed' : 'Removed'} ${selectedIds.length} diamonds on website`,
          { id: toastId }
        );
        setProducts(prev =>
          prev.map(p => (selectedIds.includes(p.id) ? { ...p, is_on_website: isPush } : p))
        );
        setSelectedIds([]);
      } else {
        toast.error(data.error || 'Failed to update website status', { id: toastId });
      }
    } catch (err: any) {
      toast.error(`Error: ${err.message || 'Network request failed'}`, { id: toastId });
    } finally {
      setIsBulkWebsiteLoading(false);
    }
  };

  // Verify Website Existence
  const handleVerifyWebsiteSync = async () => {
    setIsVerifyingWebsite(true);
    const toastId = 'verify-diamond-sync';
    try {
      toast.loading('Checking website server for diamond existence & deleted items...', { id: toastId });
      const payload = {
        product_ids: products.map(p => p.id),
        tags: products.map(p => p.tag).filter(Boolean)
      };
      const res = await adminFetch(`${API_BASE_URL}/diamond-products/verify-website-existence/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok && data.success !== false) {
        if (data.status_map) {
          setProducts(prev =>
            prev.map(p => {
              const tag = (p.tag || '').trim();
              if (tag in data.status_map) {
                return { ...p, is_on_website: Boolean(data.status_map[tag]) };
              }
              return p;
            })
          );
        }
        toast.success(`Verified diamonds with website server!`, { id: toastId });
      } else {
        toast.error(data.error || 'Website verification failed', { id: toastId });
      }
    } catch (err: any) {
      toast.error(`Verification error: ${err.message || 'Could not connect to website server'}`, { id: toastId });
    } finally {
      setIsVerifyingWebsite(false);
    }
  };

  const activeFiltersCount = [filterItem, filterShape, filterCert, filterPurity, filterChecked, filterWebsite].filter(
    Boolean
  ).length;

  return (
    <div className="px-4 pt-2 w-full flex-grow flex flex-col relative min-h-screen space-y-3 pb-12">
      {/* ── 1. UNIFIED PURITY & WEIGHTS HEADER BAR (MATCHING PRODUCTS PAGE) ── */}
      <div className="flex items-stretch divide-x divide-slate-200 bg-white border border-slate-200 rounded-lg text-xs w-full shadow-2xs select-none overflow-hidden">
        {/* Leading Pill */}
        <div className="px-4 py-1.5 shrink-0 flex items-center justify-center font-black uppercase tracking-wider text-xs bg-amber-500 text-slate-950">
          Diamonds
        </div>

        {/* Breakdown for 18K, 14K, and Totals */}
        <div className="grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-slate-200 flex-1 py-1">
          {/* 18K Pill */}
          <button
            type="button"
            onClick={() => {
              const next = filterPurity === '18K' ? '' : '18K';
              setFilterPurity(next);
              setPage(1);
              fetchDiamondProducts(1, activeSearch, next);
            }}
            className={`flex items-center justify-center gap-1.5 py-1 px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
              filterPurity === '18K' ? 'bg-amber-50 text-amber-900 font-black ring-1 ring-inset ring-amber-300' : 'text-slate-600'
            }`}
            title="Click to filter 18K Diamond products"
          >
            <span className="font-bold text-slate-500 text-[11px] uppercase tracking-wider">18k:</span>
            <span className="font-black text-slate-900 font-mono text-xs">{stats.count18k}</span>
            <span className="text-slate-300">|</span>
            <span className="font-bold text-amber-800 font-mono text-xs">
              {stats.weight18k.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
            </span>
          </button>

          {/* 14K Pill */}
          <button
            type="button"
            onClick={() => {
              const next = filterPurity === '14K' ? '' : '14K';
              setFilterPurity(next);
              setPage(1);
              fetchDiamondProducts(1, activeSearch, next);
            }}
            className={`flex items-center justify-center gap-1.5 py-1 px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
              filterPurity === '14K' ? 'bg-amber-50 text-amber-900 font-black ring-1 ring-inset ring-amber-300' : 'text-slate-600'
            }`}
            title="Click to filter 14K Diamond products"
          >
            <span className="font-bold text-slate-500 text-[11px] uppercase tracking-wider">14k:</span>
            <span className="font-black text-slate-900 font-mono text-xs">{stats.count14k}</span>
            <span className="text-slate-300">|</span>
            <span className="font-bold text-amber-800 font-mono text-xs">
              {stats.weight14k.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
            </span>
          </button>

          {/* Total Net Weight */}
          <div className="flex items-center justify-center gap-1.5 py-1 px-2.5 text-slate-600 w-full">
            <span className="font-bold text-slate-500 text-[11px] uppercase tracking-wider">Total Net Wt:</span>
            <span className="font-bold text-amber-900 font-mono text-xs">
              {stats.totalNetWeight.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
            </span>
          </div>

          {/* Total Items & Diamonds */}
          <button
            type="button"
            onClick={() => {
              if (filterPurity) {
                setFilterPurity('');
                setPage(1);
                fetchDiamondProducts(1, activeSearch, '');
              }
            }}
            className={`flex items-center justify-center gap-1.5 py-1 px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
              !filterPurity ? 'bg-amber-50/50 text-slate-900 font-bold' : 'text-slate-600'
            }`}
            title="Click to view all diamond products"
          >
            <span className="font-bold text-slate-500 text-[11px] uppercase tracking-wider">Total:</span>
            <span className="font-black text-slate-900 font-mono text-xs">{totalCount} Items</span>
            <span className="text-slate-300">|</span>
            <span className="font-black text-amber-950 font-mono text-xs">
              {stats.totalDiamondCts.toFixed(3)} cts
            </span>
          </button>
        </div>
      </div>

      {/* ── 2. RESPONSIVE SEARCH & ACTION BAR ── */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full">
        {/* Quick action buttons */}
        <div className="flex items-center gap-2 shrink-0">
          {selectedIds.length > 0 ? (
            <div className="flex items-center gap-2 bg-slate-900 text-white px-3 py-1.5 rounded-xl shadow-md border border-slate-700">
              <span className="text-xs font-bold text-amber-400 font-mono">{selectedIds.length} Selected</span>
              <button
                type="button"
                onClick={() => handleBulkWebsiteAction('push')}
                disabled={isBulkWebsiteLoading}
                className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-1 px-3 text-xs rounded-lg transition-all shadow-xs active:scale-95 whitespace-nowrap cursor-pointer disabled:opacity-50"
                title="Push selected diamond products to website"
              >
                <Globe className="w-3.5 h-3.5" /> Push to Web
              </button>
              <button
                type="button"
                onClick={() => handleBulkWebsiteAction('remove')}
                disabled={isBulkWebsiteLoading}
                className="inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold py-1 px-3 text-xs rounded-lg transition-all shadow-xs active:scale-95 whitespace-nowrap cursor-pointer disabled:opacity-50"
                title="Remove selected diamond products from website"
              >
                <Trash2 className="w-3.5 h-3.5" /> Remove from Web
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-white px-2 py-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> Cancel
              </button>
            </div>
          ) : (
            <Link
              href="/diamond/new"
              className="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-1.5 px-3.5 text-xs rounded-lg transition-all shadow-xs active:scale-95 whitespace-nowrap cursor-pointer h-[36px]"
            >
              <Plus className="w-3.5 h-3.5 text-slate-950" /> Add Diamond
            </Link>
          )}
        </div>

        {/* Search Input Bar */}
        <div className="flex items-center relative flex-1 min-w-[240px]">
          <form onSubmit={handleSearchSubmit} className="relative flex-1 flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="text"
              placeholder="Search diamond database by Tag, Item, Certificate, Shape, HUID..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="bg-white border border-gray-300 border-r-0 rounded-l-xl pl-9 pr-3 py-2 text-xs text-slate-800 placeholder-slate-400 outline-none focus:border-amber-500 min-w-0 flex-1 h-[36px] shadow-2xs font-medium"
            />
          </form>

          {/* Filter Toggle button */}
          <button
            type="button"
            onClick={() => setIsFiltersOpen(prev => !prev)}
            className={`border-y border-gray-300 px-3 text-xs font-semibold h-[36px] flex items-center gap-1.5 transition-colors cursor-pointer border-l ${
              isFiltersOpen || activeFiltersCount > 0
                ? 'bg-amber-500 text-slate-950 font-bold border-amber-500'
                : 'bg-white hover:bg-slate-50 text-slate-700'
            }`}
            title="Toggle Filters"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold">Filters</span>
            {activeFiltersCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-slate-950 text-white text-[10px] flex items-center justify-center font-bold">
                {activeFiltersCount}
              </span>
            )}
          </button>

          {/* Search Button */}
          <button
            type="button"
            onClick={() => handleSearchSubmit()}
            className="bg-blue-600 hover:bg-blue-500 text-white font-bold px-3.5 text-xs rounded-r-xl transition-all shadow-xs active:scale-95 border border-blue-600 border-l-0 whitespace-nowrap shrink-0 cursor-pointer h-[36px] flex items-center justify-center"
          >
            Search
          </button>
        </div>



        {/* Refresh and Reset Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => fetchDiamondProducts(page)}
            disabled={isRefreshing}
            title="Refresh Diamond Products"
            className="p-2 bg-gray-100 hover:bg-gray-200 text-slate-700 rounded-xl transition-all shadow-xs active:scale-95 border border-gray-300 disabled:opacity-50 shrink-0 h-[36px] w-[36px] flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-amber-600' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleResetFilters}
            className="bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold px-3 text-xs rounded-xl transition-all shadow-2xs active:scale-95 border border-rose-200 whitespace-nowrap shrink-0 h-[36px] flex items-center justify-center cursor-pointer"
            title="Reset all filters and search"
          >
            ✕ Reset
          </button>
        </div>
      </div>

      {/* ── 3. ADVANCED SEARCH & FILTER BOX ── */}
      {isFiltersOpen && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 shadow-xs space-y-2.5 animate-in fade-in duration-150">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" /> Filter Diamond Inventory
            </span>
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs text-rose-600 hover:text-rose-800 font-bold underline cursor-pointer"
            >
              Clear all filters
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {/* Item Filter */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Item</label>
              <select
                value={filterItem}
                onChange={e => setFilterItem(e.target.value)}
                className="w-full text-xs bg-white border border-slate-300 rounded-lg p-1.5 font-medium outline-none"
              >
                <option value="">All Items</option>
                {filterOptions.items.map(it => (
                  <option key={it} value={it}>
                    {it}
                  </option>
                ))}
              </select>
            </div>

            {/* Shape Filter */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Shape</label>
              <select
                value={filterShape}
                onChange={e => setFilterShape(e.target.value)}
                className="w-full text-xs bg-white border border-slate-300 rounded-lg p-1.5 font-medium outline-none"
              >
                <option value="">All Shapes</option>
                {filterOptions.shapes.map(sh => (
                  <option key={sh} value={sh}>
                    {sh}
                  </option>
                ))}
              </select>
            </div>

            {/* Certificate Filter */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Certificate</label>
              <select
                value={filterCert}
                onChange={e => setFilterCert(e.target.value)}
                className="w-full text-xs bg-white border border-slate-300 rounded-lg p-1.5 font-medium outline-none"
              >
                <option value="">All Certificates</option>
                {filterOptions.certificates.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* Purity Filter */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Gold Purity</label>
              <select
                value={filterPurity}
                onChange={e => setFilterPurity(e.target.value)}
                className="w-full text-xs bg-white border border-slate-300 rounded-lg p-1.5 font-medium outline-none"
              >
                <option value="">All Purities</option>
                <option value="18K">18K Gold</option>
                <option value="14K">14K Gold</option>
              </select>
            </div>

            {/* Checked Filter */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Checked in Stock</label>
              <select
                value={filterChecked}
                onChange={e => setFilterChecked(e.target.value)}
                className="w-full text-xs bg-white border border-slate-300 rounded-lg p-1.5 font-medium outline-none"
              >
                <option value="">All</option>
                <option value="true">Checked</option>
                <option value="false">Unchecked</option>
              </select>
            </div>

            {/* Website Status Filter */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Website Status</label>
              <select
                value={filterWebsite}
                onChange={e => setFilterWebsite(e.target.value)}
                className="w-full text-xs bg-white border border-slate-300 rounded-lg p-1.5 font-medium outline-none"
              >
                <option value="">All</option>
                <option value="true">Live on Website (Y)</option>
                <option value="false">Not on Website (N)</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. DIAMOND PRODUCTS TABLE (MATCHING PRODUCTS PAGE UI) ── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center space-y-3">
            <RefreshCw className="w-8 h-8 text-amber-500 animate-spin mx-auto" />
            <p className="text-xs font-bold text-slate-700 font-mono">Loading Diamond Products...</p>
          </div>
        ) : products.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Gem className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="text-sm font-bold text-slate-900">No diamond products found</h3>
            <p className="text-xs text-slate-500">Get started by creating your first diamond catalogue piece.</p>
            <Link
              href="/diamond/new"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Add Diamond</span>
            </Link>
          </div>
        ) : (
          <div
            ref={tableScrollRef}
            onMouseDown={e => startDrag(e, tableScrollRef, setIsHoldingTable)}
            className={`overflow-x-auto w-full select-none touch-pan-x ${
              isHoldingTable ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <table className="w-full text-left text-xs min-w-[1100px] border-collapse table-auto">
              {/* Table Header: Checkbox, Tag Code, Item, Checked, Quantity, GWT, NWT, Stone Wt, Diamond Stone Wt, Website, Image, Bill No, Action */}
              <thead className="bg-slate-900 text-slate-100 font-bold text-[11px] uppercase tracking-wider border-b border-slate-800">
                <tr>
                  {/* 1. Checkbox */}
                  <th className="px-2 py-2.5 w-9 text-center align-middle">
                    <input
                      type="checkbox"
                      checked={products.length > 0 && selectedIds.length === products.length}
                      onChange={e => {
                        if (e.target.checked) setSelectedIds(products.map(p => p.id));
                        else setSelectedIds([]);
                      }}
                      className="w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500 border-slate-300 cursor-pointer align-middle"
                      title="Select All"
                    />
                  </th>

                  {/* 2. Tag Code */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-left align-middle min-w-[80px]">Tag Code</th>

                  {/* 3. Item */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-left align-middle min-w-[100px]">Item</th>

                  {/* 4. Checked */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-center align-middle min-w-[85px]">Checked</th>

                  {/* 5. Quantity */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-center align-middle min-w-[50px]">Qty</th>

                  {/* 6. GWT (Gross Weight) */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-right align-middle min-w-[70px]">GWT</th>

                  {/* 7. NWT (Net Metal Weight) */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-right align-middle min-w-[70px]">NWT</th>

                  {/* 8. Stone Weight (Colored) */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-right align-middle min-w-[85px]">Stone Wt</th>

                  {/* 9. Diamond Stone Weight */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-right align-middle min-w-[110px]">Diamond Wt</th>

                  {/* 10. Website */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-center align-middle min-w-[75px]">Website</th>

                  {/* 11. Image */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-center align-middle min-w-[60px]">Image</th>

                  {/* 12. Bill No */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-center align-middle min-w-[75px]">Bill No</th>

                  {/* 13. Actions (Sticky Right) */}
                  <th className="px-2 py-2.5 whitespace-nowrap text-right align-middle min-w-[80px] sticky right-0 bg-slate-900 shadow-[-4px_0_8px_-2px_rgba(0,0,0,0.3)] z-20">
                    Actions
                  </th>
                </tr>
              </thead>

              {/* Table Body */}
              <tbody className="divide-y divide-slate-200">
                {products.map(prod => {
                  const comps = Array.isArray(prod.components) ? prod.components : [];
                  const gwt = parseFloat(prod.gross_weight) || 0;
                  const nwt = parseFloat(prod.weight) || 0;

                  // 1. Colored stones weight
                  let totalStoneWeightCts = 0;
                  const seenStoneIds = new Set<string | number>();
                  comps.forEach((c: any) => {
                    if (Array.isArray(c.stones)) {
                      c.stones.forEach((s: any) => {
                        if (s.id) seenStoneIds.add(s.id);
                        const w = parseFloat(s.weight) || 0;
                        totalStoneWeightCts += s.weight_unit === 'gm' ? w * 5 : w;
                      });
                    }
                  });
                  if (Array.isArray(prod.stones)) {
                    prod.stones.forEach((s: any) => {
                      if (s.id && seenStoneIds.has(s.id)) return;
                      if (s.component && comps.some((c: any) => c.id === s.component)) return;
                      const w = parseFloat(s.weight) || 0;
                      totalStoneWeightCts += s.weight_unit === 'gm' ? w * 5 : w;
                    });
                  }

                  // 2. Diamond stone weight & shapes
                  let totalDiaCts = 0;
                  const shapes: string[] = [];
                  const seenRowDiaIds = new Set<string | number>();
                  comps.forEach((c: any) => {
                    if (Array.isArray(c.diamonds)) {
                      c.diamonds.forEach((d: any) => {
                        if (d.id) seenRowDiaIds.add(d.id);
                        totalDiaCts += parseFloat(d.weight) || 0;
                        if (d.shape && !shapes.includes(d.shape)) shapes.push(d.shape);
                      });
                    }
                  });
                  if (Array.isArray(prod.diamonds)) {
                    prod.diamonds.forEach((d: any) => {
                      if (d.id && seenRowDiaIds.has(d.id)) return;
                      if (d.component && comps.some((c: any) => c.id === d.component)) return;
                      totalDiaCts += parseFloat(d.weight) || 0;
                      if (d.shape && !shapes.includes(d.shape)) shapes.push(d.shape);
                    });
                  }

                  // 3. Bill Numbers
                  const billNums: string[] = [];
                  if (Array.isArray(prod.billed_records)) {
                    prod.billed_records.forEach((r: any) => {
                      const bn = String(r.bill_number || '').trim();
                      if (bn && !billNums.includes(bn)) billNums.push(bn);
                    });
                  }
                  if (prod.latest_bill_number) {
                    const lb = String(prod.latest_bill_number).trim();
                    if (lb && !billNums.includes(lb)) billNums.push(lb);
                  }

                  const isSelected = selectedIds.includes(prod.id);

                  return (
                    <tr
                      key={prod.id}
                      className={`group transition-colors duration-150 border-b border-slate-200/80 ${
                        isSelected ? 'bg-amber-50/80 hover:bg-amber-100/70' : 'hover:bg-slate-50/90 bg-white'
                      }`}
                    >
                      {/* 1. Checkbox */}
                      <td className="px-1.5 py-2 w-9 text-center align-middle">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {
                            setSelectedIds(prev =>
                              prev.includes(prod.id) ? prev.filter(x => x !== prod.id) : [...prev, prod.id]
                            );
                          }}
                          className="w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500 border-slate-300 cursor-pointer align-middle"
                        />
                      </td>

                      {/* 2. Tag Code (Starts with D) */}
                      <td className="px-2 py-2 whitespace-nowrap align-middle min-w-[80px]">
                        {(() => {
                          const comps = Array.isArray(prod.components) ? prod.components : [];
                          const pieceTags = comps.map((c: any) => (c.tag || '').trim()).filter(Boolean);
                          const primaryTag = prod.tag || (pieceTags.length > 0 ? pieceTags[0] : '—');
                          return (
                            <div className="flex flex-col gap-0.5">
                              <span className="font-mono font-bold text-xs text-amber-950 bg-amber-50 border border-amber-300 px-1.5 py-0.5 rounded shadow-2xs inline-block w-fit">
                                {primaryTag}
                              </span>
                              {pieceTags.length > 0 && !(pieceTags.length === 1 && pieceTags[0] === prod.tag) && (
                                <span className="text-[10px] text-slate-500 font-mono truncate max-w-[110px]" title={`Piece tags: ${pieceTags.join(', ')}`}>
                                  {pieceTags.join(', ')}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* 3. Item */}
                      <td className="px-2 py-2 min-w-[100px] max-w-[150px] align-middle">
                        <span
                          className="font-bold text-xs text-slate-900 truncate block"
                          title={prod.item || prod.title}
                        >
                          {prod.item || prod.title || 'Diamond Piece'}
                        </span>
                      </td>

                      {/* 4. Checked in Stock */}
                      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[85px]">
                        {updatingCheckedId === prod.id ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300 animate-pulse">
                            <RefreshCw className="w-2.5 h-2.5 animate-spin text-amber-700" />
                            <span>Updating...</span>
                          </span>
                        ) : (
                          <div className="flex flex-col items-center justify-center">
                            <button
                              type="button"
                              onClick={() => handleToggleChecked(prod.id, Boolean(prod.is_checked))}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer border ${
                                prod.is_checked
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                                  : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 hover:text-slate-700'
                              }`}
                              title={
                                prod.is_checked
                                  ? `Verified: ${prod.checked_at ? new Date(prod.checked_at).toLocaleDateString('en-GB') : ''}`
                                  : 'Click to mark checked in stock'
                              }
                            >
                              <CheckCircle2
                                className={`w-3 h-3 ${prod.is_checked ? 'text-emerald-600' : 'text-slate-400'}`}
                              />
                              <span>{prod.is_checked ? 'Checked' : 'Unchecked'}</span>
                            </button>
                            {prod.is_checked && prod.checked_at && (
                              <span className="text-[9px] text-slate-500 font-mono mt-0.5 leading-none block whitespace-nowrap">
                                {(() => {
                                  try {
                                    const d = new Date(prod.checked_at);
                                    return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB');
                                  } catch {
                                    return '';
                                  }
                                })()}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* 5. Quantity */}
                      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[50px] font-mono font-bold text-xs text-slate-900">
                        {prod.quantity !== null && prod.quantity !== undefined ? prod.quantity : 1}
                      </td>

                      {/* 6. GWT (Gross Weight) */}
                      <td className="px-2 py-2 whitespace-nowrap text-right font-mono text-xs font-bold text-slate-900 align-middle min-w-[70px]">
                        {gwt > 0 ? `${gwt.toFixed(3)} g` : '—'}
                      </td>

                      {/* 7. NWT (Net Weight) */}
                      <td className="px-2 py-2 whitespace-nowrap text-right font-mono text-xs font-bold text-slate-900 align-middle min-w-[70px]">
                        {nwt > 0 ? `${nwt.toFixed(3)} g` : '—'}
                      </td>

                      {/* 8. Stone Weight (Colored) */}
                      <td className="px-2 py-2 whitespace-nowrap text-right font-mono text-xs font-semibold text-slate-800 align-middle min-w-[85px]">
                        {totalStoneWeightCts > 0 ? (
                          <span>{totalStoneWeightCts.toFixed(3)} cts</span>
                        ) : (
                          <span className="text-slate-400 font-mono">—</span>
                        )}
                      </td>

                      {/* 9. Diamond Stone Weight */}
                      <td className="px-2 py-2 whitespace-nowrap text-right align-middle min-w-[110px]">
                        {totalDiaCts > 0 ? (
                          <div className="flex flex-col items-end gap-0.5">
                            <span className="font-mono text-xs font-black text-amber-950">
                              {totalDiaCts.toFixed(3)} cts
                            </span>
                            {shapes.length > 0 && (
                              <span
                                className="text-[10px] text-slate-500 font-medium truncate max-w-[100px]"
                                title={shapes.join(', ')}
                              >
                                {shapes.join(', ')}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 font-mono text-xs">—</span>
                        )}
                      </td>

                      {/* 10. Website Status (Clean Badge, No Push Button) */}
                      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[60px]">
                        {prod.is_on_website ? (
                          <span
                            className="inline-flex items-center justify-center w-6 h-6 rounded-md text-xs font-bold font-mono bg-emerald-50 text-emerald-700 border border-emerald-300 shadow-2xs"
                            title="Live on Website: Yes (Y)"
                          >
                            Y
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center justify-center w-6 h-6 rounded-md text-xs font-bold font-mono bg-slate-100 text-slate-400 border border-slate-200"
                            title="Not on Website: No (N)"
                          >
                            N
                          </span>
                        )}
                      </td>

                      {/* 11. Image (Y / N / T) */}
                      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[60px]">
                        {(() => {
                          const img = getImageStatusBadge(prod);
                          return (
                            <span
                              className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-xs border ${img.className}`}
                              title={`Image: ${img.label} (${img.key})`}
                            >
                              {img.key}
                            </span>
                          );
                        })()}
                      </td>

                      {/* 12. Bill No */}
                      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[75px] font-mono text-[11px] font-semibold text-slate-900">
                        {billNums.length > 0 ? (
                          <span title={billNums.map(b => `#${b}`).join(', ')}>
                            #{billNums[0]}
                            {billNums.length > 1 ? ` (+${billNums.length - 1})` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400 font-mono text-xs">—</span>
                        )}
                      </td>

                      {/* 13. Actions (Sticky Right Column) */}
                      <td
                        className={`px-2 py-2 text-right whitespace-nowrap align-middle sticky right-0 transition-colors z-10 ${
                          isSelected
                            ? 'bg-amber-50/95 group-hover:bg-amber-100/90'
                            : 'bg-white/95 group-hover:bg-slate-50/95'
                        } border-l border-slate-200/70 shadow-[-4px_0_8px_-2px_rgba(0,0,0,0.05)] min-w-[80px]`}
                      >
                        <div className="flex items-center justify-end gap-1">
                          <Link
                            href={`/diamond/view?id=${prod.id}`}
                            className="p-1 text-blue-600 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors inline-flex items-center justify-center cursor-pointer"
                            title="View Diamond Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Link>
                          <Link
                            href={`/diamond/edit?id=${prod.id}`}
                            className="p-1 text-amber-600 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-colors inline-flex items-center justify-center cursor-pointer"
                            title="Edit Diamond Product"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setDeleteProductId(prod.id)}
                            className="p-1 text-red-600 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                            title="Delete Diamond Product"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* ── 5. INFINITE SCROLL SENTINEL & FOOTER ── */}
        {!isLoading && totalCount > 0 && (
          <div ref={infiniteScrollSentinelRef} className="py-3.5 px-4 bg-slate-50/80 border-t border-slate-200 text-center">
            {isLoadingMore ? (
              <div className="flex items-center justify-center gap-2 text-xs font-bold text-amber-700 font-mono py-1">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-600" />
                <span>Loading more diamond products...</span>
              </div>
            ) : products.length >= totalCount ? (
              <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                <span className="font-mono">Showing all {totalCount} diamond products</span>
                <button
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="text-[11px] font-bold text-amber-800 hover:text-amber-950 hover:underline cursor-pointer"
                >
                  Back to Top ↑
                </button>
              </div>
            ) : (
              <div className="text-xs text-slate-500 font-mono py-1">
                Showing {products.length} of {totalCount} diamond products
              </div>
            )}
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={Boolean(deleteProductId)}
        title="Delete Diamond Product"
        message="Are you sure you want to delete this diamond item? This operation cannot be undone."
        confirmText={isDeleting ? 'Deleting...' : 'Delete Diamond'}
        cancelText="Cancel"
        onConfirm={executeDelete}
        onClose={() => setDeleteProductId(null)}
        isLoading={isDeleting}
        isDestructive={true}
      />
    </div>
  );
}
