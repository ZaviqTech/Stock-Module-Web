'use client';

import React, { useEffect, useState, useMemo, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Edit,
  CheckCircle2,
  Package,
  Globe,
  Receipt,
  Layers,
  Sparkles,
  Camera,
  Gem,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  Tag,
  Loader2,
  RefreshCw,
  Trash2,
  Plus
} from 'lucide-react';
import toast from 'react-hot-toast';
import { adminFetch } from '@/app/utils/api';
import { useConfigStore } from '@/store/configStore';
import { useAuthStore } from '@/store/authStore';
import { resolveImageUrl } from '@/app/utils/imageUtils';

function DiamondDetailContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const productId = searchParams.get('id') || '';
  const apiBaseUrl = useConfigStore(state => state.apiBaseUrl);
  const API_BASE_URL = `${apiBaseUrl}/admin_panel`;
  const adminUser = useAuthStore(state => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';

  const [product, setProduct] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [isTogglingChecked, setIsTogglingChecked] = useState(false);
  const [isSyncingWebsite, setIsSyncingWebsite] = useState(false);

  useEffect(() => {
    if (!productId) {
      setIsLoading(false);
      return;
    }
    let isMounted = true;

    async function loadProduct() {
      setIsLoading(true);
      try {
        const res = await adminFetch(`${API_BASE_URL}/diamond-products/${productId}/`, { credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          const prod = data?.success !== undefined ? data.data || data : data;
          if (isMounted) setProduct(prod);
        } else {
          toast.error('Diamond product not found');
        }
      } catch (err) {
        toast.error('Error loading diamond details');
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    loadProduct();
    return () => {
      isMounted = false;
    };
  }, [productId, API_BASE_URL]);

  const comps = useMemo(() => {
    return Array.isArray(product?.components) ? product.components : [];
  }, [product]);

  // Aggregate weights
  const gwt = useMemo(() => {
    if (!product) return 0;
    return parseFloat(product.gross_weight ?? product.weight ?? 0) || 0;
  }, [product]);

  const nwt = useMemo(() => {
    if (!product) return 0;
    return parseFloat(product.weight ?? 0) || 0;
  }, [product]);

  // Colored Stone weight (cts)
  const stoneWeightCts = useMemo(() => {
    if (!product) return 0;
    let total = 0;
    const seenStoneIds = new Set<string | number>();

    comps.forEach((c: any) => {
      if (Array.isArray(c.stones)) {
        c.stones.forEach((s: any) => {
          if (s.id) seenStoneIds.add(s.id);
          const w = parseFloat(s.weight) || 0;
          total += s.weight_unit === 'gm' ? w * 5 : w;
        });
      }
    });

    if (Array.isArray(product.stones)) {
      product.stones.forEach((s: any) => {
        // Prevent double counting stones already aggregated from components
        if (s.id && seenStoneIds.has(s.id)) return;
        if (s.component && comps.some((c: any) => c.id === s.component)) return;
        const w = parseFloat(s.weight) || 0;
        total += s.weight_unit === 'gm' ? w * 5 : w;
      });
    }
    return parseFloat(total.toFixed(3));
  }, [product, comps]);

  // Diamond Stone weight (cts) and pieces
  const { totalDiamondCts, totalDiamondPcs, allDiamondShapes } = useMemo(() => {
    if (!product) return { totalDiamondCts: 0, totalDiamondPcs: 0, allDiamondShapes: [] };
    let cts = 0;
    let pcs = 0;
    const shapes: string[] = [];
    const seenDiaIds = new Set<string | number>();

    comps.forEach((c: any) => {
      if (Array.isArray(c.diamonds)) {
        c.diamonds.forEach((d: any) => {
          if (d.id) seenDiaIds.add(d.id);
          cts += parseFloat(d.weight) || 0;
          pcs += parseInt(d.pcs) || 1;
          if (d.shape && !shapes.includes(d.shape)) shapes.push(d.shape);
        });
      }
    });

    if (Array.isArray(product.diamonds)) {
      product.diamonds.forEach((d: any) => {
        // Prevent double counting diamonds already aggregated from components
        if (d.id && seenDiaIds.has(d.id)) return;
        if (d.component && comps.some((c: any) => c.id === d.component)) return;
        cts += parseFloat(d.weight) || 0;
        pcs += parseInt(d.pcs) || 1;
        if (d.shape && !shapes.includes(d.shape)) shapes.push(d.shape);
      });
    }

    return {
      totalDiamondCts: parseFloat(cts.toFixed(3)),
      totalDiamondPcs: pcs,
      allDiamondShapes: shapes
    };
  }, [product, comps]);

  // Images list
  const allImages = useMemo(() => {
    if (!product) return [];
    const list: string[] = [];
    if (product.primary_image_url) list.push(product.primary_image_url);
    if (Array.isArray(product.images)) {
      product.images.forEach((img: any) => {
        const u = typeof img === 'string' ? img : img?.image || img?.url;
        if (u && !list.includes(u)) list.push(u);
      });
    }
    return list;
  }, [product]);

  // All HUIDs
  const allHuids = useMemo(() => {
    if (!product) return [];
    const set = new Set<string>();
    comps.forEach((c: any) => {
      if (c.huid) {
        String(c.huid).split(',').forEach(h => {
          const t = h.trim().toUpperCase();
          if (t) set.add(t);
        });
      }
    });
    return Array.from(set);
  }, [product, comps]);

  const formatCheckedTime = (iso?: string | null) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '';
    }
  };

  const handleToggleChecked = async (action: 'check' | 'revert') => {
    if (!canEdit || !product) return;
    setIsTogglingChecked(true);
    try {
      const payload =
        action === 'revert'
          ? { action: 'revert', is_checked: false }
          : { action: 'check_again', is_checked: true };

      const res = await adminFetch(`${API_BASE_URL}/diamond-products/${product.id}/toggle-checked/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const newChecked = action === 'check';
        const newCheckedAt = newChecked ? data.checked_at || new Date().toISOString() : null;
        setProduct((prev: any) => ({
          ...prev,
          is_checked: newChecked,
          checked_at: newCheckedAt
        }));
        toast.success(newChecked ? 'Marked as Checked ✓' : 'Checked status reverted');
      } else {
        toast.error('Failed to update checked status');
      }
    } catch {
      toast.error('Network error updating status');
    } finally {
      setIsTogglingChecked(false);
    }
  };

  const handleWebsitePush = async (isPush: boolean) => {
    if (!canEdit || !product) return;
    setIsSyncingWebsite(true);
    const toastId = `sync-web-${product.id}`;
    const endpoint = isPush ? 'push-website' : 'remove-website';
    const actionLabel = isPush ? 'Pushing to' : 'Removing from';
    try {
      toast.loading(`${actionLabel} website...`, { id: toastId });
      const res = await adminFetch(`${API_BASE_URL}/diamond-products/${product.id}/${endpoint}/`, {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok && data.success !== false) {
        setProduct((prev: any) => ({ ...prev, is_on_website: isPush }));
        toast.success(
          isPush ? `Diamond ${product.tag} is now LIVE on website!` : `Diamond ${product.tag} removed from website`,
          { id: toastId }
        );
      } else {
        toast.error(data.error || data.message || 'Website sync failed', { id: toastId });
      }
    } catch (err: any) {
      toast.error(`Sync error: ${err.message || 'Connection failed'}`, { id: toastId });
    } finally {
      setIsSyncingWebsite(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-[500px] flex flex-col items-center justify-center p-8 space-y-3">
        <div className="w-8 h-8 border-3 border-amber-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-slate-500 font-medium font-mono">Loading diamond details...</p>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="p-8 max-w-md mx-auto text-center space-y-4 my-12 bg-white rounded-2xl border border-slate-200 shadow-sm">
        <Gem className="w-12 h-12 text-slate-400 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Diamond Product Not Found</h2>
        <p className="text-xs text-slate-500">The diamond catalogue item could not be loaded from stock.</p>
        <Link
          href="/diamond"
          className="inline-block px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-black transition-colors"
        >
          Return to Diamonds List
        </Link>
      </div>
    );
  }

  const billedRecords = Array.isArray(product.billed_records) ? product.billed_records : [];
  const latestBill = billedRecords[0]?.bill_number || product.latest_bill_number;

  return (
    <div className="w-full max-w-5xl mx-auto space-y-4 pb-12">
      {/* ── TOP HEADER / NAV BAR ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            href="/diamond"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Diamonds
          </Link>

          <span className="text-slate-300">|</span>

          {product.tag && (
            <span className="font-mono text-xs font-black bg-amber-100 text-amber-950 border border-amber-300 px-2.5 py-0.5 rounded-md">
              TAG: {product.tag}
            </span>
          )}

          <span className="font-bold text-xs text-slate-800 capitalize truncate max-w-xs">
            {product.item || product.title || 'Diamond Jewellery'}
          </span>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Website Sync Toggle Button */}
          {canEdit && (
            <div className="flex items-center">
              {product.is_on_website ? (
                <div className="inline-flex items-center gap-1.5 bg-emerald-50 px-2 py-1 rounded-lg border border-emerald-300">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-[11px] font-bold text-emerald-800">Live on Web</span>
                  <button
                    type="button"
                    onClick={() => handleWebsitePush(false)}
                    disabled={isSyncingWebsite}
                    className="ml-1 text-[10px] font-bold text-rose-600 hover:text-rose-800 bg-white hover:bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded transition-colors"
                    title="Remove from website"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleWebsitePush(true)}
                  disabled={isSyncingWebsite}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                  title="Push diamond product to website"
                >
                  {isSyncingWebsite ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                  <span>Push to Web</span>
                </button>
              )}
            </div>
          )}

          {/* Checked Verification Toggle */}
          {!product.is_checked ? (
            <button
              type="button"
              onClick={() => handleToggleChecked('check')}
              disabled={isTogglingChecked || !canEdit}
              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border bg-slate-50 text-slate-600 border-slate-300 hover:bg-slate-100 hover:text-slate-900 transition-all cursor-pointer shadow-2xs disabled:opacity-50"
              title="Click to verify and mark checked"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
              <span>Mark Checked</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-lg border bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Checked</span>
                {product.checked_at && (
                  <span className="font-mono text-emerald-700 text-[10px] font-normal">
                    ({formatCheckedTime(product.checked_at)})
                  </span>
                )}
              </span>
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => handleToggleChecked('check')}
                    disabled={isTogglingChecked}
                    className="px-2 py-1 text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-md transition-colors cursor-pointer"
                    title="Update check date to now"
                  >
                    Update Time
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleChecked('revert')}
                    disabled={isTogglingChecked}
                    className="px-2 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-md transition-colors cursor-pointer"
                    title="Revert checked status"
                  >
                    Revert
                  </button>
                </>
              )}
            </div>
          )}

          {/* Edit Diamond Button */}
          {canEdit && (
            <Link
              href={`/diamond/edit?id=${product.id}`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-950 bg-amber-500 hover:bg-amber-400 px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-2xs"
            >
              <Edit className="w-3.5 h-3.5" />
              <span>Edit</span>
            </Link>
          )}
        </div>
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* ── 1. IMAGE SECTION ────────────────────────────────────────── */}
      {/* ───────────────────────────────────────────────────────────── */}
      {allImages.length > 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-amber-600" />
              Diamond Product Photo ({allImages.length})
            </span>
            {allImages.length > 1 && (
              <span className="text-[11px] font-mono text-slate-500 font-semibold">
                Photo {selectedImageIndex + 1} of {allImages.length}
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            {/* Main Showcase Image */}
            <div className="relative max-w-sm w-full h-64 sm:h-72 rounded-xl bg-slate-50 border border-slate-200 overflow-hidden flex items-center justify-center p-2 shadow-2xs">
              <img
                src={resolveImageUrl(allImages[selectedImageIndex])}
                alt={product.title || product.tag || 'Diamond image'}
                className="w-full h-full object-contain"
                onError={(e: any) => {
                  e.currentTarget.src = resolveImageUrl(allImages[selectedImageIndex]);
                }}
              />
            </div>

            {/* Thumbnails list if multiple photos */}
            {allImages.length > 1 && (
              <div className="flex sm:flex-col gap-2 overflow-auto max-h-72 p-1">
                {allImages.map((img, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedImageIndex(idx)}
                    className={`w-14 h-14 rounded-lg border-2 overflow-hidden shrink-0 transition-all cursor-pointer ${
                      selectedImageIndex === idx
                        ? 'border-amber-500 ring-2 ring-amber-400/40 scale-105'
                        : 'border-slate-200 opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img src={resolveImageUrl(img)} alt={`Thumb ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-slate-800 block">Diamond Photos (0)</span>
              <span className="text-[11px] text-slate-400">No photos uploaded for this item</span>
            </div>
          </div>
          {canEdit && (
            <Link
              href={`/diamond/edit?id=${product.id}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" /> + Add Photo in Edit
            </Link>
          )}
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* ── 2. MAIN INFORMATION SECTION (8-BOX KPI GRID) ─────────────── */}
      {/* ───────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
            <Package className="w-4 h-4 text-slate-600" /> Main Information
          </span>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                (product.quantity ?? 1) > 0
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  (product.quantity ?? 1) > 0 ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
              {(product.quantity ?? 1) > 0 ? `In Stock (${product.quantity ?? 1} pcs)` : 'Out of Stock'}
            </span>
            {latestBill && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-200 font-mono">
                Bill #{latestBill}
              </span>
            )}
          </div>
        </div>

        {/* 8-box KPI Grid exactly matching products page */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 divide-x divide-y sm:divide-y-0 divide-slate-100 text-center">
          {/* 1. Tag Code */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Tag Code</span>
            <span className="text-sm font-black font-mono text-amber-950 block truncate">{product.tag || '—'}</span>
          </div>

          {/* 2. Item */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Item</span>
            <span className="text-xs font-bold text-slate-900 block capitalize truncate">{product.item || product.title || '—'}</span>
          </div>

          {/* 3. Purity */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Purity</span>
            <span className="text-xs font-black font-mono text-amber-800 block">
              {product.purity || comps[0]?.purity || '18K'}
            </span>
          </div>

          {/* 4. Gross Wt */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Gross Wt</span>
            <span className="text-xs font-black font-mono text-slate-900 block">{gwt > 0 ? `${gwt.toFixed(3)}g` : '—'}</span>
          </div>

          {/* 5. Net Wt */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Net Wt</span>
            <span className="text-xs font-black font-mono text-amber-900 block">{nwt > 0 ? `${nwt.toFixed(3)}g` : '—'}</span>
          </div>

          {/* 6. Stone Wt (Colored) */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Stone Wt</span>
            <span className="text-xs font-bold font-mono text-slate-700 block">
              {stoneWeightCts > 0 ? `${stoneWeightCts.toFixed(3)} cts` : '0.000 cts'}
            </span>
          </div>

          {/* 7. Diamond Wt */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Diamond Wt</span>
            <span className="text-xs font-black font-mono text-amber-950 block">
              {totalDiamondCts > 0 ? `${totalDiamondCts.toFixed(3)} cts` : '0.000 cts'}
            </span>
          </div>

          {/* 8. Website (Y/N) */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Website</span>
            <span
              className={`inline-block px-2 py-0.5 rounded text-[11px] font-black font-mono ${
                product.is_on_website
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border border-slate-200'
              }`}
            >
              {product.is_on_website ? 'Y' : 'N'}
            </span>
          </div>
        </div>

        {/* Global Hallmark HUID Banner */}
        {allHuids.length > 0 && (
          <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-amber-50/60 p-2.5 rounded-lg border border-amber-200/80">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
              <span className="text-xs font-bold text-amber-950 uppercase tracking-wide">
                Hallmark Unique ID (HUID):
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {allHuids.map((h, idx) => (
                <span
                  key={idx}
                  className="px-2.5 py-0.5 rounded-md bg-white border-2 border-amber-400 text-slate-950 font-mono font-black text-xs tracking-wider shadow-2xs"
                >
                  {h}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* ── 3. CERTIFICATE & MEASUREMENT SPECIFICATIONS ──────────────── */}
      {/* ───────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-600" /> Measurements &amp; Certification
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Certificate</span>
            <span className="text-xs font-black font-mono text-slate-900 px-2 py-0.5 rounded bg-white border border-slate-200 inline-block">
              {product.certificate || 'None'}
            </span>
          </div>

          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Size</span>
            <span className="text-xs font-black font-mono text-slate-900 block">
              {product.size || '—'}
            </span>
          </div>

          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Height</span>
            <span className="text-xs font-bold font-mono text-slate-800 block">
              {product.height ? `${product.height} mm` : '—'}
            </span>
          </div>

          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Width</span>
            <span className="text-xs font-bold font-mono text-slate-800 block">
              {product.width ? `${product.width} mm` : '—'}
            </span>
          </div>

          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Thickness</span>
            <span className="text-xs font-bold font-mono text-slate-800 block">
              {product.thickness ? `${product.thickness} mm` : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* ── 4. COMPONENT PIECES SECTION (GOLD ONLY, 18K/14K, 1 MAKING) ── */}
      {/* ───────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3.5">
        <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
            <Layers className="w-4 h-4 text-slate-600" />
            Metal Components ({comps.length || 1})
          </span>
          <span className="text-[11px] font-mono text-slate-500">
            Total Net Weight: <strong className="text-slate-900">{nwt.toFixed(3)}g</strong>
          </span>
        </div>

        {comps.map((c: any, cIdx: number) => {
          const cGwt = parseFloat(c.gross_weight || c.weight || 0) || 0;
          const cNwt = parseFloat(c.weight || 0) || 0;
          const cDiamonds = Array.isArray(c.diamonds) ? c.diamonds : [];
          const cStones = Array.isArray(c.stones) ? c.stones : [];

          // Making Charge format (only 1 can exist: %, per gram, or flat)
          let makingText = '—';
          if (c.making_charge_type === 'percent' && c.making_charge_percent) {
            makingText = `${parseFloat(c.making_charge_percent)}%`;
          } else if (c.making_charge_type === 'per_gram' && c.making_charge_per_gram) {
            makingText = `₹${parseFloat(c.making_charge_per_gram).toLocaleString('en-IN')} / gm`;
          } else if (c.making_charge_type === 'flat' && c.addon_price) {
            makingText = `₹${parseFloat(c.addon_price).toLocaleString('en-IN')} Flat`;
          } else if (c.making_charge_percent && parseFloat(c.making_charge_percent) > 0) {
            makingText = `${parseFloat(c.making_charge_percent)}%`;
          } else if (c.addon_price && parseFloat(c.addon_price) > 0) {
            makingText = `₹${parseFloat(c.addon_price).toLocaleString('en-IN')}`;
          }

          return (
            <div key={cIdx} className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 space-y-3">
              {/* Component Header with Prominent HUID */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-900 font-mono font-bold text-xs">
                    #{cIdx + 1}
                  </span>
                  <span className="font-bold text-sm text-slate-900 capitalize">
                    {c.name || c.component_type || `Piece ${cIdx + 1}`}
                  </span>
                  <span className="text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded font-mono">
                    {c.purity || '18K'} Gold
                  </span>
                  {c.tag && (
                    <span className="text-xs font-black text-cyan-950 bg-cyan-100 border border-cyan-300 px-2 py-0.5 rounded font-mono">
                      TAG: {c.tag}
                    </span>
                  )}
                </div>

                {/* HUID Badge */}
                <div className="flex items-center gap-2 flex-wrap">

                  {c.huid ? (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-900 bg-amber-100/90 px-2 py-0.5 rounded border border-amber-300">
                        <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                        HUID
                      </span>
                      <span className="inline-block px-3 py-1 rounded-lg bg-white border-2 border-amber-400 text-slate-950 font-mono font-black text-sm tracking-widest shadow-xs">
                        {c.huid}
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400 font-mono">HUID: —</span>
                  )}
                </div>
              </div>

              {/* 4-Box Weights & Making Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono bg-white p-3 rounded-lg border border-slate-200 text-center">
                <div>
                  <span className="text-[10px] text-slate-400 block font-sans uppercase">Gross Wt</span>
                  <span className="font-bold text-slate-900 text-sm">{cGwt.toFixed(3)}g</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block font-sans uppercase">Net Metal Wt</span>
                  <span className="font-bold text-amber-900 text-sm">{cNwt.toFixed(3)}g</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block font-sans uppercase">Making Charge Type</span>
                  <span className="font-bold text-slate-800 text-sm capitalize">
                    {c.making_charge_type ? c.making_charge_type.replace('_', ' ') : 'Single'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block font-sans uppercase">Making Rate</span>
                  <span className="font-bold text-slate-900 text-sm">{makingText}</span>
                </div>
              </div>

              {/* Nested Diamonds Table */}
              {cDiamonds.length > 0 && (
                <div className="pt-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 mb-1.5 flex items-center gap-1 font-sans">
                    <Gem className="w-3.5 h-3.5 text-amber-600" /> Diamonds in Piece #{cIdx + 1} ({cDiamonds.length})
                  </span>
                  <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-2xs">
                    <table className="w-full text-left text-xs font-mono">
                      <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200 text-[10px] uppercase font-sans">
                        <tr>
                          <th className="py-1.5 px-3">Diamond Shape</th>
                          <th className="py-1.5 px-3 text-center">Pcs</th>
                          <th className="py-1.5 px-3 text-right">Weight (Cts)</th>
                          <th className="py-1.5 px-3 text-right">Rate / Ct</th>
                          <th className="py-1.5 px-3 text-right">Flat Rate</th>
                          <th className="py-1.5 px-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {cDiamonds.map((d: any, dIdx: number) => (
                          <tr key={dIdx} className="hover:bg-slate-50/60">
                            <td className="py-1.5 px-3 font-bold font-sans text-slate-900">{d.shape || 'Round'}</td>
                            <td className="py-1.5 px-3 text-center text-slate-700">{d.pcs || 1}</td>
                            <td className="py-1.5 px-3 text-right text-slate-900 font-bold">{parseFloat(d.weight || 0).toFixed(3)} cts</td>
                            <td className="py-1.5 px-3 text-right text-slate-700">
                              {d.rate_per_carat ? `₹${parseFloat(d.rate_per_carat).toLocaleString('en-IN')}` : '—'}
                            </td>
                            <td className="py-1.5 px-3 text-right text-slate-700">
                              {d.flat_rate ? `₹${parseFloat(d.flat_rate).toLocaleString('en-IN')}` : '—'}
                            </td>
                            <td className="py-1.5 px-3 text-right text-amber-950 font-bold">
                              ₹{parseFloat(d.amount || 0).toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Nested Stones Table */}
              {cStones.length > 0 && (
                <div className="pt-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 mb-1.5 flex items-center gap-1 font-sans">
                    <Sparkles className="w-3.5 h-3.5 text-blue-600" /> Gemstones in Piece #{cIdx + 1} ({cStones.length})
                  </span>
                  <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-2xs">
                    <table className="w-full text-left text-xs font-mono">
                      <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200 text-[10px] uppercase font-sans">
                        <tr>
                          <th className="py-1.5 px-3">Stone Name</th>
                          <th className="py-1.5 px-3 text-center">Qty</th>
                          <th className="py-1.5 px-3 text-right">Weight</th>
                          <th className="py-1.5 px-3 text-right">Price</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {cStones.map((st: any, sIdx: number) => (
                          <tr key={sIdx}>
                            <td className="py-1.5 px-3 font-bold font-sans text-slate-800">{st.stone_name || 'Stone'}</td>
                            <td className="py-1.5 px-3 text-center text-slate-700">{st.quantity || 1}</td>
                            <td className="py-1.5 px-3 text-right text-slate-900 font-bold">{st.weight || 0} {st.weight_unit || 'cts'}</td>
                            <td className="py-1.5 px-3 text-right text-slate-900 font-bold">₹{parseFloat(st.price || 0).toLocaleString('en-IN')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* ── 5. BILLING HISTORY SECTION (IF BILLED) ──────────────────── */}
      {/* ───────────────────────────────────────────────────────────── */}
      {billedRecords.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-2.5">
          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5 pb-2 border-b border-slate-100 uppercase tracking-wider">
            <Receipt className="w-4 h-4 text-slate-500" /> Billing History ({billedRecords.length})
          </span>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-2xs">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200 text-[10px] uppercase font-sans">
                <tr>
                  <th className="py-2 px-3">Bill Number</th>
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Customer Phone</th>
                  <th className="py-2 px-3 text-center">Qty</th>
                  <th className="py-2 px-3 text-right">Billed Weight</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {billedRecords.map((b: any, bIdx: number) => (
                  <tr key={bIdx} className="hover:bg-slate-50/80">
                    <td className="py-2 px-3 font-bold text-slate-900">#{b.bill_number}</td>
                    <td className="py-2 px-3 text-slate-600 font-sans text-[11px]">{new Date(b.created_at).toLocaleDateString('en-GB')}</td>
                    <td className="py-2 px-3 text-slate-700">{b.phone_number || '—'}</td>
                    <td className="py-2 px-3 text-center text-slate-900 font-bold">{b.quantity || 1}</td>
                    <td className="py-2 px-3 text-right text-slate-900 font-bold">{parseFloat(b.product_weight || 0).toFixed(3)}g</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ViewDiamondPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[400px] flex items-center justify-center">
          <div className="w-7 h-7 border-3 border-amber-500 border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <DiamondDetailContent />
    </Suspense>
  );
}
