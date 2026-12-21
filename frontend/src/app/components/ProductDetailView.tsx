'use client';

import React, { useState } from 'react';
import {
  ArrowLeft,
  Edit,
  Maximize2,
  Receipt,
  Layers,
  Ruler,
  Gem,
  Package,
  CheckCircle2,
  Globe
} from 'lucide-react';
import toast from 'react-hot-toast';
import { adminFetch } from '../utils/api';
import { useConfigStore } from '@/store/configStore';
import { useAdminDataStore } from '@/store/adminDataStore';

interface ProductDetailViewProps {
  product: any;
  collections?: any[];
  onBack: () => void;
  onEdit?: (product: any) => void;
  canEdit?: boolean;
}

export default function ProductDetailView({
  product,
  collections = [],
  onBack,
  onEdit,
  canEdit = true,
}: ProductDetailViewProps) {
  const apiBaseUrl = useConfigStore(state => state.apiBaseUrl);
  const [isChecked, setIsChecked] = useState<boolean>(Boolean(product.is_checked));
  const [checkedAt, setCheckedAt] = useState<string | null>(product.checked_at || null);
  const [isTogglingChecked, setIsTogglingChecked] = useState<boolean>(false);

  const formatCheckedTime = (iso?: string | null) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const handleMarkChecked = async () => {
    if (!canEdit) return;
    setIsTogglingChecked(true);
    const nowIso = new Date().toISOString();
    try {
      const res = await adminFetch(`${apiBaseUrl}/products/${product.id}/toggle-checked/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'check_again', is_checked: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const nextTime = data.checked_at || nowIso;
        setIsChecked(true);
        setCheckedAt(nextTime);
        product.is_checked = true;
        product.checked_at = nextTime;
        useAdminDataStore.getState().updateProductInStore({
          id: product.id,
          is_checked: true,
          checked_at: nextTime,
        });
        toast.success('Marked as checked ✓');
      } else {
        toast.error('Failed to update checked status');
      }
    } catch (err) {
      toast.error('Network error updating checked status');
    } finally {
      setIsTogglingChecked(false);
    }
  };

  const handleCheckAgain = async () => {
    if (!canEdit) return;
    setIsTogglingChecked(true);
    const nowIso = new Date().toISOString();
    try {
      const res = await adminFetch(`${apiBaseUrl}/products/${product.id}/toggle-checked/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'check_again', is_checked: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const nextTime = data.checked_at || nowIso;
        setIsChecked(true);
        setCheckedAt(nextTime);
        product.is_checked = true;
        product.checked_at = nextTime;
        useAdminDataStore.getState().updateProductInStore({
          id: product.id,
          is_checked: true,
          checked_at: nextTime,
        });
        toast.success('Checked date updated ✓');
      } else {
        toast.error('Failed to update checked date');
      }
    } catch (err) {
      toast.error('Network error updating checked date');
    } finally {
      setIsTogglingChecked(false);
    }
  };

  const handleRevertChecked = async () => {
    if (!canEdit) return;
    setIsTogglingChecked(true);
    try {
      const res = await adminFetch(`${apiBaseUrl}/products/${product.id}/toggle-checked/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revert', is_checked: false }),
      });
      if (res.ok) {
        setIsChecked(false);
        setCheckedAt(null);
        product.is_checked = false;
        product.checked_at = null;
        useAdminDataStore.getState().updateProductInStore({
          id: product.id,
          is_checked: false,
          checked_at: null,
        });
        toast.success('Checked status reverted');
      } else {
        toast.error('Failed to revert checked status');
      }
    } catch (err) {
      toast.error('Network error reverting checked status');
    } finally {
      setIsTogglingChecked(false);
    }
  };

  const comps = Array.isArray(product.components) && product.components.length > 0 ? product.components : [];

  // Resolve all images
  const allImages: string[] = [];
  if (product.primary_image_url) allImages.push(product.primary_image_url);
  if (Array.isArray(product.images)) {
    product.images.forEach((img: any) => {
      const url = typeof img === 'string' ? img : img?.image || img?.url;
      if (url && !allImages.includes(url)) allImages.push(url);
    });
  }
  comps.forEach((c: any) => {
    if (c.image && !allImages.includes(c.image)) allImages.push(c.image);
    if (Array.isArray(c.images)) {
      c.images.forEach((img: any) => {
        const url = typeof img === 'string' ? img : img?.image || img?.url;
        if (url && !allImages.includes(url)) allImages.push(url);
      });
    }
  });

  const [activeImageIdx, setActiveImageIdx] = useState<number>(0);
  const [isZoomModalOpen, setIsZoomModalOpen] = useState(false);

  // Collections names
  const prodCollectionNames: string[] = Array.isArray(product.collections)
    ? product.collections.map((colItem: any) => {
        if (typeof colItem === 'object' && colItem !== null) return colItem.name;
        const match = collections.find((c: any) => c.id?.toString() === colItem?.toString());
        return match ? match.name : null;
      }).filter(Boolean)
    : [];

  const gwt = product.gross_weight !== null && product.gross_weight !== undefined ? parseFloat(product.gross_weight) : 0;
  const nwt = product.weight !== null && product.weight !== undefined ? parseFloat(product.weight) : 0;

  // Build pieces list: if comps is empty, treat top-level product as Piece 1
  const displayPieces = comps.length > 0 ? comps : [{
    name: product.item || product.title || 'Piece 1',
    purity: product.purity || '22K',
    metal_type: product.metal_type || 'gold',
    huid: product.huid,
    gross_weight: product.gross_weight,
    weight: product.weight,
    addon_price: product.addon_price,
    making_charge_percent: product.making_charge_percent,
    stones: Array.isArray(product.stones) ? product.stones : []
  }];

  const itemDisplay = product.item || product.title || (comps[0]?.name) || 'Jewellery Piece';

  // Billed Information resolution
  const billedRecords: any[] = Array.isArray(product.billed_records) ? product.billed_records : [];
  const isBilled: boolean = product.is_billed || billedRecords.length > 0 || (!!product.latest_bill_number && product.latest_bill_number !== '1');
  const latestBillNumber: string = (product.latest_bill_number && product.latest_bill_number !== '1')
    ? product.latest_bill_number
    : (billedRecords[0]?.bill_number || '');

  const stockQty = product.stock_quantity ?? product.quantity ?? 1;

  // Format making charge
  const formatMakingCharge = (c: any) => {
    const p = parseFloat(c.making_charge_percent || 0);
    const f = parseFloat(c.addon_price || 0);
    if (p > 0 && f > 0) return `${p}% + ₹${f.toLocaleString('en-IN')}`;
    if (p > 0) return `${p}%`;
    if (f > 0) return `₹${f.toLocaleString('en-IN')}`;
    return '—';
  };

  return (
    <div className="w-full space-y-4 pb-16">
      {/* ── TOP NAVIGATION & ACTION BAR (NO PRINT OPTION) ──────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 sm:px-5 rounded-xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Products
          </button>
          <span className="text-slate-300">|</span>
          <span className="font-mono text-xs font-bold text-slate-900">
            TAG: {product.tag || '—'}
          </span>
          <span className="text-slate-300">•</span>
          <span className="text-xs font-semibold text-slate-700 capitalize truncate max-w-[280px]">
            {itemDisplay}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {!isChecked ? (
            <button
              type="button"
              onClick={handleMarkChecked}
              disabled={isTogglingChecked || !canEdit}
              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-800 transition-all cursor-pointer shadow-2xs disabled:opacity-50"
              title="Mark product as checked in stock"
            >
              {isTogglingChecked ? (
                <span className="w-3.5 h-3.5 border-2 border-slate-500 border-t-transparent rounded-full animate-spin" />
              ) : (
                <span className="w-3 h-3 rounded-full border-2 border-slate-400 shrink-0" />
              )}
              <span>Mark as Checked</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Checked</span>
                {checkedAt && (
                  <span className="font-mono text-emerald-700 font-normal text-[11px]">
                    ({formatCheckedTime(checkedAt)})
                  </span>
                )}
              </span>
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={handleCheckAgain}
                    disabled={isTogglingChecked}
                    className="px-2.5 py-1.5 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg transition-colors cursor-pointer shadow-2xs disabled:opacity-50"
                    title="Update checked date and time to now"
                  >
                    {isTogglingChecked ? '...' : 'Check Again'}
                  </button>
                  <button
                    type="button"
                    onClick={handleRevertChecked}
                    disabled={isTogglingChecked}
                    className="px-2.5 py-1.5 text-xs font-semibold bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    title="Remove checked status and date"
                  >
                    Revert Back
                  </button>
                </>
              )}
            </div>
          )}

          {canEdit && onEdit && (
            <button
              type="button"
              onClick={() => onEdit(product)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 bg-amber-500 hover:bg-amber-400 px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-2xs"
            >
              <Edit className="w-3.5 h-3.5" />
              <span>Edit Product</span>
            </button>
          )}
        </div>
      </div>

      {/* ── SECTION 1: PRODUCT INFORMATION ─────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-slate-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Product Information
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
              stockQty > 0 
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full ${stockQty > 0 ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
              {stockQty > 0 ? `In Stock (${stockQty} pcs)` : 'Out of Stock'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4 text-xs">
          <div>
            <span className="text-slate-500 text-[11px] font-medium block mb-1">Tag Code</span>
            <span className="font-mono font-bold text-slate-900 text-sm block">
              {product.tag || '—'}
            </span>
          </div>

          <div>
            <span className="text-slate-500 text-[11px] font-medium block mb-1">Product Item</span>
            <span className="font-bold text-slate-900 text-sm block capitalize truncate">
              {itemDisplay}
            </span>
          </div>

          <div>
            <span className="text-slate-500 text-[11px] font-medium block mb-1">Vendor Code</span>
            <span className="font-mono font-bold text-slate-900 text-sm block">
              {product.vendor_code || '—'}
            </span>
          </div>

          <div>
            <span className="text-slate-500 text-[11px] font-medium block mb-1">SKU</span>
            <span className="font-mono text-slate-700 text-xs block">
              {product.sku || '—'}
            </span>
          </div>

          <div>
            <span className="text-slate-500 text-[11px] font-medium block mb-1">Collections</span>
            {prodCollectionNames.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {prodCollectionNames.map((colName, i) => (
                  <span key={i} className="px-2 py-0.5 bg-slate-100 text-slate-800 rounded font-semibold text-xs border border-slate-200">
                    {colName}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-slate-400 font-medium">—</span>
            )}
          </div>

          <div>
            <span className="text-slate-500 text-[11px] font-medium block mb-1">System Record ID</span>
            <span className="font-mono text-slate-600 text-xs block">
              #{product.id}
            </span>
          </div>
        </div>
      </div>

      {/* ── SECTION 2: COMPONENT-WISE SPECIFICATIONS & GEMSTONES ───────────── */}
      <div className="space-y-4">
        {displayPieces.map((c: any, cIdx: number) => {
          const cGwt = c.gross_weight !== null && c.gross_weight !== undefined ? parseFloat(c.gross_weight) : 0;
          const cNwt = c.weight !== null && c.weight !== undefined ? parseFloat(c.weight) : 0;
          const cStoneWt = cGwt > cNwt ? (cGwt - cNwt).toFixed(3) : '0.000';
          const cStones = Array.isArray(c.stones) ? c.stones : [];
          const cleanPieceName = (c.name || c.component_type || `Piece ${cIdx + 1}`)
            .replace(/\s*\(Copy\)/g, '')
            .trim();

          const pieceStoneCount = cStones.reduce((acc: number, st: any) => acc + (parseInt(st.quantity) || 1), 0);
          const pieceStoneCarats = cStones.reduce((acc: number, st: any) => acc + (parseFloat(st.weight) || parseFloat(st.carat) || 0), 0);
          const pieceStonePrice = cStones.reduce((acc: number, st: any) => {
            const p = parseFloat(st.price) || parseFloat(st.flat_rate) || 0;
            return acc + p;
          }, 0);

          const pieceIsBilled = Boolean(c.is_billed);
          const pieceBillNum = c.bill_number || latestBillNumber || '—';

          return (
            <div key={c.id || cIdx} className={`bg-white rounded-xl border ${pieceIsBilled ? 'border-rose-300 ring-1 ring-rose-200/80 shadow-xs' : 'border-slate-200 shadow-2xs'} overflow-hidden`}>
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
                      Piece #{cIdx + 1} ({cleanPieceName}) has been invoiced and is permanently locked.
                    </span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded bg-black/20 text-white font-mono text-[11px] font-bold">
                    Locked
                  </span>
                </div>
              )}

              {/* Piece Header Banner */}
              <div className="bg-slate-50/80 px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-md bg-slate-900 text-white text-xs font-bold flex items-center justify-center">
                    {cIdx + 1}
                  </span>
                  <span className="font-bold text-slate-900 text-sm capitalize">
                    {cleanPieceName}
                  </span>
                  {pieceIsBilled && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300 uppercase">
                      Billed - #{pieceBillNum}
                    </span>
                  )}
                  {c.tag && (
                    <span className="font-mono text-xs font-semibold text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                      TAG: {c.tag}
                    </span>
                  )}
                  <span className="text-xs font-semibold text-slate-800 bg-white px-2 py-0.5 rounded border border-slate-200">
                    {c.metal_type ? `${c.metal_type} • ` : ''}{c.purity || '22K'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {(() => {
                    const huidParts = (c.huid || '').replace(/;/g, ',').split(',').map((h: string) => h.trim()).filter(Boolean);
                    if (huidParts.length === 0) return null;
                    return huidParts.map((hCode: string, hIdx: number) => (
                      <span key={hIdx} className="font-mono text-xs text-slate-700 bg-white px-2.5 py-1 rounded border border-slate-200 shadow-2xs">
                        {huidParts.length > 1 ? `HUID ${hIdx + 1}: ` : 'HUID: '}
                        <strong className="text-slate-900">{hCode}</strong>
                      </span>
                    ));
                  })()}
                </div>
              </div>

              {/* Piece Data / Specifications Grid */}
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="bg-slate-50/60 p-3 rounded-lg border border-slate-200">
                    <span className="text-[11px] font-medium text-slate-500 block mb-1">Gross Weight</span>
                    <span className="font-mono font-bold text-slate-900 text-sm block">
                      {cGwt > 0 ? `${cGwt.toFixed(3)} g` : '—'}
                    </span>
                  </div>

                  <div className="bg-slate-50/60 p-3 rounded-lg border border-slate-200">
                    <span className="text-[11px] font-medium text-slate-500 block mb-1">Net Weight</span>
                    <span className="font-mono font-bold text-slate-900 text-sm block">
                      {cNwt > 0 ? `${cNwt.toFixed(3)} g` : '—'}
                    </span>
                  </div>

                  <div className="bg-slate-50/60 p-3 rounded-lg border border-slate-200">
                    <span className="text-[11px] font-medium text-slate-500 block mb-1">Stone Weight</span>
                    <span className="font-mono font-bold text-slate-900 text-sm block">
                      {cStoneWt} g
                    </span>
                  </div>

                  <div className="bg-slate-50/60 p-3 rounded-lg border border-slate-200">
                    <span className="text-[11px] font-medium text-slate-500 block mb-1">Making Charge</span>
                    <span className="font-mono font-bold text-slate-900 text-xs block">
                      {formatMakingCharge(c)}
                    </span>
                  </div>
                </div>

                {/* Measurements (if any) */}
                {(c.inner_diameter || c.thickness || c.width || c.height || c.length || c.drop_length || c.size) && (
                  <div className="bg-slate-50/60 p-3 rounded-lg border border-slate-200 text-xs">
                    <div className="text-[11px] font-bold text-slate-700 uppercase flex items-center gap-1.5 mb-2">
                      <Ruler className="w-3.5 h-3.5 text-slate-500" />
                      <span>Measurements</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-slate-700">
                      {c.inner_diameter && (
                        <div>
                          <span className="text-slate-400 text-[10px] block">Inner Diameter</span>
                          <span className="font-semibold">{c.inner_diameter} mm</span>
                        </div>
                      )}
                      {c.thickness && (
                        <div>
                          <span className="text-slate-400 text-[10px] block">Thickness</span>
                          <span className="font-semibold">{c.thickness} mm</span>
                        </div>
                      )}
                      {c.width && (
                        <div>
                          <span className="text-slate-400 text-[10px] block">Width</span>
                          <span className="font-semibold">{c.width} {c.width_unit || 'mm'}</span>
                        </div>
                      )}
                      {c.height && (
                        <div>
                          <span className="text-slate-400 text-[10px] block">Height / Drop</span>
                          <span className="font-semibold">{c.height} {c.height_unit || 'mm'}</span>
                        </div>
                      )}
                      {c.length && (
                        <div>
                          <span className="text-slate-400 text-[10px] block">Length</span>
                          <span className="font-semibold">{c.length} cm</span>
                        </div>
                      )}
                      {c.size && (
                        <div>
                          <span className="text-slate-400 text-[10px] block">Size</span>
                          <span className="font-semibold">{c.size}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Gemstones of this specific component piece */}
                <div className="pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                      <Gem className="w-3.5 h-3.5 text-slate-600" />
                      <span>Gemstones &amp; Diamonds ({cStones.length})</span>
                    </div>
                    {cStones.length > 0 && (
                      <span className="text-xs font-mono font-semibold text-slate-600">
                        {pieceStoneCarats.toFixed(3)} cts • ₹{pieceStonePrice.toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>

                  {cStones.length === 0 ? (
                    <div className="py-2.5 text-center text-xs text-slate-400 bg-slate-50/40 rounded-lg border border-dashed border-slate-200">
                      No gemstones in this piece
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs min-w-[620px] border-collapse">
                        <thead>
                          <tr className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200 text-[11px] uppercase tracking-wider">
                            <th className="py-2.5 px-3">Gemstone</th>
                            <th className="py-2.5 px-3 w-28">Purity</th>
                            <th className="py-2.5 px-2.5 text-center w-20">Qty</th>
                            <th className="py-2.5 px-3 w-28">Weight (cts)</th>
                            <th className="py-2.5 px-3 w-28">Rate / ct (₹)</th>
                            <th className="py-2.5 px-3 w-28">Flat Rate (₹)</th>
                            <th className="py-2.5 px-3 text-right w-32">Total (₹)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {cStones.map((st: any, sIdx: number) => {
                            const stWt = parseFloat(st.weight) || parseFloat(st.carat) || 0;
                            const stRate = parseFloat(st.rate_per_carat) || 0;
                            const stFlat = parseFloat(st.flat_rate) || 0;
                            const stPrice = parseFloat(st.price) || (stFlat > 0 ? stFlat : (stWt > 0 && stRate > 0 ? stWt * stRate : 0));

                            return (
                              <tr key={sIdx} className="hover:bg-slate-50/50">
                                <td className="py-2 px-3 font-semibold text-slate-900">
                                  {st.stone_name || st.name || 'Natural Diamond'}
                                </td>
                                <td className="py-2 px-3 text-slate-700 font-medium">
                                  {st.purity || '—'}
                                </td>
                                <td className="py-2 px-2.5 text-center font-mono font-medium text-slate-900">
                                  {st.quantity || 1}
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-800">
                                  {stWt > 0 ? `${stWt.toFixed(3)} cts` : '—'}
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-700">
                                  {stRate > 0 ? `₹${stRate.toLocaleString('en-IN')}` : '—'}
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-700">
                                  {stFlat > 0 ? `₹${stFlat.toLocaleString('en-IN')}` : '—'}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                                  {stPrice > 0 ? `₹${stPrice.toLocaleString('en-IN')}` : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot className="bg-slate-50/80 border-t border-slate-200 font-semibold text-xs text-slate-800">
                          <tr>
                            <td colSpan={2} className="py-2 px-3 text-slate-600">
                              Piece Stones Total
                            </td>
                            <td className="py-2 px-2.5 text-center font-mono font-bold">
                              {pieceStoneCount}
                            </td>
                            <td className="py-2 px-3 font-mono font-bold">
                              {pieceStoneCarats.toFixed(3)} cts
                            </td>
                            <td colSpan={2}></td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                              ₹{pieceStonePrice.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* ── SECTION 3: PRODUCT IMAGES & DESCRIPTION ────────────────────────── */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Product Images &amp; Description
          </h3>
          <span className="text-xs text-slate-400">
            {allImages.length} {allImages.length === 1 ? 'image' : 'images'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
          {/* Images preview — auto-adjusting flexbox gallery */}
          <div className="md:col-span-5">
            {allImages.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {allImages.map((imgUrl, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setActiveImageIdx(i);
                      setIsZoomModalOpen(true);
                    }}
                    className="group relative flex-1 min-w-[130px] h-40 rounded-xl bg-slate-50 border border-slate-200 hover:border-amber-400 overflow-hidden flex items-center justify-center transition-all cursor-zoom-in shadow-2xs"
                    title="Click to view full screen"
                  >
                    <img
                      src={imgUrl}
                      alt={`${itemDisplay} ${i + 1}`}
                      className="w-full h-full object-contain p-2 group-hover:scale-105 transition-transform duration-200"
                    />
                    <span className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                      <Maximize2 className="w-3.5 h-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-slate-400 bg-slate-50 rounded-lg border border-slate-200">
                No images uploaded for this product
              </div>
            )}
          </div>

          {/* Description & Notes */}
          <div className="md:col-span-7 space-y-2 text-xs">
            <span className="text-[11px] font-semibold text-slate-500 block uppercase">
              Description / Notes
            </span>
            {product.description ? (
              <div
                className="prose prose-xs max-w-none text-slate-700 bg-slate-50/50 p-3 rounded-lg border border-slate-200 leading-relaxed"
                dangerouslySetInnerHTML={{ __html: product.description }}
              />
            ) : (
              <div className="text-slate-400 italic p-3 bg-slate-50/50 rounded-lg border border-slate-200">
                No description provided.
              </div>
            )}

            {/* Website Dimensions & Custom Measurements */}
            {(() => {
              const meas = product.website_measurements?.raw || (
                (product.length || product.breadth || product.height || product.thickness || product.custom_measurements?.length)
                  ? {
                      length: product.length, length_unit: product.length_unit || 'cm',
                      breadth: product.breadth, breadth_unit: product.breadth_unit || 'mm',
                      height: product.height, height_unit: product.height_unit || 'mm',
                      thickness: product.thickness, thickness_unit: product.thickness_unit || 'mm',
                      custom: product.custom_measurements || []
                    }
                  : null
              );
              if (!meas || !(meas.length || meas.breadth || meas.height || meas.thickness || (meas.custom && meas.custom.length > 0))) return null;
              return (
                <div className="mt-3 p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    <Ruler className="w-3.5 h-3.5 text-amber-600" />
                    <span>Website Specifications</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    {meas.length && (
                      <div>
                        <span className="text-[10px] text-slate-400 block">Length</span>
                        <span className="font-semibold text-slate-800">{meas.length} {meas.length_unit || 'cm'}</span>
                      </div>
                    )}
                    {meas.breadth && (
                      <div>
                        <span className="text-[10px] text-slate-400 block">Breadth (Width)</span>
                        <span className="font-semibold text-slate-800">{meas.breadth} {meas.breadth_unit || 'mm'}</span>
                      </div>
                    )}
                    {meas.height && (
                      <div>
                        <span className="text-[10px] text-slate-400 block">Height</span>
                        <span className="font-semibold text-slate-800">{meas.height} {meas.height_unit || 'mm'}</span>
                      </div>
                    )}
                    {meas.thickness && (
                      <div>
                        <span className="text-[10px] text-slate-400 block">Thickness</span>
                        <span className="font-semibold text-slate-800">{meas.thickness} {meas.thickness_unit || 'mm'}</span>
                      </div>
                    )}
                  </div>
                  {meas.custom && meas.custom.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/60 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      {meas.custom.map((c: any, cIdx: number) => (
                        <div key={cIdx}>
                          <span className="text-[10px] text-slate-400 block">{c.name}</span>
                          <span className="font-semibold text-slate-800">{c.measurement}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      {/* ── SECTION 4: BILLING INFORMATION (AT BOTTOM) ──────────────────────── */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-slate-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Billing Information
            </h3>
          </div>
          {isBilled ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Billed
            </span>
          ) : (
            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-50 text-slate-500 border border-slate-200">
              Not Billed
            </span>
          )}
        </div>

        {isBilled ? (
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-slate-50/80 p-3 rounded-lg border border-slate-200">
                <span className="text-[11px] font-medium text-slate-500 block mb-1">Bill Number</span>
                <span className="font-mono font-bold text-slate-900 text-sm block">
                  #{latestBillNumber || '—'}
                </span>
              </div>

              <div className="bg-slate-50/80 p-3 rounded-lg border border-slate-200">
                <span className="text-[11px] font-medium text-slate-500 block mb-1">Tag Code</span>
                <span className="font-mono font-bold text-slate-900 text-sm block">
                  {product.tag || '—'}
                </span>
              </div>

              <div className="bg-slate-50/80 p-3 rounded-lg border border-slate-200">
                <span className="text-[11px] font-medium text-slate-500 block mb-1">Billed Quantity</span>
                <span className="font-mono font-bold text-slate-900 text-sm block">
                  {billedRecords.reduce((acc: number, r: any) => acc + (parseInt(r.quantity) || 1), 0) || 1} pcs
                </span>
              </div>

              <div className="bg-slate-50/80 p-3 rounded-lg border border-slate-200">
                <span className="text-[11px] font-medium text-slate-500 block mb-1">Customer Phone</span>
                <span className="font-mono font-bold text-slate-900 text-sm block">
                  {billedRecords[0]?.phone_number || '—'}
                </span>
              </div>
            </div>

            {billedRecords.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 mt-2">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 text-[11px] uppercase">
                      <th className="py-2 px-3">Bill Number</th>
                      <th className="py-2 px-3">Tag Code</th>
                      <th className="py-2 px-3 text-center">Quantity</th>
                      <th className="py-2 px-3">Customer Phone</th>
                      <th className="py-2 px-3 text-right">Billed Date &amp; Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {billedRecords.map((rec: any, idx: number) => (
                      <tr key={rec.id || idx} className="hover:bg-slate-50/50">
                        <td className="py-2 px-3 font-mono font-bold text-slate-900">
                          #{rec.bill_number}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-700">
                          {rec.tag || '—'}
                        </td>
                        <td className="py-2 px-3 text-center font-mono font-medium text-slate-900">
                          {rec.quantity || 1}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-700">
                          {rec.phone_number || '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-500 font-mono text-[11px]">
                          {rec.created_at || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="p-3 rounded-lg bg-slate-50/80 border border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span>No billing records found. This item is active in stock.</span>
            <span className="font-mono text-slate-500">Available Stock: {stockQty} pcs</span>
          </div>
        )}
      </div>

      {/* ── FULLSCREEN ZOOM MODAL ──────────────────────────────────────────── */}
      {isZoomModalOpen && allImages.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsZoomModalOpen(false)}
        >
          <div
            className="relative w-full h-full flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={allImages[activeImageIdx]}
              alt={itemDisplay}
              className="max-w-[94vw] max-h-[90vh] object-contain rounded-xl shadow-2xl"
            />

            <button
              type="button"
              onClick={() => setIsZoomModalOpen(false)}
              className="fixed top-4 right-4 text-white bg-white/15 hover:bg-white/30 w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold cursor-pointer transition-colors"
              title="Close"
            >
              ✕
            </button>

            {allImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveImageIdx((prev) => (prev - 1 + allImages.length) % allImages.length)}
                  className="fixed left-4 top-1/2 -translate-y-1/2 text-white bg-white/15 hover:bg-white/30 w-11 h-11 rounded-full flex items-center justify-center text-xl font-bold cursor-pointer transition-colors"
                  title="Previous image"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => setActiveImageIdx((prev) => (prev + 1) % allImages.length)}
                  className="fixed right-4 top-1/2 -translate-y-1/2 text-white bg-white/15 hover:bg-white/30 w-11 h-11 rounded-full flex items-center justify-center text-xl font-bold cursor-pointer transition-colors"
                  title="Next image"
                >
                  ›
                </button>
                <div className="fixed bottom-4 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-white/15 text-white text-xs font-semibold">
                  {activeImageIdx + 1} / {allImages.length}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
