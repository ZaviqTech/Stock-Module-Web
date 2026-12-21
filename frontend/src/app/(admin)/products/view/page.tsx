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
  Maximize2,
  ShieldCheck,
  Tag
} from 'lucide-react';
import toast from 'react-hot-toast';
import { adminFetch } from '@/app/utils/api';
import { useConfigStore } from '@/store/configStore';
import { useAuthStore } from '@/store/authStore';
import { useAdminDataStore } from '@/store/adminDataStore';
import { resolveImageUrl } from '@/app/utils/imageUtils';

function ProductDetailContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const productId = searchParams.get('id') || '';
  const apiBaseUrl = useConfigStore(state => state.apiBaseUrl);
  const adminUser = useAuthStore(state => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';

  const [product, setProduct] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [isFullscreenOpen, setIsFullscreenOpen] = useState(false);
  const [isTogglingChecked, setIsTogglingChecked] = useState(false);

  useEffect(() => {
    if (!productId) {
      setIsLoading(false);
      return;
    }
    let isMounted = true;

    async function loadProduct() {
      setIsLoading(true);
      try {
        const res = await adminFetch(`${apiBaseUrl}/products/${productId}/`, { credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          const prod = data?.success !== undefined ? data.data : data;
          if (isMounted) setProduct(prod);
        } else {
          toast.error('Product not found');
        }
      } catch (err) {
        toast.error('Error loading product details');
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    loadProduct();
    return () => { isMounted = false; };
  }, [productId, apiBaseUrl]);

  const comps = useMemo(() => {
    return Array.isArray(product?.components) ? product.components : [];
  }, [product]);

  // Aggregate weights
  const gwt = useMemo(() => {
    if (!product) return 0;
    return parseFloat(product.gross_weight !== null && product.gross_weight !== undefined ? product.gross_weight : (product.weight || 0)) || 0;
  }, [product]);

  const nwt = useMemo(() => {
    if (!product) return 0;
    return parseFloat(product.weight || 0) || 0;
  }, [product]);

  const stoneWeight = useMemo(() => {
    return gwt > nwt ? parseFloat((gwt - nwt).toFixed(3)) : 0;
  }, [gwt, nwt]);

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

  // All HUIDs collected from product and components
  const allHuids = useMemo(() => {
    if (!product) return [];
    const set = new Set<string>();
    if (product.huid) {
      String(product.huid).split(',').forEach(h => {
        const t = h.trim().toUpperCase();
        if (t) set.add(t);
      });
    }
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

  const getPieceSpecs = (comp: any, compIdx: number) => {
    const addInfo = Array.isArray(product?.additional_info) ? product.additional_info : [];
    const measSec = addInfo.find((a: any) => a.type === 'measurements' || a.header === 'Measurements & Specifications');
    const rawComps = measSec?.raw?.components && Array.isArray(measSec.raw.components) ? measSec.raw.components : [];
    const rawMatch = rawComps[compIdx] || (compIdx === 0 && measSec?.raw ? measSec.raw : null);

    const directSizes = Array.isArray(comp?.sizes) ? comp.sizes : [];
    const rawSizes = Array.isArray(rawMatch?.sizes) ? rawMatch.sizes : [];
    const allSizes = Array.from(new Set([...directSizes, ...rawSizes])).filter(Boolean);

    const directCustom = Array.isArray(comp?.custom_measurements) ? comp.custom_measurements : [];
    const rawCustom = Array.isArray(rawMatch?.custom) ? rawMatch.custom : [];
    const allCustom = [...directCustom, ...rawCustom].filter((c: any) => (c.name || '').trim() || (c.measurement || '').trim());

    const length = comp?.height || rawMatch?.length || rawMatch?.height || '';
    const lengthUnit = comp?.height_unit || rawMatch?.length_unit || rawMatch?.height_unit || 'mm';
    const width = comp?.width || rawMatch?.breadth || rawMatch?.width || '';
    const widthUnit = comp?.width_unit || rawMatch?.breadth_unit || rawMatch?.width_unit || 'mm';
    const thickness = comp?.thickness || rawMatch?.thickness || '';
    const thicknessUnit = comp?.thickness_unit || rawMatch?.thickness_unit || 'mm';

    return {
      sizes: allSizes,
      custom: allCustom,
      length,
      lengthUnit,
      width,
      widthUnit,
      thickness,
      thicknessUnit
    };
  };

  const formatCheckedTime = (iso?: string | null) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const handleToggleChecked = async (action: 'check' | 'revert') => {
    if (!canEdit || !product) return;
    setIsTogglingChecked(true);
    try {
      const payload = action === 'revert'
        ? { action: 'revert', is_checked: false }
        : { action: 'check_again', is_checked: true };

      const res = await adminFetch(`${apiBaseUrl}/products/${product.id}/toggle-checked/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const newChecked = action === 'check';
        const newCheckedAt = newChecked ? (data.checked_at || new Date().toISOString()) : null;
        setProduct((prev: any) => ({
          ...prev,
          is_checked: newChecked,
          checked_at: newCheckedAt,
        }));
        useAdminDataStore.getState().updateProductInStore({
          id: product.id,
          is_checked: newChecked,
          checked_at: newCheckedAt,
        });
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

  if (isLoading) {
    return (
      <div className="min-h-[500px] flex flex-col items-center justify-center p-8 space-y-3">
        <div className="w-8 h-8 border-3 border-amber-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-slate-500 font-medium">Loading product details...</p>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="p-8 max-w-md mx-auto text-center space-y-4 my-12 bg-white rounded-2xl border border-slate-200 shadow-sm">
        <Package className="w-12 h-12 text-slate-400 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Product Not Found</h2>
        <p className="text-xs text-slate-500">The product requested could not be loaded from stock.</p>
        <Link
          href="/products"
          className="inline-block px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-black transition-colors"
        >
          Return to Products List
        </Link>
      </div>
    );
  }

  const billedRecords = Array.isArray(product.billed_records) ? product.billed_records : [];
  const latestBill = product.latest_bill_number || (billedRecords[0]?.bill_number);

  return (
    <div className="w-full max-w-5xl mx-auto space-y-4 pb-12">
      {/* ── TOP HEADER / NAV BAR ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            href="/products"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Products
          </Link>

          <span className="text-slate-300">|</span>

          {product.tag && (
            <span className="font-mono text-xs font-black bg-amber-100 text-amber-950 border border-amber-300 px-2.5 py-0.5 rounded-md">
              TAG: {product.tag}
            </span>
          )}

          <span className="font-bold text-xs text-slate-800 capitalize truncate max-w-xs">
            {product.item || product.title || 'Jewellery Item'}
          </span>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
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

          {/* Edit Product Button */}
          {canEdit && (
            <Link
              href={`/products?edit=${product.id}`}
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
              Product Photo ({allImages.length})
            </span>
            {allImages.length > 1 && (
              <span className="text-[11px] font-mono text-slate-500 font-semibold">
                Photo {selectedImageIndex + 1} of {allImages.length}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            {allImages.map((img, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setSelectedImageIndex(idx);
                  setIsFullscreenOpen(true);
                }}
                className="group relative flex-1 min-w-[160px] h-56 sm:h-64 rounded-xl bg-slate-50 border border-slate-200 hover:border-amber-400 overflow-hidden flex items-center justify-center p-2 shadow-2xs transition-all cursor-zoom-in"
                title="Click to view full screen"
              >
                <img
                  src={resolveImageUrl(img)}
                  alt={`${product.title || product.tag || 'Product image'} ${idx + 1}`}
                  className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-200"
                />
                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity">
                  Expand
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* Compact clean banner when no image */
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-slate-800 block">Product Photos (0)</span>
              <span className="text-[11px] text-slate-400">No photos uploaded for this item</span>
            </div>
          </div>
          {canEdit && (
            <Link
              href={`/products?edit=${product.id}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" /> + Add Photo in Edit
            </Link>
          )}
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* ── 2. MAIN INFORMATION SECTION ─────────────────────────────── */}
      {/* ───────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
            <Package className="w-4 h-4 text-slate-600" /> Main Information
          </span>
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
              (product.quantity ?? 1) > 0 ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full ${(product.quantity ?? 1) > 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              {(product.quantity ?? 1) > 0 ? `In Stock (${product.quantity ?? 1} pcs)` : 'Out of Stock'}
            </span>
            {latestBill && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-200 font-mono">
                Bill #{latestBill}
              </span>
            )}
          </div>
        </div>

        {/* 8-box KPI Grid exactly as in format */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 divide-x divide-y sm:divide-y-0 divide-slate-100 text-center">
          {/* 1. Tag Code */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Tag Code</span>
            <span className="text-sm font-black font-mono text-slate-900 block truncate">{product.tag || '—'}</span>
          </div>

          {/* 2. Item */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Item</span>
            <span className="text-xs font-bold text-slate-900 block capitalize truncate">{product.item || product.title || '—'}</span>
          </div>

          {/* 3. Purity */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Purity</span>
            <span className="text-xs font-black font-mono text-amber-800 block">{product.purity || comps[0]?.purity || '—'}</span>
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

          {/* 6. Stone Wt */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Stone Wt</span>
            <span className="text-xs font-bold font-mono text-slate-700 block">{stoneWeight > 0 ? `${stoneWeight.toFixed(3)}g` : '0.000g'}</span>
          </div>

          {/* 8. Images (Y/N) */}
          <div className="p-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Images</span>
            <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-black font-mono ${
              allImages.length > 0 ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-slate-100 text-slate-500 border border-slate-200'
            }`}>
              {allImages.length > 0 ? `Y (${allImages.length})` : 'N'}
            </span>
          </div>
        </div>

        {/* Global Hallmark HUID Banner if present */}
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
      {/* ── 3. COMPONENTS SECTION (HUID CLEARLY VISIBLE & WELL SHOWN) ─ */}
      {/* ───────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3.5">
        <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
            <Layers className="w-4 h-4 text-slate-600" />
            Component Pieces ({comps.length || 1})
          </span>
          <span className="text-[11px] font-mono text-slate-500">
            Total Net Weight: <strong className="text-slate-900">{nwt.toFixed(3)}g</strong>
          </span>
        </div>

        {comps.length === 0 ? (
          /* Single Piece Fallback */
          <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 text-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-mono font-bold text-xs">
                  #1
                </span>
                <span className="font-bold text-slate-900 text-sm">
                  {product.item || product.title || 'Standard Jewellery Piece'}
                </span>
                <span className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded font-mono">
                  {product.purity || '22K'} {product.metal_type || 'Gold'}
                </span>
                {product.tag && (
                  <span className="text-xs font-black text-cyan-950 bg-cyan-100 border border-cyan-300 px-2 py-0.5 rounded font-mono">
                    TAG: {product.tag}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* HUID Badge Clearly Visible */}
                {product.huid && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-amber-900 uppercase tracking-wider">HUID:</span>
                    <span className="px-3 py-1 rounded-lg bg-amber-50 border-2 border-amber-400 text-slate-950 font-mono font-black text-sm tracking-wider shadow-2xs">
                      {product.huid}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {(() => {
              const pSpec = getPieceSpecs(comps[0] || {}, 0);
              let sizeLabel = '—';
              if (pSpec.sizes.length > 0) {
                sizeLabel = pSpec.sizes.join(', ');
              } else if (pSpec.length) {
                sizeLabel = `${pSpec.length} ${pSpec.lengthUnit}`;
              }

              return (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-xs bg-white p-3 rounded-lg border border-slate-200 text-center">
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans uppercase">Gross Wt</span>
                      <span className="font-bold text-slate-900 text-sm">{gwt.toFixed(3)}g</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans uppercase">Net Wt</span>
                      <span className="font-bold text-amber-900 text-sm">{nwt.toFixed(3)}g</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans uppercase">Length / Size</span>
                      <span className="font-bold text-slate-800 text-sm">{sizeLabel}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans uppercase">Making Charge</span>
                      <span className="font-bold text-slate-900 text-sm">₹{parseFloat(product.addon_price || 0).toLocaleString('en-IN')}</span>
                    </div>
                  </div>

                  {/* ALL SIZES & CUSTOM SPECIFICATIONS BADGES */}
                  {(pSpec.sizes.length > 0 || pSpec.custom.length > 0) && (
                    <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2">
                      {pSpec.sizes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-1">
                            Available Sizes ({pSpec.sizes.length}):
                          </span>
                          {pSpec.sizes.map((sz: string, sIdx: number) => (
                            <span
                              key={sIdx}
                              className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold text-xs shadow-2xs"
                            >
                              {sz}
                            </span>
                          ))}
                        </div>
                      )}
                      {pSpec.custom.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-1">
                            Custom Specifications:
                          </span>
                          {pSpec.custom.map((cs: any, csIdx: number) => (
                            <span
                              key={csIdx}
                              className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-semibold text-xs shadow-2xs"
                            >
                              <span className="text-slate-500 font-medium">{cs.name}: </span>
                              <span className="font-bold">{cs.measurement}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        ) : (
          /* Multi-Piece Detailed List */
          <div className="space-y-4">
            {comps.map((c: any, cIdx: number) => {
              const cGwt = parseFloat(c.gross_weight || c.weight || 0) || 0;
              const cNwt = parseFloat(c.weight || 0) || 0;
              const cStones = Array.isArray(c.stones) ? c.stones : [];
              const pieceHuids: string[] = [];
              if (c.huid) {
                String(c.huid).split(',').forEach(h => {
                  const t = h.trim().toUpperCase();
                  if (t && !pieceHuids.includes(t)) pieceHuids.push(t);
                });
              }

              const pieceIsBilled = Boolean(c.is_billed);
              const pieceBillNum = c.bill_number || product?.latest_bill_number || '—';

              return (
                <div key={cIdx} className={`rounded-xl border overflow-hidden ${
                  pieceIsBilled ? 'bg-white border-rose-300 ring-1 ring-rose-200/80 shadow-xs' : 'bg-slate-50/80 border-slate-200'
                }`}>
                  {/* Full-Width Prominent Billed Ribbon Banner */}
                  {pieceIsBilled && (
                    <div className="bg-gradient-to-r from-rose-600 via-rose-500 to-rose-600 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold shadow-sm">
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-white/20 text-white text-xs">
                          🔒
                        </span>
                        <span className="px-3 py-1 rounded-md bg-white text-rose-700 font-mono text-xs font-black uppercase tracking-wider shadow-2xs">
                          BILLED • BILL #{pieceBillNum}
                        </span>
                        <span className="text-white/90 text-xs hidden sm:inline">
                          Piece #{cIdx + 1} ({c.name || c.component_type || 'Piece'}) has been invoiced and is permanently locked.
                        </span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded bg-black/20 text-white font-mono text-[11px] font-bold">
                        Locked
                      </span>
                    </div>
                  )}

                  <div className="p-4 space-y-3">
                  {/* Piece Header with PROMINENT, CLEARLY VISIBLE HUID */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-900 font-mono font-bold text-xs">
                        #{cIdx + 1}
                      </span>
                      <span className="font-bold text-sm text-slate-900 capitalize">
                        {c.name || c.component_type || `Piece ${cIdx + 1}`}
                      </span>
                      <span className="text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded font-mono">
                        {c.purity || '22K'} {c.metal_type || 'Gold'}
                      </span>
                      {c.tag && (
                        <span className="text-xs font-black text-cyan-950 bg-cyan-100 border border-cyan-300 px-2 py-0.5 rounded font-mono">
                          TAG: {c.tag}
                        </span>
                      )}
                    </div>

                    {/* ── HUID BADGE: CLEARLY VISIBLE ── */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {pieceHuids.length > 0 ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-900 bg-amber-100/90 px-2 py-0.5 rounded border border-amber-300">
                            <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                            HUID
                          </span>
                          {pieceHuids.map((h: string, hIdx: number) => (
                            <span
                              key={hIdx}
                              className="inline-block px-3 py-1 rounded-lg bg-white border-2 border-amber-400 text-slate-950 font-mono font-black text-sm tracking-widest shadow-xs"
                            >
                              {h}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400 font-mono font-medium">HUID: —</span>
                      )}
                    </div>
                  </div>

                  {/* 4-Column Measurements Grid & All Sizes */}
                  {(() => {
                    const pSpec = getPieceSpecs(c, cIdx);
                    let sizeLabel = '—';
                    if (pSpec.sizes.length > 0) {
                      sizeLabel = pSpec.sizes.join(', ');
                    } else if (pSpec.length) {
                      sizeLabel = `${pSpec.length} ${pSpec.lengthUnit}`;
                    }

                    return (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono bg-white p-3 rounded-lg border border-slate-200 text-center">
                          <div>
                            <span className="text-[10px] text-slate-400 block font-sans uppercase">Gross Wt</span>
                            <span className="font-bold text-slate-900 text-sm">{cGwt.toFixed(3)}g</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block font-sans uppercase">Net Wt</span>
                            <span className="font-bold text-amber-900 text-sm">{cNwt.toFixed(3)}g</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block font-sans uppercase">Length / Size</span>
                            <span className="font-bold text-slate-800 text-sm">{sizeLabel}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block font-sans uppercase">Making Charge</span>
                            <span className="font-bold text-slate-900 text-sm">
                              {c.making_charge_percent && parseFloat(c.making_charge_percent) > 0 ? `${c.making_charge_percent}%` : ''}
                              {c.addon_price && parseFloat(c.addon_price) > 0 ? ` ₹${parseFloat(c.addon_price).toLocaleString('en-IN')}` : ''}
                              {!c.making_charge_percent && !c.addon_price ? '—' : ''}
                            </span>
                          </div>
                        </div>

                        {/* ALL SIZES & CUSTOM SPECIFICATIONS BADGES */}
                        {(pSpec.sizes.length > 0 || pSpec.custom.length > 0) && (
                          <div className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-2">
                            {pSpec.sizes.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-1">
                                  Available Sizes ({pSpec.sizes.length}):
                                </span>
                                {pSpec.sizes.map((sz: string, sIdx: number) => (
                                  <span
                                    key={sIdx}
                                    className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold text-xs shadow-2xs"
                                  >
                                    {sz}
                                  </span>
                                ))}
                              </div>
                            )}
                            {pSpec.custom.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-1">
                                  Custom Specifications:
                                </span>
                                {pSpec.custom.map((cs: any, csIdx: number) => (
                                  <span
                                    key={csIdx}
                                    className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-semibold text-xs shadow-2xs"
                                  >
                                    <span className="text-slate-500 font-medium">{cs.name}: </span>
                                    <span className="font-bold">{cs.measurement}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/* Stones Table (if piece has stones) */}
                  {cStones.length > 0 && (
                    <div className="pt-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1.5 block flex items-center gap-1 font-sans">
                        <Gem className="w-3.5 h-3.5 text-amber-600" /> Gemstones / Diamonds ({cStones.length})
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
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* ── 4. BILLING HISTORY SECTION (IF BILLED) ──────────────────── */}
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

      {/* Fullscreen Image Lightbox Modal */}
      {isFullscreenOpen && allImages.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsFullscreenOpen(false)}
        >
          <div
            className="relative w-full h-full flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={resolveImageUrl(allImages[selectedImageIndex])}
              alt={product.title || product.tag || 'Product image'}
              className="max-w-[94vw] max-h-[90vh] object-contain rounded-xl shadow-2xl"
            />

            <button
              type="button"
              onClick={() => setIsFullscreenOpen(false)}
              className="fixed top-4 right-4 text-white bg-white/15 hover:bg-white/30 w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold cursor-pointer transition-colors"
              title="Close"
            >
              ✕
            </button>

            {allImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedImageIndex((prev) => (prev - 1 + allImages.length) % allImages.length)}
                  className="fixed left-4 top-1/2 -translate-y-1/2 text-white bg-white/15 hover:bg-white/30 w-11 h-11 rounded-full flex items-center justify-center text-xl font-bold cursor-pointer transition-colors"
                  title="Previous image"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedImageIndex((prev) => (prev + 1) % allImages.length)}
                  className="fixed right-4 top-1/2 -translate-y-1/2 text-white bg-white/15 hover:bg-white/30 w-11 h-11 rounded-full flex items-center justify-center text-xl font-bold cursor-pointer transition-colors"
                  title="Next image"
                >
                  ›
                </button>
                <div className="fixed bottom-4 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-white/15 text-white text-xs font-semibold">
                  {selectedImageIndex + 1} / {allImages.length}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ProductDetailPage() {
  return (
    <Suspense fallback={
      <div className="min-h-[400px] flex items-center justify-center">
        <div className="w-7 h-7 border-3 border-amber-500 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <ProductDetailContent />
    </Suspense>
  );
}
