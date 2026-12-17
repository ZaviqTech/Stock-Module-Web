import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import FileUploadBox from './FileUploadBox';
import { 
  Info, Edit, Trash2, Star, Eye, Loader2, Plus, Layers, ArrowLeft, ArrowUp,
  FileSpreadsheet, Package, RefreshCw, ChevronLeft, ChevronRight, 
  ChevronsLeft, ChevronsRight, AlertTriangle, Search, Filter, 
  SlidersHorizontal, Camera, Gem, Scale, Sparkles, X, ChevronDown, ChevronUp, Tag,
  CheckCircle2, ShieldCheck, Hand, Globe
} from 'lucide-react';
import toast from 'react-hot-toast';
import TiptapEditor from './TiptapEditor';
import { adminFetch } from '../utils/api';
import { useConfigStore } from '@/store/configStore';
import ConfirmModal from '@/modals/ConfirmModal';
import LoadingScreen from './LoadingScreen';
import { useAdminDataStore } from '@/store/adminDataStore';
import { useAuthStore } from '@/store/authStore';
import ProductForm from './ProductForm';
import ProductDetailView from './ProductDetailView';
import VisualSearchModal from '@/modals/VisualSearchModal';
import { resolveImageUrl } from '../utils/imageUtils';
import { cleanNumberInput, blockNonNumericKeys } from '../utils/numberInput';

const InfoTooltip = ({ text }: { text: string }) => (
  <span className="relative group inline-flex items-center ml-1.5 cursor-pointer align-middle">
    <Info className="w-3.5 h-3.5 text-gray-500 hover:text-yellow-400 transition-colors" />
    <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 hidden group-hover:block w-56 bg-gray-900/90 backdrop-blur-md border border-gray-700/50 text-black font-bold text-[11px] rounded-lg p-2.5 z-10 text-center shadow-xl whitespace-normal leading-relaxed font-normal opacity-0 group-hover:opacity-100 transition-opacity duration-200">
      {text}
      <div className="absolute top-full left-1/2 transform -translate-x-1/2 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[6px] border-t-gray-900/90"></div>
    </span>
  </span>
);

const renderProductBillBadge = (prod: any) => {
  const billNums: string[] = [];
  if (Array.isArray(prod.billed_records)) {
    prod.billed_records.forEach((r: any) => {
      const bn = String(r.bill_number || '').trim();
      if (bn && !billNums.includes(bn)) billNums.push(bn);
    });
  }
  if (Array.isArray(prod.bill_numbers)) {
    prod.bill_numbers.forEach((bn: any) => {
      const s = String(bn || '').trim();
      if (s && s !== '1' && !billNums.includes(s)) billNums.push(s);
    });
  }
  if (prod.latest_bill_number) {
    const lb = String(prod.latest_bill_number).trim();
    if (lb && lb !== '1' && !billNums.includes(lb)) billNums.push(lb);
  }

  if (billNums.length === 0) return null;

  let text = '';
  if (billNums.length === 1) {
    text = `Bill #${billNums[0]}`;
  } else if (billNums.length === 2) {
    text = `Bill #${billNums[0]}, #${billNums[1]}`;
  } else {
    // If multiple show ..... after 2 bills
    text = `Bill #${billNums[0]}, #${billNums[1]}...`;
  }

  const fullList = billNums.map(b => `#${b}`).join(', ');

  return (
    <span
      className="inline-flex items-center text-[11px] font-mono font-medium text-slate-800 whitespace-nowrap cursor-default"
      title={`Billed: ${fullList}`}
    >
      {text}
    </span>
  );
};

const getImageStatusBadge = (prod: any): { key: 'N' | 'T' | 'Y'; label: string; className: string } => {
  const status = String(prod?.image_status || '').toLowerCase().trim();
  const hasImages = Boolean(
    (Array.isArray(prod?.images) && prod.images.length > 0) || prod?.primary_image_url
  );

  let key: 'N' | 'T' | 'Y' = 'N';
  if (status === 'uploaded' || (hasImages && status !== 'taken_not_uploaded' && status !== 'not_taken')) {
    key = 'Y';
  } else if (status === 'taken_not_uploaded' || status === 'taken' || status === 't') {
    key = 'T';
  } else {
    key = 'N';
  }

  if (key === 'Y') {
    return {
      key: 'Y',
      label: 'Uploaded',
      className: 'bg-blue-50 text-blue-700 border-blue-200 shadow-2xs font-bold font-mono',
    };
  }
  if (key === 'T') {
    return {
      key: 'T',
      label: 'Taken, Not Uploaded',
      className: 'bg-amber-50 text-amber-800 border-amber-300 font-bold font-mono shadow-2xs',
    };
  }
  return {
    key: 'N',
    label: 'Not Taken',
    className: 'bg-slate-100 text-slate-400 border-slate-200 font-bold font-mono',
  };
};

const ProductRow = React.memo(({ 
  prod, 
  collections = [], 
  handleEditProduct, 
  handleDeleteProduct, 
  handlePushToWebsiteSingle,
  handleDirectPushToWebsite,
  handleDirectRemoveFromWebsite,
  handleViewProduct,
  canEdit = true,
  isSelected = false,
  onToggleSelect,
  handleToggleChecked,
  isUpdatingChecked = false,
  pushingProductId = null
}: any) => {
  const prodCollectionNames: string[] = Array.isArray(prod.collections)
    ? prod.collections.map((colItem: any) => {
        if (typeof colItem === 'object' && colItem !== null) return colItem.name;
        const match = collections.find((c: any) => c.id?.toString() === colItem?.toString());
        return match ? match.name : null;
      }).filter(Boolean)
    : [];

  const comps = Array.isArray(prod.components) ? prod.components : [];
  const compNames = comps.map((c: any) => c.name || c.component_type).filter(Boolean);

  const rawImg = prod.primary_image_url || (prod.images && prod.images.length > 0 ? prod.images[0] : null);
  const imgUrl = rawImg ? resolveImageUrl(rawImg) : null;
  const imgStatus = prod.image_status || (rawImg ? 'uploaded' : 'not_taken');

  // Gross weight (GWT) and Net weight (NWT)
  const gwt = prod.gross_weight !== null && prod.gross_weight !== undefined ? parseFloat(prod.gross_weight) : 0;
  const nwt = prod.weight !== null && prod.weight !== undefined ? parseFloat(prod.weight) : 0;


  // Making charges: If both percent and flat exist on any piece, show both!
  const makingInfos = comps.map((c: any) => {
    const p = parseFloat(c.making_charge_percent || 0);
    const f = parseFloat(c.addon_price || 0);
    if (p > 0 && f > 0) return `${p}% + ₹${f.toLocaleString('en-IN')}`;
    if (p > 0) return `${p}%`;
    if (f > 0) return `₹${f.toLocaleString('en-IN')}`;
    return null;
  }).filter(Boolean);

  const makingDisplay = makingInfos.length > 0 
    ? makingInfos.join(' / ') 
    : (prod.addon_price && parseFloat(prod.addon_price) > 0 ? `₹${parseFloat(prod.addon_price).toLocaleString('en-IN')}` : '—');

  // HUIDs
  const huids = comps.map((c: any) => (c.huid || '').trim()).filter(Boolean);

  // Purity
  const purityDisplay = prod.purity || (comps[0]?.purity) || '—';

  // Item name
  const itemDisplay = prod.item || prod.title || (comps[0]?.name) || 'Jewellery';

  return (
    <tr className={`group transition-colors duration-150 border-b border-slate-200/80 ${isSelected ? 'bg-amber-50/80 hover:bg-amber-100/70' : 'hover:bg-slate-50/90 bg-white'}`}>
      {/* Checkbox Selector */}
      <td className="px-1.5 py-2 w-9 text-center align-middle">
        <input 
          type="checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect && onToggleSelect(prod.id)}
          className="w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500 border-slate-300 cursor-pointer align-middle"
        />
      </td>

      {/* 1. Tag Code */}
      <td className="px-2 py-2 whitespace-nowrap align-middle min-w-[75px] max-w-[110px]">
        {(() => {
          const pieceTags = comps.map((c: any) => (c.tag || '').trim()).filter(Boolean);
          const primaryTag = prod.tag || (pieceTags.length > 0 ? pieceTags[0] : '—');
          return (
            <div className="flex flex-col gap-0.5">
              <span className="font-mono font-bold text-xs text-slate-900 whitespace-nowrap">
                {primaryTag}
              </span>
              {pieceTags.length > 0 && !(pieceTags.length === 1 && pieceTags[0] === prod.tag) && (
                <span className="text-[10px] text-slate-500 font-mono truncate max-w-[100px]" title={`Piece tags: ${pieceTags.join(', ')}`}>
                  {pieceTags.join(', ')}
                </span>
              )}
            </div>
          );
        })()}
      </td>

      {/* 2. Item */}
      <td className="px-2 py-2 min-w-[90px] max-w-[140px] align-middle">
        <span className="font-bold text-xs text-slate-900 truncate block" title={itemDisplay}>
          {itemDisplay}
        </span>
      </td>

      {/* 3. Separate Checked / Unchecked Column */}
      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[80px]">
        {isUpdatingChecked ? (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300 animate-pulse">
            <RefreshCw className="w-2.5 h-2.5 animate-spin text-amber-700" />
            <span>Updating...</span>
          </span>
        ) : (
          <div className="flex flex-col items-center justify-center">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleToggleChecked && handleToggleChecked(prod.id, true);
              }}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer border ${
                prod.is_checked
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                  : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 hover:text-slate-700'
              }`}
              title={prod.is_checked ? 'Checked (Click to update verification date & time)' : 'Click to mark as Checked'}
            >
              <CheckCircle2 className={`w-3 h-3 ${prod.is_checked ? 'text-emerald-600' : 'text-slate-400'}`} />
              <span>{prod.is_checked ? 'Checked' : 'Unchecked'}</span>
            </button>
            {prod.is_checked && prod.checked_at && (
              <span className="text-[10px] text-slate-500 font-mono mt-0.5 leading-none block whitespace-nowrap" title={`Checked on: ${new Date(prod.checked_at).toLocaleString('en-IN')}`}>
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

      {/* 4. Purity */}
      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[50px] font-bold text-xs text-slate-900">
        {purityDisplay}
      </td>

      {/* 5. Quantity */}
      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[50px] text-xs">
        <span className="font-bold text-slate-900 font-mono">
          {prod.quantity !== null && prod.quantity !== undefined ? prod.quantity : 1}
        </span>
      </td>

      {/* 6. GWT (Gross Weight) */}
      <td className="px-2 py-2 whitespace-nowrap text-right font-mono text-xs font-bold text-slate-900 align-middle min-w-[65px]">
        {gwt > 0 ? `${gwt.toFixed(3)} g` : '—'}
      </td>

      {/* 7. NWT (Net Weight) */}
      <td className="px-2 py-2 whitespace-nowrap text-right font-mono text-xs font-bold text-slate-900 align-middle min-w-[65px]">
        {nwt > 0 ? `${nwt.toFixed(3)} g` : '—'}
      </td>

      {/* 8. Website Status (Y/N) */}
      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[65px]">
        {prod.is_on_website ? (
          <span
            className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-300 text-xs font-black font-mono shadow-2xs"
            title="Pushed to Website: Yes (Y)"
          >
            Y
          </span>
        ) : (
          <span
            className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-slate-100 text-slate-400 border border-slate-200 text-xs font-bold font-mono"
            title="Pushed to Website: No (N)"
          >
            N
          </span>
        )}
      </td>

      {/* 9. Images (N / T / Y) */}
      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[60px]">
        {(() => {
          const img = getImageStatusBadge(prod);
          return (
            <span
              className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-xs border ${img.className}`}
              title={`Images: ${img.label} (${img.key})`}
            >
              {img.key}
            </span>
          );
        })()}
      </td>

      {/* 9. Making Price */}
      <td className="px-2 py-2 text-center font-mono text-xs font-bold text-slate-900 align-middle min-w-[75px] max-w-[110px]">
        {makingInfos.length === 0 ? (
          prod.addon_price && parseFloat(prod.addon_price) > 0 ? (
            <span className="whitespace-nowrap">₹{parseFloat(prod.addon_price).toLocaleString('en-IN')}</span>
          ) : (
            <span className="text-slate-400 font-mono">—</span>
          )
        ) : makingInfos.length === 1 ? (
          <span className="whitespace-nowrap">{makingInfos[0]}</span>
        ) : (
          <div className="flex flex-col items-center justify-center gap-0.5 max-w-[110px] mx-auto" title={`All Making Charges (${makingInfos.length} pieces):\n${makingInfos.map((m: string, idx: number) => `Piece ${idx + 1}: ${m}`).join('\n')}`}>
            <span className="text-xs font-bold text-slate-900 whitespace-nowrap">{makingInfos[0]}</span>
            <span className="text-[9px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-1 py-0.2 rounded cursor-help transition-colors whitespace-nowrap">
              +{makingInfos.length - 1} pcs
            </span>
          </div>
        )}
      </td>



      {/* 10. Bill Number Column (Second Last, right before Action buttons) */}
      <td className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[70px]">
        {(() => {
          const billNums: string[] = [];
          if (Array.isArray(prod.billed_records)) {
            prod.billed_records.forEach((r: any) => {
              const bn = String(r.bill_number || '').trim();
              if (bn && !billNums.includes(bn)) billNums.push(bn);
            });
          }
          if (Array.isArray(prod.bill_numbers)) {
            prod.bill_numbers.forEach((bn: any) => {
              const s = String(bn || '').trim();
              if (s && s !== '1' && !billNums.includes(s)) billNums.push(s);
            });
          }
          if (prod.latest_bill_number) {
            const lb = String(prod.latest_bill_number).trim();
            if (lb && lb !== '1' && !billNums.includes(lb)) billNums.push(lb);
          }

          if (billNums.length === 0) {
            return <span className="text-slate-400 font-mono text-xs">-</span>;
          }

          let display = '';
          if (billNums.length === 1) {
            display = `#${billNums[0]}`;
          } else if (billNums.length === 2) {
            display = `#${billNums[0]}, #${billNums[1]}`;
          } else {
            display = `#${billNums[0]}, #${billNums[1]}...`;
          }

          const fullList = billNums.map(b => `#${b}`).join(', ');

          return (
            <span
              className="font-mono text-[11px] font-semibold text-slate-900 whitespace-nowrap cursor-default"
              title={`Billed: ${fullList}`}
            >
              {display}
            </span>
          );
        })()}
      </td>

      {/* 11. Actions (Sticky Right Column) */}
      <td className={`px-2 py-2 text-right whitespace-nowrap align-middle sticky right-0 transition-colors z-10 ${isSelected ? 'bg-amber-50/95 group-hover:bg-amber-100/90' : 'bg-white/95 group-hover:bg-slate-50/95'} border-l border-slate-200/70 shadow-[-4px_0_8px_-2px_rgba(0,0,0,0.05)] min-w-[75px]`}>
        <div className="flex items-center justify-end gap-1">
          <Link 
            href={`/products/view?id=${prod.id}`}
            className="p-1 text-blue-600 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center" 
            title="View Product"
          >
            <Eye className="w-3.5 h-3.5" />
          </Link>
          {canEdit && (
            <>
              <button 
                onClick={() => handleEditProduct(prod)} 
                className="p-1 text-amber-600 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center" 
                title="Edit Product"
              >
                <Edit className="w-3.5 h-3.5" />
              </button>
              <button 
                onClick={() => handleDeleteProduct(prod.id)} 
                className="p-1 text-red-600 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center" 
                title="Delete Product"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
});
ProductRow.displayName = 'ProductRow';

const CollectionRow = React.memo(({ col, index, page, handleEditCollection, handleDeleteCollection, products, canEdit = true }: any) => {
  const productsCount = products 
    ? products.filter((p: any) => 
        p.collections && p.collections.some((cId: any) => (typeof cId === 'object' ? cId.id : cId)?.toString() === col.id.toString())
      ).length 
    : (col.products_count || 0);

  return (
    <tr className="transition-colors duration-200">
      <td className="px-4 py-3 font-medium text-gray-300">#{col.id}</td>
      <td className="px-4 py-3 text-white font-semibold">{col.name}</td>
      <td className="px-4 py-3 text-gray-300 font-mono text-xs">{col.slug}</td>
      <td className="px-4 py-3 text-gray-300 text-center font-bold">{productsCount}</td>
      <td className="px-4 py-3 text-right space-x-3">
        {canEdit && (
          <>
            <button onClick={() => handleEditCollection(col)} className="text-yellow-500 hover:text-yellow-400 transition-colors" title="Edit Collection"><Edit className="w-4 h-4 inline" /></button>
            <button onClick={() => handleDeleteCollection(col.id)} className="text-red-500 hover:text-red-400 transition-colors" title="Delete Collection"><Trash2 className="w-4 h-4 inline" /></button>
          </>
        )}
      </td>
    </tr>
  );
});
const ProductMobileCard = React.memo(({ 
  prod, 
  collections = [], 
  handleEditProduct, 
  handleDeleteProduct, 
  handlePushToWebsiteSingle,
  handleDirectPushToWebsite,
  handleDirectRemoveFromWebsite,
  handleViewProduct,
  canEdit = true,
  isSelected = false,
  onToggleSelect,
  handleToggleChecked,
  isUpdatingChecked = false,
  pushingProductId = null
}: any) => {
  const prodCollectionNames: string[] = Array.isArray(prod.collections)
    ? prod.collections.map((colItem: any) => {
        if (typeof colItem === 'object' && colItem !== null) return colItem.name;
        const match = collections.find((c: any) => c.id?.toString() === colItem?.toString());
        return match ? match.name : null;
      }).filter(Boolean)
    : [];

  const rawImg = prod.primary_image_url || (prod.images && prod.images.length > 0 ? prod.images[0] : null);
  const imgUrl = rawImg ? resolveImageUrl(rawImg) : null;
  let baseZoom = 1.0;
  let offsetX = 0;
  let offsetY = 0;
  let parsedMeta = prod.image_metadata;
  if (typeof parsedMeta === 'string') {
    try { parsedMeta = JSON.parse(parsedMeta); } catch { parsedMeta = []; }
  }
  if (prod.images && Array.isArray(parsedMeta) && rawImg) {
    const idx = prod.images.indexOf(rawImg);
    const targetMeta = idx !== -1 ? parsedMeta[idx] : parsedMeta[0];
    if (targetMeta) {
      if (typeof targetMeta === 'number') baseZoom = targetMeta;
      else if (typeof targetMeta === 'object' && targetMeta !== null) {
        baseZoom = Number(targetMeta.zoom) || 1.0;
        offsetX = Number(targetMeta.x) || 0;
        offsetY = Number(targetMeta.y) || 0;
      }
    }
  }

  const gwt = prod.gross_weight !== null && prod.gross_weight !== undefined ? parseFloat(prod.gross_weight) : 0;
  const nwt = prod.weight !== null && prod.weight !== undefined ? parseFloat(prod.weight) : 0;
  const comps = Array.isArray(prod.components) ? prod.components : [];
  const huids = comps.map((c: any) => (c.huid || '').trim()).filter(Boolean);

  return (
    <div className={`rounded-2xl border p-3.5 shadow-sm space-y-3 transition-colors ${isSelected ? 'bg-amber-50/70 border-amber-300 ring-1 ring-amber-300' : 'bg-white border-slate-200'}`}>
      <div className="flex items-start gap-3">
        {/* Checkbox Selector */}
        <div className="pt-1">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelect && onToggleSelect(prod.id)}
            className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-slate-300 cursor-pointer"
          />
        </div>

        {/* Product Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-1.5">
            <h4 className="font-bold text-xs text-slate-900 leading-snug line-clamp-2" title={prod.title}>
              {prod.title}
            </h4>
            {prod.purity && (
              <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200 whitespace-nowrap">
                {prod.purity}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 mt-1.5 text-[11px] font-mono text-slate-700 flex-wrap">
            {prod.tag && (
              <span className="text-amber-900 font-bold bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                TAG: {prod.tag}
              </span>
            )}
            {prod.item && (
              <span className="font-semibold text-slate-800 bg-slate-100 px-1.5 py-0.2 rounded">
                {prod.item}
              </span>
            )}
            {isUpdatingChecked ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300 animate-pulse shrink-0">
                <RefreshCw className="w-2.5 h-2.5 animate-spin text-amber-700" />
                <span>Updating...</span>
              </span>
            ) : (
              <div className="inline-flex flex-col items-center">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleChecked && handleToggleChecked(prod.id, true);
                  }}
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold transition-all cursor-pointer border ${
                    prod.is_checked
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                      : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 hover:text-slate-700'
                  }`}
                  title={prod.is_checked ? 'Verified / Checked in stock (Click to update date)' : 'Not verified / checked (Click to mark checked)'}
                >
                  <CheckCircle2 className={`w-3 h-3 ${prod.is_checked ? 'text-emerald-600' : 'text-slate-400'}`} />
                  <span>{prod.is_checked ? 'Checked' : 'Unchecked'}</span>
                </button>
                {prod.is_checked && prod.checked_at && (
                  <span className="text-[9px] text-slate-500 font-mono leading-none mt-0.5">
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
            {renderProductBillBadge(prod)}
            <span className="text-slate-700 font-bold font-mono">Qty: {prod.quantity !== null && prod.quantity !== undefined ? prod.quantity : 1}</span>
            <span className="text-slate-500 font-medium">GWT: {gwt.toFixed(2)}g</span>
            <span className="text-amber-800 font-bold">NWT: {nwt.toFixed(2)}g</span>
          </div>

          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold border font-mono ${
              prod.is_on_website
                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                : 'bg-slate-100 text-slate-500 border-slate-200'
            }`}>
              Web: {prod.is_on_website ? 'Y' : 'N'}
            </span>
            {(() => {
              const img = getImageStatusBadge(prod);
              return (
                <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold border font-mono ${img.className}`} title={`Images: ${img.label}`}>
                  Images: {img.key}
                </span>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex items-center justify-end pt-2.5 border-t border-slate-100">

        <div className="flex items-center gap-1.5">
          <Link
            href={`/products/view?id=${prod.id}`}
            className="p-1.5 rounded-xl text-blue-600 hover:text-blue-700 hover:bg-blue-50 active:scale-95 transition-all border border-blue-200 inline-flex items-center justify-center"
            title="View Product"
            aria-label="View Details"
          >
            <Eye className="w-4 h-4" />
          </Link>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => handleEditProduct(prod)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold active:scale-95 transition-all shadow-xs"
                title="Edit Product"
              >
                <Edit className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteProduct(prod.id)}
                className="p-1.5 rounded-xl text-rose-500 hover:text-rose-700 hover:bg-rose-50 active:scale-95 transition-all border border-rose-200"
                title="Delete Product"
                aria-label="Delete"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
});
ProductMobileCard.displayName = 'ProductMobileCard';

const CollectionMobileCard = React.memo(({ col, handleEditCollection, handleDeleteCollection, products, canEdit = true }: any) => {
  const productsCount = products 
    ? products.filter((p: any) => 
        p.collections && p.collections.some((cId: any) => (typeof cId === 'object' ? cId.id : cId)?.toString() === col.id.toString())
      ).length 
    : (col.products_count || 0);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-mono text-slate-400">#{col.id}</span>
            <h4 className="font-bold text-xs text-slate-900">{col.name}</h4>
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5">{col.slug}</div>
        </div>
        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
          {productsCount} {productsCount === 1 ? 'item' : 'items'}
        </span>
      </div>

      <div className="flex items-center justify-end gap-2 pt-2.5 border-t border-slate-100">
        {canEdit && (
          <>
            <button
              type="button"
              onClick={() => handleEditCollection(col)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold active:scale-95 transition-all shadow-xs"
            >
              <Edit className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              onClick={() => handleDeleteCollection(col.id)}
              className="p-2 rounded-xl text-rose-500 hover:text-rose-700 hover:bg-rose-50 active:scale-95 transition-all border border-rose-200"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </>
        )}
      </div>
    </div>
  );
});
CollectionMobileCard.displayName = 'CollectionMobileCard';

interface PaginationControlsProps {
  currentPage: number;
  totalPages: number;
  totalCount?: number;
  pageSize?: number;
  onPageChange?: (newPage: number) => void;
  onPageSizeChange?: (newPageSize: number) => void;
  pageSizeOptions?: number[];
  isLoading?: boolean;
  itemLabel?: string;
  setPage?: (page: number) => void;
  fetchFn?: (page: number) => void;
}

const PaginationControls = ({ 
  currentPage, 
  totalPages, 
  totalCount,
  pageSize = 8,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [8, 12, 24, 48],
  isLoading = false,
  itemLabel = 'items',
  setPage, 
  fetchFn 
}: PaginationControlsProps) => {
  const handlePageClick = (pageNumber: number) => {
    if (pageNumber === currentPage || pageNumber < 1 || pageNumber > totalPages || isLoading) return;
    if (onPageChange) {
      onPageChange(pageNumber);
    } else {
      if (setPage) setPage(pageNumber);
      if (fetchFn) fetchFn(pageNumber);
    }
  };

  const from = totalCount && totalCount > 0 ? (currentPage - 1) * pageSize + 1 : 0;
  const to = totalCount && totalCount > 0 ? Math.min(currentPage * pageSize, totalCount) : 0;

  // Generate page numbers with smart ellipsis
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (currentPage > 3) {
        pages.push('...');
      }
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);
      for (let i = start; i <= end; i++) {
        if (!pages.includes(i)) pages.push(i);
      }
      if (currentPage < totalPages - 2) {
        pages.push('...');
      }
      if (!pages.includes(totalPages)) pages.push(totalPages);
    }
    return pages;
  };

  if (totalCount !== undefined && totalCount === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 bg-white text-xs text-slate-600 select-none">
      {/* Left: Range and Count info */}
      <div className="flex items-center gap-2">
        {totalCount !== undefined && totalCount > 0 ? (
          <span>
            Showing <strong className="font-bold text-slate-900">{from}</strong> to <strong className="font-bold text-slate-900">{to}</strong> of <strong className="font-bold text-slate-900">{totalCount}</strong> {itemLabel}
          </span>
        ) : (
          <span>Page <strong className="font-bold text-slate-900">{currentPage}</strong> of <strong className="font-bold text-slate-900">{totalPages}</strong></span>
        )}
      </div>

      {/* Right: Page Size Selector + Page Navigation Buttons */}
      <div className="flex items-center gap-3">
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <span>Per page:</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              disabled={isLoading}
              className="bg-white border border-slate-300 text-slate-800 font-semibold text-xs rounded-lg px-2 py-1 outline-none focus:border-amber-500 cursor-pointer shadow-xs disabled:opacity-50"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            {/* First Page */}
            {totalPages > 4 && (
              <button
                type="button"
                disabled={currentPage === 1 || isLoading}
                onClick={() => handlePageClick(1)}
                className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-xs"
                title="First Page"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Previous */}
            <button
              type="button"
              disabled={currentPage === 1 || isLoading}
              onClick={() => handlePageClick(currentPage - 1)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center gap-1 shadow-xs"
              title="Previous Page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline text-xs">Prev</span>
            </button>

            {/* Page Numbers */}
            <div className="flex items-center gap-1">
              {getPageNumbers().map((p, idx) => {
                if (p === '...') {
                  return (
                    <span key={`ellipsis-${idx}`} className="px-1.5 py-0.5 text-slate-400 font-bold">
                      ...
                    </span>
                  );
                }
                const isCurrent = p === currentPage;
                return (
                  <button
                    key={`page-${p}`}
                    type="button"
                    disabled={isLoading}
                    onClick={() => handlePageClick(Number(p))}
                    className={`min-w-[28px] h-7 px-2 rounded-lg text-xs font-bold transition-all shadow-xs ${
                      isCurrent
                        ? 'bg-amber-500 border border-amber-600 text-white shadow-amber-500/20'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900 hover:border-slate-300'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>

            {/* Next */}
            <button
              type="button"
              disabled={currentPage === totalPages || isLoading}
              onClick={() => handlePageClick(currentPage + 1)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center gap-1 shadow-xs"
              title="Next Page"
            >
              <span className="hidden sm:inline text-xs">Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {/* Last Page */}
            {totalPages > 4 && (
              <button
                type="button"
                disabled={currentPage === totalPages || isLoading}
                onClick={() => handlePageClick(totalPages)}
                className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-xs"
                title="Last Page"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default function AdminProducts({ defaultTab = 'products' }: { defaultTab?: 'collections' | 'categories' | 'products' | 'reviews' }) {
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);
  const API_BASE_URL = `${apiBaseUrl}/admin_panel`;

  const [activeTab, setActiveTab] = useState<'collections' | 'products' | 'reviews'>(
    (defaultTab as any) === 'brands' || (defaultTab as any) === 'categories' ? 'products' : (defaultTab as any)
  );

  useEffect(() => {
    if ((defaultTab as string) === 'brands' || (defaultTab as string) === 'categories') {
      setActiveTab('products');
    } else {
      setActiveTab(defaultTab as any);
    }
  }, [defaultTab]);

  const router = useRouter();
  const searchParams = useSearchParams();

  // Handle ?edit=ID URL parameter (e.g. from /products/view?id=...)
  useEffect(() => {
    const editId = searchParams.get('edit');
    if (editId) {
      const numId = Number(editId);
      if (!isNaN(numId) && numId > 0) {
        setEditingProductId(numId);
        setIsBatchPushActive(false);
        setIsCreatingProduct(true);
      }
    }
  }, [searchParams]);

  const clearEditParam = () => {
    try {
      if (typeof window !== 'undefined' && searchParams.get('edit')) {
        router.replace('/products');
      }
    } catch (e) {}
  };

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('bullionkart_product_draft');
        localStorage.removeItem('bullionkart_product_draft_v3');
      }
    } catch (e) {}
  }, []);

  const [isCreatingProduct, setIsCreatingProduct] = useState(false);
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  const [pushingProductId, setPushingProductId] = useState<number | null>(null);

  // Batch Push to Website & Product Selection states
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
  const [batchPushProductIds, setBatchPushProductIds] = useState<number[]>([]);
  const [batchPushCurrentPos, setBatchPushCurrentPos] = useState<number>(0);
  const [isBatchPushActive, setIsBatchPushActive] = useState<boolean>(false);
  const [bulkWebsiteAction, setBulkWebsiteAction] = useState<'push' | 'remove' | null>(null);
  const [isBulkWebsiteLoading, setIsBulkWebsiteLoading] = useState(false);
  const [directPushProduct, setDirectPushProduct] = useState<any>(null);
  const [directRemoveProduct, setDirectRemoveProduct] = useState<any>(null);
  const [isVerifyingWebsite, setIsVerifyingWebsite] = useState(false);

  const [isCreatingCollection, setIsCreatingCollection] = useState(false);
  const [editingCollectionId, setEditingCollectionId] = useState<number | null>(null);
  const isFormActive = isCreatingProduct || isCreatingCollection;

  const { 
    collections, setCollections,
    brands, setBrands,
    products, setProducts, appendProducts,
    isProductsLoaded, isCollectionsLoaded, isBrandsLoaded,
    isProductsLoading, setProductsLoading,
    isProductsRefreshing, setProductsRefreshing,
    updateProductInStore, addProductToStore, removeProductFromStore
  } = useAdminDataStore();
  
  const adminUser = useAuthStore((state) => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';

  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isServerError, setIsServerError] = useState(false);
  const [serverErrorMessage, setServerErrorMessage] = useState('');

  const isProductsTableLoading = !isServerError && ((!isProductsLoaded && products.length === 0) || (isLoading && products.length === 0) || (isProductsLoading && products.length === 0));
  const isCollectionsTableLoading = !isServerError && ((!isCollectionsLoaded && collections.length === 0) || (isLoading && collections.length === 0));
  
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [productToDelete, setProductToDelete] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [deleteCollectionModalOpen, setDeleteCollectionModalOpen] = useState(false);
  const [collectionToDelete, setCollectionToDelete] = useState<number | null>(null);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);
  
  const [draftModalOpen, setDraftModalOpen] = useState(false);

  // Filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [searchBackendQuery, setSearchBackendQuery] = useState('');
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isFetchingSuggestions, setIsFetchingSuggestions] = useState(false);
  const [filterCollectionId, setFilterCollectionId] = useState('');


  // Advanced Search & Filter states
  const [isAdvancedSearchOpen, setIsAdvancedSearchOpen] = useState(false);
  const [isVisualSearchModalOpen, setIsVisualSearchModalOpen] = useState(false);
  const [filterTag, setFilterTag] = useState('');
  const [filterMinWeight, setFilterMinWeight] = useState('');
  const [filterMaxWeight, setFilterMaxWeight] = useState('');
  const [filterPurity, setFilterPurity] = useState('');
  const [filterStone, setFilterStone] = useState('');
  const [filterMetalType, setFilterMetalType] = useState('');
  const [filterHuid, setFilterHuid] = useState('');
  const [filterIsChecked, setFilterIsChecked] = useState('');
  const [filterIsOnWebsite, setFilterIsOnWebsite] = useState('');
  const [filterItemType, setFilterItemType] = useState('');

  const [dbPurities, setDbPurities] = useState<string[]>([]);
  const [dbGoldPurities, setDbGoldPurities] = useState<string[]>([]);
  const [dbSilverPurities, setDbSilverPurities] = useState<string[]>([]);
  const [dbMetals, setDbMetals] = useState<string[]>([]);
  const [dbItemTypes, setDbItemTypes] = useState<string[]>([]);

  // Header Metal Switcher state
  const [headerMetal, setHeaderMetal] = useState<'gold' | 'silver' | 'all'>('gold');

  // Gold-specific purity counts and weights
  const [dbGoldCounts, setDbGoldCounts] = useState<{ '24K': number; '22K': number; '18K': number }>({
    '24K': 0,
    '22K': 0,
    '18K': 0,
  });
  const [dbGoldWeights, setDbGoldWeights] = useState<{ '24K': number; '22K': number; '18K': number }>({
    '24K': 0,
    '22K': 0,
    '18K': 0,
  });
  const [dbGoldTotalCount, setDbGoldTotalCount] = useState<number>(0);
  const [dbGoldTotalNetWeight, setDbGoldTotalNetWeight] = useState<number>(0);

  // Silver-specific purity counts and weights
  const [dbSilverCounts, setDbSilverCounts] = useState<{ '999': number; '925': number; 'Other': number }>({
    '999': 0,
    '925': 0,
    'Other': 0,
  });
  const [dbSilverWeights, setDbSilverWeights] = useState<{ '999': number; '925': number; 'Other': number }>({
    '999': 0,
    '925': 0,
    'Other': 0,
  });
  const [dbSilverTotalCount, setDbSilverTotalCount] = useState<number>(0);
  const [dbSilverTotalNetWeight, setDbSilverTotalNetWeight] = useState<number>(0);

  const [dbTotalCount, setDbTotalCount] = useState<number>(0);
  const [dbTotalNetWeight, setDbTotalNetWeight] = useState<number>(0);

  const applyFilterOptionsPayload = React.useCallback((pRaw: any, raw: any) => {
    const pData = (pRaw && pRaw.data !== undefined) ? pRaw.data : pRaw;
    if (pData) {
      const goldObj = pData?.gold || (pData?.purity_counts && !pData?.silver ? pData : null);
      if (goldObj) {
        if (goldObj.purity_counts) setDbGoldCounts(goldObj.purity_counts);
        if (goldObj.purity_weights) setDbGoldWeights(goldObj.purity_weights);
        const gCount = goldObj.total_count ?? pData?.total_count ?? pRaw?.data?.total_count;
        if (gCount !== undefined) setDbGoldTotalCount(gCount);
        const gWeight = goldObj.total_net_weight ?? pData?.total_net_weight ?? pRaw?.data?.total_net_weight;
        if (gWeight !== undefined) setDbGoldTotalNetWeight(gWeight);
      } else {
        const counts = pData?.purity_counts || pData?.data?.purity_counts;
        if (counts) setDbGoldCounts(counts);
        const weights = pData?.purity_weights || pData?.data?.purity_weights;
        if (weights) setDbGoldWeights(weights);
        const totCount = pData?.total_count ?? pRaw?.data?.total_count;
        if (totCount !== undefined) setDbGoldTotalCount(totCount);
        const totWeight = pData?.total_net_weight ?? pRaw?.data?.total_net_weight;
        if (totWeight !== undefined) setDbGoldTotalNetWeight(totWeight);
      }

      const silverObj = pData?.silver;
      if (silverObj) {
        if (silverObj.purity_counts) setDbSilverCounts(silverObj.purity_counts);
        if (silverObj.purity_weights) setDbSilverWeights(silverObj.purity_weights);
        if (silverObj.total_count !== undefined) setDbSilverTotalCount(silverObj.total_count);
        if (silverObj.total_net_weight !== undefined) setDbSilverTotalNetWeight(silverObj.total_net_weight);
      }

      const totCount = pData?.total_count ?? pRaw?.data?.total_count;
      if (totCount !== undefined) setDbTotalCount(totCount);
      const totWeight = pData?.total_net_weight ?? pRaw?.data?.total_net_weight;
      if (totWeight !== undefined) setDbTotalNetWeight(totWeight);
    }

    const data = (raw && raw.data !== undefined) ? raw.data : raw;
    if (data) {
      if (Array.isArray(data?.purities)) setDbPurities(data.purities);
      if (Array.isArray(data?.gold_purities)) setDbGoldPurities(data.gold_purities);
      if (Array.isArray(data?.silver_purities)) setDbSilverPurities(data.silver_purities);
      if (Array.isArray(data?.metals)) setDbMetals(data.metals);
      if (Array.isArray(data?.items)) setDbItemTypes(data.items);
      else if (Array.isArray(data?.types)) setDbItemTypes(data.types);

      const goldData = data?.gold || (data?.purity_counts && !data?.silver ? data : null);
      if (goldData) {
        if (goldData.purity_counts) setDbGoldCounts(goldData.purity_counts);
        if (goldData.purity_weights) setDbGoldWeights(goldData.purity_weights);
        const gCount = goldData.total_count ?? data?.total_count ?? raw?.data?.total_count;
        if (gCount !== undefined) setDbGoldTotalCount(gCount);
        const gWeight = goldData.total_net_weight ?? data?.total_net_weight ?? raw?.data?.total_net_weight;
        if (gWeight !== undefined) setDbGoldTotalNetWeight(gWeight);
      }
      if (data?.silver) {
        if (data.silver.purity_counts) setDbSilverCounts(data.silver.purity_counts);
        if (data.silver.purity_weights) setDbSilverWeights(data.silver.purity_weights);
        if (data.silver.total_count !== undefined) setDbSilverTotalCount(data.silver.total_count);
        if (data.silver.total_net_weight !== undefined) setDbSilverTotalNetWeight(data.silver.total_net_weight);
      }

      const totCount = data?.total_count ?? raw?.data?.total_count;
      if (totCount !== undefined) setDbTotalCount(totCount);
      const totWeight = data?.total_net_weight ?? raw?.data?.total_net_weight;
      if (totWeight !== undefined) setDbTotalNetWeight(totWeight);
    }
  }, []);

  const loadFilterOptions = React.useCallback(async (forceRefresh = false) => {
    const storeState = useAdminDataStore.getState();
    if (!forceRefresh && storeState.isProductFilterOptionsLoaded) {
      applyFilterOptionsPayload(storeState.productPurityCounts, storeState.productFilterOptions);
      return;
    }

    try {
      let pRaw: any = null;
      try {
        const pRes = await adminFetch(`${apiBaseUrl}/products/purity-counts/`);
        if (pRes.ok) {
          const pText = await pRes.text();
          pRaw = pText ? JSON.parse(pText) : null;
          storeState.setProductPurityCounts(pRaw);
        }
      } catch (e) {}

      let raw: any = null;
      const res = await adminFetch(`${apiBaseUrl}/products/filter-options/`);
      if (res.ok) {
        const text = await res.text();
        raw = text ? JSON.parse(text) : null;
        storeState.setProductFilterOptions(raw);
      }

      applyFilterOptionsPayload(pRaw, raw);
    } catch (err) {}
  }, [apiBaseUrl, applyFilterOptionsPayload]);

  useEffect(() => {
    loadFilterOptions();
  }, [loadFilterOptions]);

  const activeTargetMetal = useMemo(() => {
    const fromFilter = (filterMetalType || '').trim().toLowerCase();
    if (fromFilter) return fromFilter;
    if (headerMetal !== 'all') return headerMetal;
    return '';
  }, [filterMetalType, headerMetal]);

  const availablePurities = useMemo(() => {
    let baseList: string[] = [];
    if (activeTargetMetal === 'gold') {
      if (dbGoldPurities.length > 0) {
        baseList = dbGoldPurities;
      } else {
        baseList = dbPurities.filter(p => !['925', 'sterling', 'silver'].some(s => p.toLowerCase().includes(s)));
      }
    } else if (activeTargetMetal === 'silver') {
      if (dbSilverPurities.length > 0) {
        baseList = dbSilverPurities;
      } else {
        baseList = dbPurities.filter(p => !['24k', '22k', '18k', '14k'].some(s => p.toLowerCase().includes(s)));
      }
    } else {
      baseList = dbPurities;
    }

    const set = new Set<string>(baseList);
    products.forEach((p: any) => {
      const pMetal = String(p.metal_type || '').toLowerCase();
      const matches = !activeTargetMetal || pMetal.includes(activeTargetMetal);
      if (matches && p.purity && String(p.purity).trim()) {
        set.add(String(p.purity).trim());
      }
      if (Array.isArray(p.components)) {
        p.components.forEach((c: any) => {
          const cMetal = String(c.metal_type || pMetal).toLowerCase();
          const compMatches = !activeTargetMetal || cMetal.includes(activeTargetMetal);
          if (compMatches && c.purity && String(c.purity).trim()) {
            set.add(String(c.purity).trim());
          }
        });
      }
    });

    if (activeTargetMetal === 'gold') {
      return Array.from(set).filter(p => !p.toLowerCase().includes('925') && !p.toLowerCase().includes('sterling')).sort();
    }
    if (activeTargetMetal === 'silver') {
      return Array.from(set).filter(p => !p.toUpperCase().includes('24K') && !p.toUpperCase().includes('22K') && !p.toUpperCase().includes('18K')).sort();
    }
    return Array.from(set).filter(Boolean).sort();
  }, [dbPurities, dbGoldPurities, dbSilverPurities, products, activeTargetMetal]);

  const availableMetals = useMemo(() => {
    const set = new Set<string>(dbMetals);
    products.forEach((p: any) => {
      if (p.metal_type && String(p.metal_type).trim()) set.add(String(p.metal_type).trim().toLowerCase());
      if (Array.isArray(p.components)) {
        p.components.forEach((c: any) => {
          if (c.metal_type && String(c.metal_type).trim()) set.add(String(c.metal_type).trim().toLowerCase());
        });
      }
    });
    return Array.from(set).filter(Boolean).sort();
  }, [dbMetals, products]);

  const availableItemTypes = useMemo(() => {
    const itemMap = new Map<string, string>();
    const addItem = (raw: any) => {
      if (!raw) return;
      const clean = String(raw).replace(/\s+/g, ' ').trim();
      if (!clean) return;
      const canonical = clean
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
      const key = canonical.toLowerCase();
      if (!itemMap.has(key)) {
        itemMap.set(key, canonical);
      }
    };

    dbItemTypes.forEach(addItem);
    products.forEach((p: any) => {
      addItem(p.item);
      if (Array.isArray(p.components)) {
        p.components.forEach((c: any) => addItem(c.name));
      }
    });

    return Array.from(itemMap.values()).sort((a, b) => a.localeCompare(b));
  }, [dbItemTypes, products]);

  // Live calculation of Silver stats from loaded products
  const liveSilverStats = useMemo(() => {
    let c999 = 0, w999 = 0;
    let c925 = 0, w925 = 0;
    let cOther = 0, wOther = 0;
    let totalCount = 0, totalWeight = 0;

    products.forEach((p: any) => {
      // Exclude billed and out-of-stock products
      const isBilled = Boolean(p.is_billed || (p.bill_numbers && p.bill_numbers.length > 0) || (p.latest_bill_number && p.latest_bill_number !== '1'));
      const isOutOfStock = p.availability_status === 'out_of_stock' || (p.quantity !== undefined && p.quantity !== null && Number(p.quantity) <= 0);
      const wt = Number(p.weight || p.gross_weight || 0);
      if (isBilled || isOutOfStock || wt <= 0) return;

      const metal = String(p.metal_type || '').toLowerCase();
      const purity = String(p.purity || '').toUpperCase();
      const title = String(p.title || '').toLowerCase();
      const item = String(p.item || '').toLowerCase();
      const compPurity = Array.isArray(p.components) ? p.components.map((c: any) => String(c.purity || '').toUpperCase()).join(' ') : '';
      const compMetal = Array.isArray(p.components) ? p.components.map((c: any) => String(c.metal_type || '').toLowerCase()).join(' ') : '';

      const isSilver = metal === 'silver' || compMetal.includes('silver') ||
        purity.includes('SILVER') || compPurity.includes('SILVER') ||
        purity.includes('925') || compPurity.includes('925') ||
        purity.includes('STERLING') || title.includes('silver') || item.includes('silver');

      if (!isSilver) return;

      totalCount += 1;
      totalWeight += wt;

      if (purity.includes('999') || compPurity.includes('999') || purity.includes('99.9')) {
        c999 += 1;
        w999 += wt;
      } else if (purity.includes('925') || compPurity.includes('925') || purity.includes('STERLING')) {
        c925 += 1;
        w925 += wt;
      } else {
        cOther += 1;
        wOther += wt;
      }
    });

    return {
      counts: { '999': c999, '925': c925, 'Other': cOther },
      weights: { '999': w999, '925': w925, 'Other': wOther },
      totalCount,
      totalWeight,
    };
  }, [products]);

  const activeSilverCount999 = dbSilverCounts['999'] > 0 ? dbSilverCounts['999'] : liveSilverStats.counts['999'];
  const activeSilverWeight999 = dbSilverWeights['999'] > 0 ? dbSilverWeights['999'] : liveSilverStats.weights['999'];
  const activeSilverCount925 = dbSilverCounts['925'] > 0 ? dbSilverCounts['925'] : liveSilverStats.counts['925'];
  const activeSilverWeight925 = dbSilverWeights['925'] > 0 ? dbSilverWeights['925'] : liveSilverStats.weights['925'];
  const activeSilverCountOther = dbSilverCounts['Other'] > 0 ? dbSilverCounts['Other'] : liveSilverStats.counts['Other'];
  const activeSilverWeightOther = dbSilverWeights['Other'] > 0 ? dbSilverWeights['Other'] : liveSilverStats.weights['Other'];
  const activeSilverTotalCount = dbSilverTotalCount > 0 ? dbSilverTotalCount : liveSilverStats.totalCount;
  const activeSilverTotalNetWeight = dbSilverTotalNetWeight > 0 ? dbSilverTotalNetWeight : liveSilverStats.totalWeight;

  const activeGoldTotalCount = useMemo(() => {
    if (dbGoldTotalCount > 0) return dbGoldTotalCount;
    const sum = (dbGoldCounts['24K'] || 0) + (dbGoldCounts['22K'] || 0) + (dbGoldCounts['18K'] || 0);
    return sum;
  }, [dbGoldTotalCount, dbGoldCounts]);

  const activeGoldTotalNetWeight = useMemo(() => {
    if (dbGoldTotalNetWeight > 0) return dbGoldTotalNetWeight;
    const sum = (Number(dbGoldWeights['24K']) || 0) + (Number(dbGoldWeights['22K']) || 0) + (Number(dbGoldWeights['18K']) || 0);
    return sum;
  }, [dbGoldTotalNetWeight, dbGoldWeights]);

  // Natural ascending sort by Tag Code with strict status & website filtering
  const sortedProducts = useMemo(() => {
    let list = [...products];

    if (filterIsOnWebsite === 'true') {
      list = list.filter((p: any) => Boolean(p.is_on_website));
    } else if (filterIsOnWebsite === 'false') {
      list = list.filter((p: any) => !Boolean(p.is_on_website));
    }

    if (filterIsChecked === 'true') {
      list = list.filter((p: any) => Boolean(p.is_checked));
    } else if (filterIsChecked === 'false') {
      list = list.filter((p: any) => !Boolean(p.is_checked));
    }

    return list.sort((a: any, b: any) => {
      const tagA = String(a?.tag || '').trim();
      const tagB = String(b?.tag || '').trim();
      if (!tagA && !tagB) return (a.id || 0) - (b.id || 0);
      if (!tagA) return 1;
      if (!tagB) return -1;
      return tagA.localeCompare(tagB, undefined, { numeric: true, sensitivity: 'base' });
    });
  }, [products, filterIsOnWebsite, filterIsChecked]);

  // Pagination states
  const [collectionPage, setCollectionPage] = useState(1);
  const [collectionTotalPages, setCollectionTotalPages] = useState(1);
  const [collectionPageSize, setCollectionPageSize] = useState(8);
  const [collectionTotalCount, setCollectionTotalCount] = useState(0);

  const storeTotalPages = useAdminDataStore((s) => s.productsTotalPages);
  const storeCurrentPage = useAdminDataStore((s) => s.productsCurrentPage);
  const storeTotalCount = useAdminDataStore((s) => s.productsTotalCount);

  const [productPage, setProductPage] = useState(storeCurrentPage || 1);
  const [productTotalPages, setProductTotalPages] = useState(storeTotalPages || 1);
  const [productPageSize, setProductPageSize] = useState(50);
  const [productTotalCount, setProductTotalCount] = useState(storeTotalCount || 0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [updatingCheckedIds, setUpdatingCheckedIds] = useState<number[]>([]);
  const infiniteScrollSentinelRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (storeTotalPages > 1 && productTotalPages <= 1) {
      setProductTotalPages(storeTotalPages);
    }
    if (storeTotalCount > 0 && productTotalCount <= 0) {
      setProductTotalCount(storeTotalCount);
    }
  }, [storeTotalPages, storeTotalCount]);

  // Bottom-left "Go to Top" button state
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setShowScrollTop(window.scrollY > 250);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Drag to slide products & table scroll
  const tableScrollRef = React.useRef<HTMLDivElement | null>(null);
  const cardScrollRef = React.useRef<HTMLDivElement | null>(null);
  const isDraggingRef = React.useRef(false);
  const [isHoldingTable, setIsHoldingTable] = useState(false);
  const [isHoldingCards, setIsHoldingCards] = useState(false);

  const startDrag = React.useCallback((e: React.MouseEvent, targetRef: React.RefObject<HTMLDivElement | null>, setHolding: (h: boolean) => void) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input, select, textarea, a, [role="button"]')) return;
    const container = targetRef.current;
    if (!container) return;

    e.preventDefault();
    isDraggingRef.current = true;
    setHolding(true);
    const startX = e.clientX;
    const startScrollLeft = container.scrollLeft;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingRef.current || !targetRef.current) return;
      moveEvent.preventDefault();
      const delta = moveEvent.clientX - startX;
      targetRef.current.scrollLeft = startScrollLeft - delta;
    };

    const handleMouseUp = () => {
      isDraggingRef.current = false;
      setHolding(false);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: false });
    window.addEventListener('mouseup', handleMouseUp, { once: true });
  }, []);

  // Form states for Product
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [title, setTitle] = useState('');
  const [sku, setSku] = useState('');
  const [slug, setSlug] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [addonPrice, setAddonPrice] = useState('0');
  const [availability, setAvailability] = useState('0');
  const [availabilityStatus, setAvailabilityStatus] = useState('in_stock');
  const [metalType, setMetalType] = useState('gold');
  const [stones, setStones] = useState<{ id?: number; stone_name: string; quantity: string | number; weight: string; price: string }[]>([]);
  const [weight, setWeight] = useState('');
  const [purity, setPurity] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState<{header: string, description: string}[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [existingImages, setExistingImages] = useState<string[]>([]);
  const [imageMetadata, setImageMetadata] = useState<{ zoom: number | string; x: number; y: number; }[]>([]);
  const [primaryImageIndex, setPrimaryImageIndex] = useState<number | null>(null);

  const addStoneRow = () => {
    setStones(prev => [...prev, { stone_name: '', quantity: '1', weight: '', price: '0' }]);
  };

  const updateStoneRow = (index: number, field: 'stone_name' | 'quantity' | 'weight' | 'price', value: string) => {
    setStones(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const removeStoneRow = (index: number) => {
    setStones(prev => prev.filter((_, idx) => idx !== index));
  };

  // Form states for Collection
  const [colName, setColName] = useState('');
  const [colSlug, setColSlug] = useState('');
  const [colDesc, setColDesc] = useState('');

  const fetchCollections = async (page = collectionPage, pageSize = collectionPageSize) => {
    setIsRefreshing(true);
    try {
      const res = await adminFetch(`${API_BASE_URL}/collections/?page=${page}&page_size=${pageSize}`, { credentials: 'include' });
      if (res.ok) {
        setIsServerError(false);
        setServerErrorMessage('');
        const _resData = await res.json();
        const data = _resData.success !== undefined ? _resData.data : _resData;
        const list = data.results || (Array.isArray(data) ? data : []);
        const count = data.count !== undefined ? data.count : list.length;
        const pages = Math.max(1, Math.ceil(count / pageSize));
        setCollections(list);
        setCollectionTotalCount(count);
        setCollectionTotalPages(pages);
      } else if (res.status === 404 && page > 1) {
        setCollectionPage(1);
        fetchCollections(1, pageSize);
      } else {
        if (res.status >= 500) {
          setIsServerError(true);
          setServerErrorMessage(`Server responded with status ${res.status}`);
        }
      }
    } catch (error: any) {
      console.error('Failed to fetch collections', error);
      setIsServerError(true);
      setServerErrorMessage(error?.message || 'Could not connect to server');
      toast.error('Could not connect to server');
    } finally {
      setIsRefreshing(false);
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length <= 1) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    const controller = new AbortController();
    const delayDebounceFn = setTimeout(async () => {
      setIsFetchingSuggestions(true);
      try {
        const res = await adminFetch(
          `${API_BASE_URL}/products/?search=${encodeURIComponent(trimmed)}&autocomplete=true`,
          { credentials: 'include', signal: controller.signal }
        );
        if (res.ok) {
          const _resData = await res.json();
          const data = _resData.success !== undefined ? _resData.data : _resData;
          const resList = data.results || data;
          setSuggestions(resList.slice(0, 5));
          setShowSuggestions(true);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') console.error(err);
      } finally {
        setIsFetchingSuggestions(false);
      }
    }, 450);

    return () => {
      clearTimeout(delayDebounceFn);
      controller.abort();
    };
  }, [searchQuery]);

  // Debounced live database scan: queries the database once after user stops typing
  const lastDebouncedSearchRef = React.useRef('');
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed === lastDebouncedSearchRef.current) return;

    const delayDbSearch = setTimeout(() => {
      lastDebouncedSearchRef.current = trimmed;
      setSearchBackendQuery(trimmed);
      setProductPage(1);
      fetchProducts(1, trimmed, undefined, productPageSize);
    }, 500);

    return () => clearTimeout(delayDbSearch);
  }, [searchQuery, productPageSize]);

  const productsAbortRef = React.useRef<AbortController | null>(null);
  const productsReqSeqRef = React.useRef(0);

  const fetchProducts = async (
    page = productPage, 
    query = searchBackendQuery, 
    collection = filterCollectionId,
    pageSize = productPageSize,
    extraFilters?: {
      tag?: string;
      minWeight?: string;
      maxWeight?: string;
      purity?: string;
      stone?: string;
      metalType?: string;
      huid?: string;
      isChecked?: string;
      isOnWebsite?: string;
      item?: string;
    },
    isAppend = false
  ) => {
    const reqId = ++productsReqSeqRef.current;
    if (!isAppend && productsAbortRef.current) {
      productsAbortRef.current.abort();
    }
    const controller = new AbortController();
    if (!isAppend) {
      productsAbortRef.current = controller;
    }

    if (isAppend) {
      setIsLoadingMore(true);
    } else {
      setIsRefreshing(true);
      setProductsRefreshing(true);
    }
    try {
      let url = `${API_BASE_URL}/products/?page=${page}&page_size=${pageSize}&ordering=tag`;
      if (query) url += `&search=${encodeURIComponent(query)}`;
      if (collection) url += `&collections=${collection}`;

      const activeTag = extraFilters?.tag !== undefined ? extraFilters.tag : filterTag;
      const activeMinWeight = extraFilters?.minWeight !== undefined ? extraFilters.minWeight : filterMinWeight;
      const activeMaxWeight = extraFilters?.maxWeight !== undefined ? extraFilters.maxWeight : filterMaxWeight;
      const activePurity = extraFilters?.purity !== undefined ? extraFilters.purity : filterPurity;
      const activeStone = extraFilters?.stone !== undefined ? extraFilters.stone : filterStone;
      const activeMetal = extraFilters?.metalType !== undefined ? extraFilters.metalType : filterMetalType;
      const activeHuid = extraFilters?.huid !== undefined ? extraFilters.huid : filterHuid;
      const activeIsChecked = extraFilters?.isChecked !== undefined ? extraFilters.isChecked : filterIsChecked;
      const activeIsOnWebsite = extraFilters?.isOnWebsite !== undefined ? extraFilters.isOnWebsite : filterIsOnWebsite;
      const activeItem = extraFilters?.item !== undefined ? extraFilters.item : filterItemType;

      if (activeTag) url += `&tag=${encodeURIComponent(activeTag)}`;
      if (activeMinWeight) url += `&min_weight=${encodeURIComponent(activeMinWeight)}`;
      if (activeMaxWeight) url += `&max_weight=${encodeURIComponent(activeMaxWeight)}`;
      if (activePurity) url += `&purity=${encodeURIComponent(activePurity)}`;
      if (activeStone) url += `&stone=${encodeURIComponent(activeStone)}`;
      if (activeMetal) url += `&metal_type=${encodeURIComponent(activeMetal)}`;
      if (activeHuid) url += `&huid=${encodeURIComponent(activeHuid)}`;
      if (activeIsChecked) url += `&is_checked=${encodeURIComponent(activeIsChecked)}`;
      if (activeIsOnWebsite) url += `&is_on_website=${encodeURIComponent(activeIsOnWebsite)}`;
      if (activeItem) url += `&item=${encodeURIComponent(activeItem)}`;
      
      const res = await adminFetch(url, { credentials: 'include', signal: controller.signal });
      if (reqId !== productsReqSeqRef.current) return;
      if (res.ok) {
        setIsServerError(false);
        setServerErrorMessage('');
        const _resData = await res.json();
        const data = _resData.success !== undefined ? _resData.data : _resData;
        const list = data.results || (Array.isArray(data) ? data : []);
        const count = data.count !== undefined ? data.count : list.length;
        const pages = Math.max(1, Math.ceil(count / pageSize));
        if (isAppend) {
          appendProducts(list, pages, page, count);
        } else {
          setProducts(list, pages, page, count);
        }
        setProductPage(page);
        setProductTotalPages(pages);
        setProductTotalCount(count);
      } else if (res.status === 404 && page > 1) {
        if (!isAppend) {
          setProductPage(1);
          return fetchProducts(1, query, collection, pageSize, extraFilters, false);
        }
      } else {
        if (res.status >= 500) {
          setIsServerError(true);
          setServerErrorMessage(`Server responded with status ${res.status}`);
        }
        toast.error('Failed to load products');
      }
    } catch (error: any) {
      if (error?.name === 'AbortError' || reqId !== productsReqSeqRef.current) return;
      console.error('Failed to fetch products', error);
      setIsServerError(true);
      setServerErrorMessage(error?.message || 'Could not connect to server');
      toast.error('Could not connect to server');
    } finally {
      if (reqId === productsReqSeqRef.current) {
        setIsRefreshing(false);
        setProductsRefreshing(false);
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    }
  };

  // Infinite scroll trigger when reaching bottom of products
  useEffect(() => {
    if (activeTab !== 'products' || isFormActive) return;
    const sentinel = infiniteScrollSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const first = entries[0];
        if (
          first.isIntersecting &&
          !isLoadingMore &&
          !isRefreshing &&
          !isProductsTableLoading &&
          productPage < productTotalPages
        ) {
          fetchProducts(productPage + 1, searchBackendQuery, filterCollectionId, productPageSize, undefined, true);
        }
      },
      { rootMargin: '300px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    activeTab,
    isFormActive,
    isLoadingMore,
    isRefreshing,
    isProductsTableLoading,
    productPage,
    productTotalPages,
    searchBackendQuery,
    filterCollectionId,
    productPageSize
  ]);

  // Selection & Batch Push to Website Handlers
  const toggleSelectProduct = React.useCallback((id: number) => {
    setSelectedProductIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  }, []);

  const toggleSelectAll = React.useCallback(() => {
    const pageIds = sortedProducts.map(p => p.id);
    const allSelected = pageIds.length > 0 && pageIds.every(id => selectedProductIds.includes(id));
    if (allSelected) {
      setSelectedProductIds(prev => prev.filter(id => !pageIds.includes(id)));
    } else {
      setSelectedProductIds(prev => Array.from(new Set([...prev, ...pageIds])));
    }
  }, [sortedProducts, selectedProductIds]);

  const handleStartBatchWebsitePush = React.useCallback(() => {
    if (selectedProductIds.length === 0) {
      toast.error('Please select at least one product using the checkboxes.');
      return;
    }
    setBatchPushProductIds([...selectedProductIds]);
    setBatchPushCurrentPos(0);
    setIsBatchPushActive(true);
    setEditingProductId(selectedProductIds[0]);
    setIsCreatingProduct(true);
  }, [selectedProductIds]);

  const handleDirectPushToWebsite = React.useCallback((prod: any) => {
    setDirectPushProduct(prod);
  }, []);

  const executeDirectPushToWebsite = React.useCallback(async () => {
    if (!directPushProduct) return;
    const prod = directPushProduct;
    setDirectPushProduct(null);
    if (pushingProductId === prod.id) return;
    setPushingProductId(prod.id);
    const toastId = `push-${prod.id}`;
    const prodName = prod.tag ? `"${prod.title || prod.item || 'Item'}" (Tag: ${prod.tag})` : `"${prod.title || prod.id}"`;
    try {
      toast.loading(`Pushing ${prodName} to website...`, { id: toastId });
      const res = await adminFetch(`${API_BASE_URL}/products/${prod.id}/push-website/`, {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok && data.success && data.external_status === 'dispatched_successfully') {
        toast.success(`Successfully pushed ${prodName} to website!`, { id: toastId });
        updateProductInStore({ id: prod.id, is_on_website: true });
      } else if (data.external_error) {
        toast.error(`Website Sync Error: ${data.external_error}`, { id: toastId, duration: 6000 });
      } else {
        toast.error(data.error || data.message || 'Failed to push to website', { id: toastId });
      }
    } catch (err: any) {
      toast.error(`Push failed: ${err.message || 'Network connection error'}`, { id: toastId });
    } finally {
      setPushingProductId(null);
    }
  }, [API_BASE_URL, directPushProduct, pushingProductId, updateProductInStore]);

  const handleDirectRemoveFromWebsite = React.useCallback((prod: any) => {
    setDirectRemoveProduct(prod);
  }, []);

  const executeDirectRemoveFromWebsite = React.useCallback(async () => {
    if (!directRemoveProduct) return;
    const prod = directRemoveProduct;
    setDirectRemoveProduct(null);
    if (pushingProductId === prod.id) return;
    setPushingProductId(prod.id);
    const toastId = `remove-web-${prod.id}`;
    const prodName = prod.tag ? `"${prod.title || prod.item || 'Item'}" (Tag: ${prod.tag})` : `"${prod.title || prod.id}"`;
    try {
      toast.loading(`Removing ${prodName} from website...`, { id: toastId });
      const res = await adminFetch(`${API_BASE_URL}/products/${prod.id}/remove-website/`, {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(`Successfully removed ${prodName} from website!`, { id: toastId });
        updateProductInStore({ id: prod.id, is_on_website: false });
      } else {
        toast.error(data.error || data.message || 'Failed to remove from website', { id: toastId });
      }
    } catch (err: any) {
      toast.error(`Remove failed: ${err.message || 'Network connection error'}`, { id: toastId });
    } finally {
      setPushingProductId(null);
    }
  }, [API_BASE_URL, directRemoveProduct, pushingProductId, updateProductInStore]);

  const handleVerifyWebsiteSync = React.useCallback(async () => {
    setIsVerifyingWebsite(true);
    const toastId = 'verify-website-sync';
    try {
      toast.loading('Checking website server for product presence & deleted items...', { id: toastId });
      const payload = {
        product_ids: products.map(p => p.id),
        tags: products.map(p => p.tag).filter(Boolean),
      };
      const res = await adminFetch(`${API_BASE_URL}/products/verify-website-existence/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const checkedCount = data.checked_count || 0;
        const missingCount = data.missing_on_website_count || 0;
        const existingCount = data.existing_on_website_count || 0;

        if (data.status_map) {
          Object.entries(data.status_map).forEach(([tag, isExists]) => {
            const matched = products.find(p => (p.tag || '').trim() === tag);
            if (matched) {
              updateProductInStore({ id: matched.id, is_on_website: Boolean(isExists) });
            }
          });
        }

        toast.success(
          `Verified ${checkedCount} products: ${existingCount} live on website, ${missingCount} not found / removed.`,
          { id: toastId, duration: 4500 }
        );
      } else {
        toast.error(data.error || 'Website verification failed', { id: toastId });
      }
    } catch (err: any) {
      toast.error(`Verification error: ${err.message || 'Could not connect to website server'}`, { id: toastId });
    } finally {
      setIsVerifyingWebsite(false);
    }
  }, [API_BASE_URL, products, updateProductInStore]);

  const handlePushToWebsiteSingle = React.useCallback((prod: any) => {
    setBatchPushProductIds([prod.id]);
    setBatchPushCurrentPos(0);
    setIsBatchPushActive(true);
    setEditingProductId(prod.id);
    setIsCreatingProduct(true);
  }, []);

  const handleBatchNext = React.useCallback((nextPos: number) => {
    if (nextPos < batchPushProductIds.length) {
      setBatchPushCurrentPos(nextPos);
      setEditingProductId(batchPushProductIds[nextPos]);
    } else {
      toast.success('Batch website push completed for all selected products!');
      setIsBatchPushActive(false);
      setBatchPushProductIds([]);
      setSelectedProductIds([]);
      setIsCreatingProduct(false);
      setEditingProductId(null);
      fetchProducts(productPage, searchBackendQuery);
    }
  }, [batchPushProductIds, productPage, searchBackendQuery, fetchProducts]);

  const handleBatchPrev = React.useCallback((prevPos: number) => {
    if (prevPos >= 0 && prevPos < batchPushProductIds.length) {
      setBatchPushCurrentPos(prevPos);
      setEditingProductId(batchPushProductIds[prevPos]);
    }
  }, [batchPushProductIds]);

  const executeBulkWebsiteAction = React.useCallback(async () => {
    if (!bulkWebsiteAction || selectedProductIds.length === 0) return;
    const action = bulkWebsiteAction;
    setIsBulkWebsiteLoading(true);
    const toastId = 'bulk-web-action';
    toast.loading(action === 'push' ? 'Pushing products to website...' : 'Removing products from website...', { id: toastId });
    try {
      const res = await adminFetch(`${API_BASE_URL}/products/bulk-push-website/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_ids: selectedProductIds,
          is_on_website: action === 'push',
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(data.message || `${action === 'push' ? 'Pushed' : 'Removed'} ${selectedProductIds.length} products on website`, { id: toastId });
        setBulkWebsiteAction(null);
        setSelectedProductIds([]);
        fetchProducts(productPage, searchBackendQuery);
      } else {
        toast.error(data.error || 'Failed to update website status', { id: toastId });
      }
    } catch (e: any) {
      toast.error(`Error: ${e?.message || 'Network request failed'}`, { id: toastId });
    } finally {
      setIsBulkWebsiteLoading(false);
      setBulkWebsiteAction(null);
    }
  }, [API_BASE_URL, bulkWebsiteAction, selectedProductIds, productPage, searchBackendQuery, fetchProducts]);

  useEffect(() => {
    const loadData = async () => {
      const storeState = useAdminDataStore.getState();
      if (storeState.productsTotalPages > 1) setProductTotalPages(storeState.productsTotalPages);
      if (storeState.productsCurrentPage > 1) setProductPage(storeState.productsCurrentPage);
      if (storeState.productsTotalCount > 0) setProductTotalCount(storeState.productsTotalCount);

      const promises: Promise<any>[] = [];
      if (!isProductsLoaded) promises.push(fetchProducts(1, ''));
      if (!isCollectionsLoaded) promises.push(fetchCollections(1));

      if (promises.length > 0) {
        setIsLoading(true);
        try {
          await Promise.all(promises);
        } catch (err: any) {
          setIsServerError(true);
          setServerErrorMessage(err?.message || 'Could not connect to server');
        } finally {
          setIsLoading(false);
        }
      } else {
        setIsLoading(false);
      }
    };
    loadData();
  }, []);

  const handleResetAllFilters = React.useCallback(() => {
    setSearchQuery('');
    setSearchBackendQuery('');
    setFilterCollectionId('');
    setFilterTag('');
    setFilterMinWeight('');
    setFilterMaxWeight('');
    setFilterPurity('');
    setFilterStone('');
    setFilterMetalType('');
    setHeaderMetal('gold'); // Keep gold as default on reset
    setFilterHuid('');
    setFilterIsChecked('');
    setFilterIsOnWebsite('');
    setFilterItemType('');
    setProductPage(1);
    fetchProducts(1, '', '', productPageSize, {
      tag: '', minWeight: '', maxWeight: '', purity: '', stone: '', metalType: 'gold', huid: '', isChecked: '', isOnWebsite: '', item: ''
    });
  }, [fetchProducts, productPageSize]);

  const hasActiveFilters = Boolean(
    searchQuery || searchBackendQuery || filterCollectionId ||
    filterTag || filterMinWeight || filterMaxWeight || filterPurity || filterStone || filterHuid || filterIsChecked || filterIsOnWebsite || filterItemType
  );

  const activeFilterPills = React.useMemo(() => {
    const pills: { label: string; onClear: () => void }[] = [];
    if (filterItemType) {
      pills.push({
        label: `Type: ${filterItemType}`,
        onClear: () => { setFilterItemType(''); fetchProducts(1, searchQuery, filterCollectionId, productPageSize, { item: '' }); }
      });
    }
    if (filterTag) {
      pills.push({
        label: `Tag: ${filterTag}`,
        onClear: () => { setFilterTag(''); fetchProducts(1, searchQuery, filterCollectionId, productPageSize, { tag: '' }); }
      });
    }
    if (filterMinWeight || filterMaxWeight) {
      pills.push({
        label: `Weight: ${filterMinWeight || '0'}-${filterMaxWeight || '∞'}g`,
        onClear: () => { setFilterMinWeight(''); setFilterMaxWeight(''); fetchProducts(1, searchQuery, filterCollectionId, productPageSize, { minWeight: '', maxWeight: '' }); }
      });
    }
    if (filterPurity) {
      pills.push({
        label: `Purity: ${filterPurity}`,
        onClear: () => { setFilterPurity(''); fetchProducts(1, searchQuery, filterCollectionId, productPageSize, { purity: '' }); }
      });
    }
    if (filterStone) {
      pills.push({
        label: `Stone: ${filterStone}`,
        onClear: () => { setFilterStone(''); fetchProducts(1, searchQuery, filterCollectionId, productPageSize, { stone: '' }); }
      });
    }
    if (filterHuid) {
      pills.push({
        label: `HUID: ${filterHuid}`,
        onClear: () => { setFilterHuid(''); fetchProducts(1, searchQuery, filterCollectionId, productPageSize, { huid: '' }); }
      });
    }
    if (filterIsChecked) {
      pills.push({
        label: `Status: ${filterIsChecked === 'true' ? 'Checked' : 'Unchecked'}`,
        onClear: () => { setFilterIsChecked(''); fetchProducts(1, searchQuery, filterCollectionId, productPageSize, { isChecked: '' }); }
      });
    }
    if (filterIsOnWebsite) {
      pills.push({
        label: `Status: ${filterIsOnWebsite === 'true' ? 'Pushed to Website' : 'Not Pushed'}`,
        onClear: () => { setFilterIsOnWebsite(''); fetchProducts(1, searchQuery, filterCollectionId, productPageSize, { isOnWebsite: '' }); }
      });
    }
    return pills;
  }, [filterItemType, filterTag, filterMinWeight, filterMaxWeight, filterPurity, filterStone, filterHuid, filterIsChecked, filterIsOnWebsite, fetchProducts, searchQuery, filterCollectionId, productPageSize]);

  const handleAddInfoRow = () => setAdditionalInfo([...additionalInfo, { header: '', description: '' }]);
  const updateInfoRow = (index: number, field: 'header' | 'description', value: string) => {
    const newInfo = [...additionalInfo];
    newInfo[index][field] = value;
    setAdditionalInfo(newInfo);
  };
  const removeInfoRow = (index: number) => {
    const newInfo = [...additionalInfo];
    newInfo.splice(index, 1);
    setAdditionalInfo(newInfo);
  };

  const handleSubmitProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      toast.error('Permission denied: View only mode');
      return;
    }
    
    // Validate primary image selection
    if ((files.length > 0 || existingImages.length > 0) && primaryImageIndex === null) {
      toast.error('Please select a primary image');
      return;
    }

    if (availabilityStatus === 'in_stock' && (!availability || Number(availability) <= 0)) {
      toast.error('Stock number cannot be 0 when item is in stock');
      return;
    }
    
    setIsSubmitting(true);
    
    try {
      const formData = new FormData();
      if (selectedCollections.length === 0) {
        formData.append('collections', '');
      } else {
        selectedCollections.forEach(c => formData.append('collections', c));
      }
      selectedBrands.forEach(b => formData.append('brands', b));
      formData.append('category', selectedCategory);
      formData.append('metal_type', metalType);
      
      const validStones = stones
        .filter(s => s.stone_name && s.stone_name.trim() !== '')
        .map(s => ({
          stone_name: s.stone_name.trim(),
          quantity: parseInt(s.quantity as string) || 1,
          weight: parseFloat(s.weight as string) || 0,
          price: parseFloat(s.price as string) || 0,
        }));
      formData.append('stones', JSON.stringify(validStones));

      formData.append('title', title);
      formData.append('sku', sku);
      formData.append('slug', slug);
      formData.append('short_description', shortDescription);
      formData.append('description', description);
      formData.append('addon_price', addonPrice);
      formData.append('availability_in_stock', availabilityStatus === 'in_stock' ? availability : '0');
      formData.append('availability_status', availabilityStatus);
      if (weight) formData.append('weight', weight);
      formData.append('purity', purity);
      formData.append('additional_info', JSON.stringify(additionalInfo));
      formData.append('existing_images', JSON.stringify(existingImages));
      const cleanMetadata = imageMetadata.map(meta => {
        let val = parseFloat(meta.zoom as string);
        if (isNaN(val) || val < 0.3) val = 0.3;
        if (val > 5.0) val = 5.0;
        return { zoom: val, x: meta.x || 0, y: meta.y || 0 };
      });
      formData.append('image_metadata', JSON.stringify(cleanMetadata));
      if (primaryImageIndex !== null) {
        formData.append('primary_image_index', primaryImageIndex.toString());
      }
      
      files.forEach((file) => {
        formData.append('images', file);
      });

      const url = editingProductId ? `${API_BASE_URL}/products/${editingProductId}/` : `${API_BASE_URL}/products/`;
      const method = editingProductId ? 'PUT' : 'POST';

      const res = await adminFetch(url, {
        method,
        credentials: 'include',
        body: formData,
      });

      if (res.ok) {
        let data: any = {};
        try {
          const _resData = await res.json();
          data = _resData.success !== undefined ? _resData.data : _resData;
        } catch (_) {}
        toast.success(data?.message || (editingProductId ? 'Product updated successfully!' : 'Product created successfully!'));
        if (!editingProductId) {
          localStorage.removeItem('bullionkart_product_draft');
        }
        setIsCreatingProduct(false);
        setEditingProductId(null);
        await fetchProducts(); 
      } else {
        let errStr = `Status ${res.status}`;
        try {
          const _resData = await res.json();
          const errorMsg = _resData.success !== undefined ? _resData.data || _resData.message : (_resData.error || _resData);
          errStr = typeof errorMsg === 'object' ? JSON.stringify(errorMsg) : String(errorMsg);
        } catch (_) {
          try {
            const htmlText = await res.text();
            const titleMatch = htmlText.match(/<title>([\s\S]*?)<\/title>/i);
            errStr = titleMatch && titleMatch[1] ? titleMatch[1].trim() : htmlText.substring(0, 100);
          } catch (_) {}
        }
        toast.error(`Error (${res.status}): ${errStr}`);
      }
    } catch (error) {
      console.error(error);
      toast.error('Network error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditProduct = React.useCallback(async (prodItem: any) => {
    if (!canEdit) {
      window.open(`/preview/${prodItem.id}`, '_blank');
      return;
    }
    let prod = prodItem;
    if (prod && prod.id && prod.images === undefined) {
      try {
        const res = await adminFetch(`${apiBaseUrl}/admin_panel/products/${prod.id}/`);
        if (res.ok) {
          const json = await res.json();
          const detail = json.data !== undefined ? json.data : json;
          if (detail && detail.id) prod = detail;
        }
      } catch {}
    }
    const categoryId = prod.category?.toString() || '';
    setSelectedCategory(categoryId);
    setSelectedCollections(prod.collections?.map((id: any) => id.toString()) || []);
    setSelectedBrands(prod.brands?.map((b: any) => typeof b === 'object' ? b.id.toString() : b.toString()) || (prod.brand_ids?.map((id: any) => id.toString()) || []));
    
    setMetalType(prod.metal_type || 'gold');
    if (prod.stones && Array.isArray(prod.stones)) {
      setStones(prod.stones.map((s: any) => ({
        id: s.id,
        stone_name: s.stone_name || '',
        quantity: s.quantity !== undefined && s.quantity !== null ? s.quantity.toString() : '1',
        weight: s.weight !== undefined && s.weight !== null ? s.weight.toString() : '',
        price: s.price !== undefined && s.price !== null ? s.price.toString() : '0',
      })));
    } else {
      setStones([]);
    }
    setTitle(prod.title || '');
    setSku(prod.sku || '');
    setSlug(prod.slug || '');
    setShortDescription(prod.short_description || '');
    setDescription(prod.description || '');
    setAddonPrice(prod.addon_price || '0');
    setAvailability(prod.availability_in_stock?.toString() || '0');
    setAvailabilityStatus(prod.availability_status || 'in_stock');
    setWeight(prod.weight || '');
    setPurity(prod.purity || '');
    setAdditionalInfo(prod.additional_info || []);
    setFiles([]); // Usually you don't populate files with existing files because they are URLs
    
    const imgs = prod.images || [];
    setExistingImages(imgs);
    let meta = prod.image_metadata || [];
    if (typeof meta === 'string') {
      try { meta = JSON.parse(meta); } catch (e) { meta = []; }
    }
    if (!Array.isArray(meta)) meta = [];
    
    // Convert old number[] format to object[] format for backward compatibility
    meta = meta.map((m: any) => {
      if (typeof m === 'number' || typeof m === 'string') return { zoom: m, x: 0, y: 0 };
      return m;
    });
    setImageMetadata(meta);
    
    let primIndex: number | null = null;
    if (prod.primary_image_url && imgs.length > 0) {
      const idx = imgs.indexOf(prod.primary_image_url);
      if (idx !== -1) primIndex = idx;
    } else if (imgs.length > 0) {
      primIndex = 0; // Fallback to first if there's an image but no primary set yet
    }
    setPrimaryImageIndex(primIndex);
    
    setEditingProductId(prod.id);
    setIsBatchPushActive(false);
    setIsCreatingProduct(true);
  }, [collections, brands]);

  const handleViewProduct = React.useCallback((prod: any) => {
    if (prod?.id) {
      router.push(`/products/view?id=${prod.id}`);
    }
  }, [router]);

  const startNewProduct = (loadDraft: boolean = false) => {
    if (!canEdit) {
      toast.error('Permission denied: View only mode');
      return;
    }
    setEditingProductId(null);
    setIsBatchPushActive(false);

    try {
      localStorage.removeItem('bullionkart_product_draft');
      localStorage.removeItem('bullionkart_product_draft_v3');
    } catch (e) {}

    setTitle(''); setSku(''); setSlug(''); setShortDescription(''); setDescription('');
    setMetalType('gold'); setStones([]); setAddonPrice('0'); setAvailability('0'); setAvailabilityStatus('in_stock'); setWeight('');
    setPurity(''); setAdditionalInfo([]); setFiles([]); setExistingImages([]); setImageMetadata([]);
    setSelectedCollections([]); setSelectedBrands([]); setSelectedCategory(''); setPrimaryImageIndex(null);
    
    setIsCreatingProduct(true);
  };

  const handleDeleteProduct = React.useCallback((id: number) => {
    setProductToDelete(id);
    setDeleteModalOpen(true);
  }, []);

  const executeDeleteProduct = async () => {
    if (!productToDelete || !canEdit) return;
    setIsDeleting(true);
    try {
      const res = await adminFetch(`${API_BASE_URL}/products/${productToDelete}/`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        toast.success('Product deleted successfully!');
        removeProductFromStore(productToDelete);
        await fetchProducts();
      } else {
        const _resErr = await res.json();
        const err = _resErr.success !== undefined ? _resErr.data || _resErr.message : _resErr;
        toast.error(`Error: ${JSON.stringify(err)}`);
      }
    } catch (error) {
      console.error(error);
      toast.error('Network error occurred.');
    } finally {
      setIsDeleting(false);
      setDeleteModalOpen(false);
      setProductToDelete(null);
    }
  };

  const handleToggleChecked = React.useCallback(async (productId: number, newCheckedVal?: boolean) => {
    if (!canEdit) {
      toast.error('Permission denied: View only mode');
      return;
    }
    if (updatingCheckedIds.includes(productId)) return;

    setUpdatingCheckedIds(prev => [...prev, productId]);
    const currentProd = products.find((p: any) => p.id === productId);
    const targetVal = true; // Cannot be unchecked once checked; updates date and time

    try {
      const res = await adminFetch(`${API_BASE_URL}/products/${productId}/toggle-checked/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_checked: targetVal })
      });
      const data = await res.json();
      if (res.ok && data?.success) {
        updateProductInStore({ 
          id: productId, 
          is_checked: true, 
          checked_at: data.checked_at || new Date().toISOString() 
        });
        toast.success(currentProd?.is_checked ? `Product #${productId} checked date updated ✓` : `Product #${productId} marked as Checked ✓`);
      } else {
        toast.error('Failed to update checked status');
      }
    } catch (err) {
      toast.error('Network error updating checked status');
    } finally {
      setUpdatingCheckedIds(prev => prev.filter(id => id !== productId));
    }
  }, [canEdit, updatingCheckedIds, products, updateProductInStore, API_BASE_URL]);

  const handleSubmitCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      toast.error('Permission denied: View only mode');
      return;
    }
    setIsSubmitting(true);
    
    const payload = { name: colName, slug: colSlug, description: colDesc };

    try {
      const url = editingCollectionId ? `${API_BASE_URL}/collections/${editingCollectionId}/` : `${API_BASE_URL}/collections/`;
      const method = editingCollectionId ? 'PUT' : 'POST';
      
      const res = await adminFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        toast.success(`Collection ${editingCollectionId ? 'updated' : 'created'} successfully!`);
        await fetchCollections();
        handleCloseCollectionForm();
      } else {
        let errStr = `Status ${res.status}`;
        try {
          const _resErr = await res.json();
          const err = _resErr.success !== undefined ? _resErr.data || _resErr.message : _resErr;
          errStr = typeof err === 'object' ? JSON.stringify(err) : String(err);
        } catch (_) {
          try {
            const htmlText = await res.text();
            const titleMatch = htmlText.match(/<title>([\s\S]*?)<\/title>/i);
            errStr = titleMatch && titleMatch[1] ? titleMatch[1].trim() : htmlText.substring(0, 100);
          } catch (_) {}
        }
        toast.error(`Error (${res.status}): ${errStr}`);
      }
    } catch (error) {
      console.error(error);
      toast.error('Network error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteCollection = React.useCallback((id: number) => {
    setCollectionToDelete(id);
    setDeleteCollectionModalOpen(true);
  }, []);

  const executeDeleteCollection = async () => {
    if (!collectionToDelete || !canEdit) return;
    setIsDeletingCollection(true);
    try {
      const res = await adminFetch(`${API_BASE_URL}/collections/${collectionToDelete}/`, { 
        method: 'DELETE',
        credentials: 'include'
      });
      if (res.ok) {
        toast.success('Collection deleted');
        await fetchCollections();
      } else {
        toast.error('Failed to delete collection');
      }
    } catch (error) {
      toast.error('Network error occurred.');
    } finally {
      setIsDeletingCollection(false);
      setDeleteCollectionModalOpen(false);
      setCollectionToDelete(null);
    }
  };

  const handleEditCollection = React.useCallback((col: any) => {
    if (!canEdit) return;
    setColName(col.name || '');
    setColSlug(col.slug || '');
    setColDesc(col.description || '');
    setEditingCollectionId(col.id);
    setIsCreatingCollection(true);
  }, []);

  const handleCloseCollectionForm = () => {
    setIsCreatingCollection(false);
    setEditingCollectionId(null);
    setColName('');
    setColSlug('');
    setColDesc('');
  };



  return (
    <div className="admin-products-container px-4 pt-2 pb-4 w-full flex-grow flex flex-col relative min-h-screen">
      <style>{`
        .admin-products-container {
          color: #111827 !important;
        }
        .admin-products-container div.bg-\\[\\#03050a\\],
        .admin-products-container div.bg-\\[\\#05080f\\],
        .admin-products-container div.bg-gray-900,
        .admin-products-container div.bg-gray-800,
        .admin-products-container div.bg-black {
          background-color: #ffffff !important;
        }
        .admin-products-container .bg-gray-900\\/60 {
          background-color: #ffffff !important;
          border-color: #e5e7eb !important;
          box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05), 0 2px 4px -1px rgba(0, 0, 0, 0.03) !important;
        }
        .admin-products-container .bg-black\\/60 {
          background-color: #f9fafb !important;
          border-color: #e5e7eb !important;
        }
        .admin-products-container .bg-white\\/5 {
          background-color: #ffffff !important;
        }
        .admin-products-container .bg-black\\/40 {
          background-color: #f3f4f6 !important;
        }
        .admin-products-container .bg-\\[\\#0A0F1C\\]\\/70 {
          background-color: rgba(255, 255, 255, 0.7) !important;
        }
        .admin-products-container td.text-white,
        .admin-products-container th.text-white,
        .admin-products-container .text-gray-800,
        .admin-products-container .text-gray-300 {
          color: #374151 !important;
        }
        .admin-products-container .text-gray-400,
        .admin-products-container .text-gray-500 {
          color: #6b7280 !important;
        }
        .admin-products-container .text-yellow-500,
        .admin-products-container .text-yellow-400 {
          color: #b45309 !important; /* Elegant dark gold/amber for readability */
        }
        .admin-products-container .border-gray-700,
        .admin-products-container .border-gray-750,
        .admin-products-container .border-gray-700\\/50,
        .admin-products-container .border-gray-700\\/60,
        .admin-products-container .border-gray-700\\/80,
        .admin-products-container .border-gray-800,
        .admin-products-container .border-white\\/5,
        .admin-products-container .border-white\\/10 {
          border-color: #e5e7eb !important;
        }
        .admin-products-container input,
        .admin-products-container select,
        .admin-products-container textarea {
          background-color: #ffffff !important;
          color: #111827 !important;
          border-color: #d1d5db !important;
        }
        .admin-products-container input::placeholder,
        .admin-products-container textarea::placeholder {
          color: #9ca3af !important;
        }
        .admin-products-container .divide-gray-700\\/50 > * + * {
          border-color: #e5e7eb !important;
        }
        .admin-products-container .ql-container {
          color: #111827 !important;
        }
        /* Buttons and link contrast corrections */
        .admin-products-container .bg-blue-600,
        .admin-products-container .bg-red-600,
        .admin-products-container .bg-red-600\\/80,
        .admin-products-container .bg-green-600,
        .admin-products-container button.bg-black,
        .admin-products-container button.bg-slate-900,
        .admin-products-container button.bg-slate-800,
        .admin-products-container button.bg-gray-900,
        .admin-products-container button.bg-gray-800,
        .admin-products-container button[class*="bg-black"],
        .admin-products-container button[class*="bg-slate-900"],
        .admin-products-container button[class*="bg-slate-800"],
        .admin-products-container button[class*="bg-gray-900"] {
          color: #ffffff !important;
        }
        .admin-products-container button.bg-black *:not(svg):not(path),
        .admin-products-container button.bg-slate-900 *:not(svg):not(path),
        .admin-products-container button.bg-slate-800 *:not(svg):not(path),
        .admin-products-container button.bg-gray-900 *:not(svg):not(path),
        .admin-products-container button[class*="bg-black"] *:not(svg):not(path),
        .admin-products-container button[class*="bg-slate-900"] *:not(svg):not(path),
        .admin-products-container button[class*="bg-slate-800"] *:not(svg):not(path),
        .admin-products-container button[class*="bg-gray-900"] *:not(svg):not(path) {
          color: #ffffff !important;
        }
        .admin-products-container .bg-yellow-500 {
          color: #111827 !important; /* Keep yellow button text dark */
        }
        .admin-products-container .bg-gray-700 {
          background-color: #f3f4f6 !important;
          color: #374151 !important;
          border: 1px solid #d1d5db !important;
        }
        .admin-products-container .bg-gray-700:hover {
          background-color: #e5e7eb !important;
        }
        /* Table Header Contrast */
        .admin-products-container thead {
          background-color: #111827 !important;
        }
        .admin-products-container thead th {
          color: #ffffff !important;
        }
      `}</style>





      {/* PRODUCTS TAB CONTENT */}
      {activeTab === 'products' && !isFormActive && (
        <div>
          {/* Unified Metal Switcher & Purity Counts Header Bar */}
          <div className="flex flex-col sm:flex-row items-stretch divide-y sm:divide-y-0 sm:divide-x divide-slate-200 mb-2.5 bg-white border border-slate-200 rounded-lg text-xs w-full shadow-2xs select-none overflow-hidden">
            {/* Single Button: Gold <-> Silver (No numbers, no emojis, simple crisp click) */}
            <button
              type="button"
              onClick={() => {
                const next = headerMetal === 'gold' ? 'silver' : 'gold';
                setHeaderMetal(next);
                setFilterMetalType(next);
                setFilterPurity('');
                setProductPage(1);
                fetchProducts(1, searchBackendQuery, undefined, productPageSize, { metalType: next, purity: '' });
                loadFilterOptions();
              }}
              className={`px-4 py-2 sm:py-1.5 cursor-pointer transition-colors shrink-0 flex items-center justify-center font-black uppercase tracking-wider text-xs w-full sm:w-auto ${
                headerMetal === 'gold'
                  ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  : 'bg-slate-700 hover:bg-slate-600 text-white'
              }`}
              title={`Click to switch to ${headerMetal === 'gold' ? 'Silver' : 'Gold'}`}
            >
              {headerMetal === 'gold' ? 'Gold' : 'Silver'}
            </button>

            {/* Purity Counts & Weights for Gold */}
            {headerMetal === 'gold' ? (
              <div className="grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-slate-200 flex-1 py-1">
                <button 
                  type="button"
                  onClick={() => {
                    const next = filterPurity === '24K' ? '' : '24K';
                    setFilterPurity(next);
                    setProductPage(1);
                    fetchProducts(1, searchBackendQuery, undefined, productPageSize, { purity: next, metalType: 'gold' });
                  }}
                  className={`flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-1 px-1.5 sm:px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
                    filterPurity === '24K' ? 'bg-amber-50 text-amber-900 font-black ring-1 ring-inset ring-amber-300' : 'text-slate-600'
                  }`}
                  title="Click to filter 24K Gold products"
                >
                  <span className="font-bold text-slate-500 text-[10px] sm:text-[11px] uppercase tracking-wider">24k:</span>
                  <span className="font-black text-slate-900 font-mono text-[11px] sm:text-xs">{dbGoldCounts['24K'] ?? 0}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-amber-800 font-mono text-[10px] sm:text-xs whitespace-nowrap" title="24K Gold Total Net Weight">
                    {Number(dbGoldWeights['24K'] || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
                  </span>
                </button>

                <button 
                  type="button"
                  onClick={() => {
                    const next = filterPurity === '22K' ? '' : '22K';
                    setFilterPurity(next);
                    setProductPage(1);
                    fetchProducts(1, searchBackendQuery, undefined, productPageSize, { purity: next, metalType: 'gold' });
                  }}
                  className={`flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-1 px-1.5 sm:px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
                    filterPurity === '22K' ? 'bg-amber-50 text-amber-900 font-black ring-1 ring-inset ring-amber-300' : 'text-slate-600'
                  }`}
                  title="Click to filter 22K Gold products"
                >
                  <span className="font-bold text-slate-500 text-[10px] sm:text-[11px] uppercase tracking-wider">22k:</span>
                  <span className="font-black text-slate-900 font-mono text-[11px] sm:text-xs">{dbGoldCounts['22K'] ?? 0}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-amber-800 font-mono text-[10px] sm:text-xs whitespace-nowrap" title="22K Gold Total Net Weight">
                    {Number(dbGoldWeights['22K'] || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
                  </span>
                </button>

                <button 
                  type="button"
                  onClick={() => {
                    const next = filterPurity === '18K' ? '' : '18K';
                    setFilterPurity(next);
                    setProductPage(1);
                    fetchProducts(1, searchBackendQuery, undefined, productPageSize, { purity: next, metalType: 'gold' });
                  }}
                  className={`flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-1 px-1.5 sm:px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
                    filterPurity === '18K' ? 'bg-amber-50 text-amber-900 font-black ring-1 ring-inset ring-amber-300' : 'text-slate-600'
                  }`}
                  title="Click to filter 18K Gold products"
                >
                  <span className="font-bold text-slate-500 text-[10px] sm:text-[11px] uppercase tracking-wider">18k:</span>
                  <span className="font-black text-slate-900 font-mono text-[11px] sm:text-xs">{dbGoldCounts['18K'] ?? 0}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-amber-800 font-mono text-[10px] sm:text-xs whitespace-nowrap" title="18K Gold Total Net Weight">
                    {Number(dbGoldWeights['18K'] || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
                  </span>
                </button>

                <button 
                  type="button"
                  onClick={() => {
                    if (filterPurity) {
                      setFilterPurity('');
                      setProductPage(1);
                      fetchProducts(1, searchBackendQuery, undefined, productPageSize, { purity: '', metalType: 'gold' });
                    }
                  }}
                  className={`flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-1 px-1.5 sm:px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
                    !filterPurity ? 'bg-amber-50/50 text-slate-900 font-bold' : 'text-slate-600'
                  }`}
                  title="Click to view all Gold products"
                >
                  <span className="font-bold text-slate-500 text-[10px] sm:text-[11px] uppercase tracking-wider">Total:</span>
                  <span className="font-black text-slate-900 font-mono text-[11px] sm:text-xs">{activeGoldTotalCount}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-amber-900 font-mono text-[10px] sm:text-xs whitespace-nowrap" title="Total Net Weight of All Gold Products">
                    {Number(activeGoldTotalNetWeight || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
                  </span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-slate-200 flex-1 py-1">
                <button 
                  type="button"
                  onClick={() => {
                    const next = filterPurity === '999' ? '' : '999';
                    setFilterPurity(next);
                    setProductPage(1);
                    fetchProducts(1, searchBackendQuery, undefined, productPageSize, { purity: next, metalType: 'silver' });
                  }}
                  className={`flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-1 px-1.5 sm:px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
                    filterPurity === '999' ? 'bg-slate-100 text-slate-950 font-black ring-1 ring-inset ring-slate-400' : 'text-slate-600'
                  }`}
                  title="Click to filter 999 Silver products"
                >
                  <span className="font-bold text-slate-500 text-[10px] sm:text-[11px] uppercase tracking-wider">999:</span>
                  <span className="font-black text-slate-900 font-mono text-[11px] sm:text-xs">{activeSilverCount999}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-slate-700 font-mono text-[10px] sm:text-xs whitespace-nowrap" title="999 Silver Total Net Weight">
                    {Number(activeSilverWeight999 || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
                  </span>
                </button>

                <button 
                  type="button"
                  onClick={() => {
                    const next = filterPurity === '925' ? '' : '925';
                    setFilterPurity(next);
                    setProductPage(1);
                    fetchProducts(1, searchBackendQuery, undefined, productPageSize, { purity: next, metalType: 'silver' });
                  }}
                  className={`flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-1 px-1.5 sm:px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
                    filterPurity === '925' ? 'bg-slate-100 text-slate-950 font-black ring-1 ring-inset ring-slate-400' : 'text-slate-600'
                  }`}
                  title="Click to filter 925 Sterling Silver products"
                >
                  <span className="font-bold text-slate-500 text-[10px] sm:text-[11px] uppercase tracking-wider">925:</span>
                  <span className="font-black text-slate-900 font-mono text-[11px] sm:text-xs">{activeSilverCount925}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-slate-700 font-mono text-[10px] sm:text-xs whitespace-nowrap" title="925 Silver Total Net Weight">
                    {Number(activeSilverWeight925 || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
                  </span>
                </button>

                <button 
                  type="button"
                  onClick={() => {
                    const next = filterPurity === 'Other' ? '' : 'Other';
                    setFilterPurity(next);
                    setProductPage(1);
                    fetchProducts(1, searchBackendQuery, undefined, productPageSize, { purity: next, metalType: 'silver' });
                  }}
                  className={`flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-1 px-1.5 sm:px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
                    filterPurity === 'Other' ? 'bg-slate-100 text-slate-950 font-black ring-1 ring-inset ring-slate-400' : 'text-slate-600'
                  }`}
                  title="Click to filter Other Silver products"
                >
                  <span className="font-bold text-slate-500 text-[10px] sm:text-[11px] uppercase tracking-wider">Other:</span>
                  <span className="font-black text-slate-900 font-mono text-[11px] sm:text-xs">{activeSilverCountOther}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-slate-700 font-mono text-[10px] sm:text-xs whitespace-nowrap" title="Other Silver Total Net Weight">
                    {Number(activeSilverWeightOther || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
                  </span>
                </button>

                <button 
                  type="button"
                  onClick={() => {
                    if (filterPurity) {
                      setFilterPurity('');
                      setProductPage(1);
                      fetchProducts(1, searchBackendQuery, undefined, productPageSize, { purity: '', metalType: 'silver' });
                    }
                  }}
                  className={`flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-1 px-1.5 sm:px-2.5 cursor-pointer transition-colors w-full hover:bg-slate-50 ${
                    !filterPurity ? 'bg-slate-100/60 text-slate-900 font-bold' : 'text-slate-600'
                  }`}
                  title="Click to view all Silver products"
                >
                  <span className="font-bold text-slate-500 text-[10px] sm:text-[11px] uppercase tracking-wider">Total:</span>
                  <span className="font-black text-slate-900 font-mono text-[11px] sm:text-xs">{activeSilverTotalCount}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-slate-900 font-mono text-[10px] sm:text-xs whitespace-nowrap" title="Total Net Weight of All Silver Products">
                    {Number(activeSilverTotalNetWeight || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}g
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Responsive Search & Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-3 w-full">
            {/* Quick action buttons */}
            {canEdit && (
              <div className="flex items-center gap-2 shrink-0">
                {selectedProductIds.length > 0 ? (
                  <div className="flex items-center gap-2 bg-slate-900 text-white px-3 py-1.5 rounded-xl shadow-md border border-slate-700">
                    <span className="text-xs font-bold text-amber-400">
                      {selectedProductIds.length} Selected
                    </span>
                    <button
                      type="button"
                      onClick={handleStartBatchWebsitePush}
                      className="inline-flex items-center gap-1.5 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold py-1 px-3 text-xs rounded-lg transition-all shadow-xs active:scale-95 whitespace-nowrap cursor-pointer"
                    >
                      <Edit className="w-3.5 h-3.5" /> Open Forms
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkWebsiteAction('push')}
                      className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-1 px-3 text-xs rounded-lg transition-all shadow-xs active:scale-95 whitespace-nowrap cursor-pointer"
                      title="Update/Push selected products directly to website"
                    >
                      <Globe className="w-3.5 h-3.5" /> Push to Web
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkWebsiteAction('remove')}
                      className="inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold py-1 px-3 text-xs rounded-lg transition-all shadow-xs active:scale-95 whitespace-nowrap cursor-pointer"
                      title="Remove selected products from website"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove from Web
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedProductIds([])}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-white px-2 py-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" /> Cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <Link 
                      href="/products/new"
                      className="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-1.5 px-3 text-xs rounded-lg transition-all shadow-xs active:scale-95 whitespace-nowrap cursor-pointer h-[36px]"
                    >
                      <Plus className="w-3.5 h-3.5 text-slate-950" /> Add Product
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* Search Input Bar (Directly scans entire PostgreSQL database) */}
            <div className="flex items-center relative flex-1 min-w-[240px]">
              <div className="relative flex-1 flex items-center">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                <input 
                  type="text" 
                  placeholder="Search entire database by Tag, Title, SKU, HUID..." 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => { if(suggestions.length > 0) setShowSuggestions(true); }}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setShowSuggestions(false);
                      setSearchBackendQuery(searchQuery.trim());
                      setProductPage(1);
                      fetchProducts(1, searchQuery.trim());
                    }
                  }}
                  className="bg-white border border-gray-300 border-r-0 rounded-l-xl pl-9 pr-3 py-2 text-xs text-slate-800 placeholder-slate-400 outline-none focus:border-amber-500 min-w-0 flex-1 h-[36px] shadow-2xs font-medium"
                />
              </div>

              {/* Filter Toggle button */}
              <button
                type="button"
                onClick={() => setIsAdvancedSearchOpen(prev => !prev)}
                className={`border-y border-gray-300 px-3 text-xs font-semibold h-[36px] flex items-center gap-1.5 transition-colors cursor-pointer border-l ${
                  isAdvancedSearchOpen || [filterItemType, filterTag, filterMinWeight, filterMaxWeight, filterPurity, filterStone, filterHuid, filterIsChecked].some(Boolean)
                    ? 'bg-amber-500 text-slate-950 font-bold border-amber-500'
                    : 'bg-white hover:bg-slate-50 text-slate-700'
                }`}
                title="Toggle Filters"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="text-[11px] font-bold">Filters</span>
                {[filterItemType, filterTag, filterMinWeight, filterMaxWeight, filterPurity, filterStone, filterHuid, filterIsChecked].filter(Boolean).length > 0 && (
                  <span className="w-4 h-4 rounded-full bg-slate-950 text-white text-[10px] flex items-center justify-center font-bold">
                    {[filterItemType, filterTag, filterMinWeight, filterMaxWeight, filterPurity, filterStone, filterHuid, filterIsChecked].filter(Boolean).length}
                  </span>
                )}
              </button>

              <button 
                onClick={() => {
                  setShowSuggestions(false);
                  setSearchBackendQuery(searchQuery.trim());
                  setProductPage(1);
                  fetchProducts(1, searchQuery.trim());
                }}
                className="bg-blue-600 hover:bg-blue-500 text-white font-bold px-3.5 text-xs rounded-r-xl transition-all shadow-xs active:scale-95 border border-blue-600 border-l-0 whitespace-nowrap shrink-0 cursor-pointer h-[36px] flex items-center justify-center"
              >
                Search
              </button>

              {/* Suggestions Dropdown */}
              {showSuggestions && (
                <div className="absolute top-full left-0 mt-1 w-full max-w-sm bg-white border border-gray-300 rounded-xl shadow-xl z-50 overflow-hidden">
                  {isFetchingSuggestions ? (
                    <div className="px-4 py-3 text-xs text-gray-500 text-center">Loading...</div>
                  ) : suggestions.length > 0 ? (
                    <ul className="max-h-60 overflow-y-auto">
                      {suggestions.map((sug: any) => (
                        <li 
                          key={sug.id}
                          className="px-3 py-2.5 text-xs text-slate-800 font-bold hover:bg-gray-100 cursor-pointer border-b border-gray-200 last:border-0"
                          onClick={async () => {
                            setShowSuggestions(false);
                            try {
                              const res = await adminFetch(`${API_BASE_URL}/products/${sug.id}/`, { credentials: 'include' });
                              if (res.ok) {
                                const prod = await res.json();
                                const data = prod.success !== undefined ? prod.data : prod;
                                handleEditProduct(data);
                              } else {
                                toast.error('Failed to load product details');
                              }
                            } catch (e) {
                              console.error(e);
                              toast.error('Network error loading product');
                            }
                          }}
                        >
                          <div className="font-semibold truncate">
                            {sug.item || sug.title} {sug.tag ? `(${sug.tag})` : ''}
                          </div>
                          <div className="text-[10px] text-gray-500 truncate flex items-center gap-1.5 font-mono">
                            <span>{sug.sku || sug.tag || `ID: ${sug.id}`}</span>
                            {sug.purity && <span>• {sug.purity}</span>}
                            {sug.weight && <span>• {Number(sug.weight).toFixed(3)}g</span>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="px-4 py-3 text-xs text-gray-500 text-center">No matches found</div>
                  )}
                </div>
              )}
            </div>

            {/* Refresh and Reset Controls */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button 
                onClick={() => fetchProducts()}
                disabled={isRefreshing}
                title="Refresh Products"
                className="p-2 bg-gray-100 hover:bg-gray-200 text-slate-700 rounded-xl transition-all shadow-xs active:scale-95 border border-gray-300 disabled:opacity-50 disabled:cursor-not-allowed shrink-0 h-[36px] w-[36px] flex items-center justify-center cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-amber-600' : ''}`} />
              </button>

              <button
                type="button"
                onClick={handleResetAllFilters}
                className="bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold px-3 text-xs rounded-xl transition-all shadow-2xs active:scale-95 border border-rose-200 whitespace-nowrap shrink-0 h-[36px] flex items-center justify-center cursor-pointer"
                title="Reset all filters and search"
              >
                ✕ Reset
              </button>
            </div>
          </div>

          {/* Advanced Search & Filter Box - Compact & Clean without icons, Actions & Active pills in same row */}
          {isAdvancedSearchOpen && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 mb-3 w-full shadow-xs animate-in fade-in duration-150">
              {/* Same Up Row: Filter Title + Active Pills + Actions (Clear, Apply, Close) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-200">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Filters
                  </span>
                  {activeFilterPills.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 ml-2">
                      <span className="text-[10px] font-semibold text-slate-400">Active:</span>
                      {activeFilterPills.map((badge, bIdx) => (
                        <span
                          key={bIdx}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs"
                        >
                          <span>{badge.label}</span>
                          <button
                            type="button"
                            onClick={badge.onClear}
                            className="hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
                          >
                            ✕
                          </button>
                        </span>
                      ))}
                      <button
                        type="button"
                        onClick={handleResetAllFilters}
                        className="text-[10px] font-bold text-rose-600 hover:text-rose-800 ml-1 cursor-pointer underline"
                      >
                        Clear all
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200 bg-white border border-slate-300 rounded-lg transition-colors cursor-pointer"
                  >
                    Clear Filters
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProductPage(1);
                      fetchProducts(1, searchQuery);
                    }}
                    className="px-3 py-1 text-xs font-bold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-lg shadow-xs active:scale-95 cursor-pointer"
                  >
                    Apply Filters
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsAdvancedSearchOpen(false)}
                    className="text-xs text-slate-400 hover:text-slate-700 font-bold px-1.5 py-1 cursor-pointer"
                    title="Close Filters"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* 7 Filter Inputs - Very Simple, Clean, No Icons, Compact */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                {/* Item / Type */}
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-600 mb-1">
                    Item / Type
                  </label>
                  <select
                    value={filterItemType}
                    onChange={(e) => {
                      setFilterItemType(e.target.value);
                      setProductPage(1);
                      fetchProducts(1, searchQuery, undefined, productPageSize, { item: e.target.value });
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-medium text-slate-900 outline-none focus:border-amber-500 cursor-pointer capitalize h-[30px]"
                  >
                    <option value="">All Types</option>
                    {availableItemTypes.map((it) => (
                      <option key={it} value={it} className="capitalize">
                        {it}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Tag Code */}
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-600 mb-1">
                    Tag Code
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. TAG-101"
                    value={filterTag}
                    onChange={(e) => setFilterTag(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchProducts(1, searchQuery)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-mono font-medium text-slate-900 outline-none focus:border-amber-500 h-[30px]"
                  />
                </div>

                {/* Weight Range */}
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-600 mb-1">
                    Weight (g)
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="any"
                      placeholder="Min"
                      value={filterMinWeight}
                      onFocus={(e) => e.target.select()}
                      onKeyDown={(e) => {
                        blockNonNumericKeys(e, true);
                        if (e.key === 'Enter') fetchProducts(1, searchQuery);
                      }}
                      onChange={(e) => {
                        const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 3 });
                        setFilterMinWeight(val);
                      }}
                      className="w-1/2 bg-white border border-slate-300 rounded-lg px-1.5 py-1 text-xs font-mono font-medium text-slate-900 outline-none focus:border-amber-500 h-[30px]"
                    />
                    <span className="text-slate-400 text-xs">-</span>
                    <input
                      type="number"
                      step="any"
                      placeholder="Max"
                      value={filterMaxWeight}
                      onFocus={(e) => e.target.select()}
                      onKeyDown={(e) => {
                        blockNonNumericKeys(e, true);
                        if (e.key === 'Enter') fetchProducts(1, searchQuery);
                      }}
                      onChange={(e) => {
                        const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 3 });
                        setFilterMaxWeight(val);
                      }}
                      className="w-1/2 bg-white border border-slate-300 rounded-lg px-1.5 py-1 text-xs font-mono font-medium text-slate-900 outline-none focus:border-amber-500 h-[30px]"
                    />
                  </div>
                </div>

                {/* Quality / Purity */}
                {/* Quality / Purity */}
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-600 mb-1">
                    Purity {activeTargetMetal ? `(${activeTargetMetal.toUpperCase()})` : ''}
                  </label>
                  <select
                    value={filterPurity}
                    onChange={(e) => {
                      const nextPurity = e.target.value;
                      setFilterPurity(nextPurity);
                      setProductPage(1);
                      fetchProducts(1, searchQuery, undefined, productPageSize, { 
                        purity: nextPurity,
                        metalType: filterMetalType || (headerMetal !== 'all' ? headerMetal : '')
                      });
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-medium text-slate-900 outline-none focus:border-amber-500 cursor-pointer h-[30px]"
                  >
                    <option value="">All Purities</option>
                    {availablePurities.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Gemstones & Diamonds */}
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-600 mb-1">
                    Gemstones
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Diamond, Ruby"
                    value={filterStone}
                    onChange={(e) => setFilterStone(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchProducts(1, searchQuery)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-medium text-slate-900 outline-none focus:border-amber-500 h-[30px]"
                  />
                </div>


                {/* HUID Code */}
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-600 mb-1">
                    HUID Code
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. HUID-882"
                    value={filterHuid}
                    onChange={(e) => setFilterHuid(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchProducts(1, searchQuery)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-mono font-medium text-slate-900 outline-none focus:border-amber-500 h-[30px]"
                  />
                </div>

                {/* Status Filter */}
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-600 mb-1">
                    Status
                  </label>
                  <select
                    value={filterIsOnWebsite ? (filterIsOnWebsite === 'true' ? 'website_true' : 'website_false') : (filterIsChecked ? (filterIsChecked === 'true' ? 'checked_true' : 'checked_false') : '')}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'checked_true') {
                        setFilterIsChecked('true');
                        setFilterIsOnWebsite('');
                        setProductPage(1);
                        fetchProducts(1, searchQuery, undefined, productPageSize, { isChecked: 'true', isOnWebsite: '' });
                      } else if (val === 'checked_false') {
                        setFilterIsChecked('false');
                        setFilterIsOnWebsite('');
                        setProductPage(1);
                        fetchProducts(1, searchQuery, undefined, productPageSize, { isChecked: 'false', isOnWebsite: '' });
                      } else if (val === 'website_true') {
                        setFilterIsChecked('');
                        setFilterIsOnWebsite('true');
                        setProductPage(1);
                        fetchProducts(1, searchQuery, undefined, productPageSize, { isChecked: '', isOnWebsite: 'true' });
                      } else if (val === 'website_false') {
                        setFilterIsChecked('');
                        setFilterIsOnWebsite('false');
                        setProductPage(1);
                        fetchProducts(1, searchQuery, undefined, productPageSize, { isChecked: '', isOnWebsite: 'false' });
                      } else {
                        setFilterIsChecked('');
                        setFilterIsOnWebsite('');
                        setProductPage(1);
                        fetchProducts(1, searchQuery, undefined, productPageSize, { isChecked: '', isOnWebsite: '' });
                      }
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900 outline-none focus:border-amber-500 cursor-pointer h-[30px]"
                  >
                    <option value="">All Products</option>
                    <option value="checked_true">✓ Checked</option>
                    <option value="checked_false">✗ Unchecked</option>
                    <option value="website_true">🌐 Pushed to Website</option>
                    <option value="website_false">⚪ Not Pushed to Website</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Active Filter Pills (Shown below toolbar only when drawer is closed) */}
          {!isAdvancedSearchOpen && activeFilterPills.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pb-2">
              <span className="text-[11px] font-semibold text-slate-500 mr-1">Active:</span>
              {activeFilterPills.map((badge, bIdx) => (
                <span
                  key={bIdx}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-200 shadow-2xs"
                >
                  <span>{badge.label}</span>
                  <button
                    type="button"
                    onClick={badge.onClear}
                    className="hover:text-rose-600 font-bold ml-1 cursor-pointer"
                  >
                    ✕
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 ml-2 cursor-pointer underline"
              >
                Clear all
              </button>
            </div>
          )}

          
          <div className="bg-white/5 backdrop-blur-md rounded-2xl border border-white/10 overflow-hidden shadow-2xl w-full">
            {/* Top indeterminate progress bar when fetching or refreshing */}
            {isRefreshing && (
              <div className="w-full h-1 bg-amber-100/60 overflow-hidden relative">
                <div className="h-full bg-gradient-to-r from-amber-400 via-amber-600 to-amber-500 animate-pulse w-full"></div>
              </div>
            )}

            {isRefreshing && products.length > 0 && (
              <div className="flex items-center justify-between px-4 py-2 bg-amber-50/90 border-b border-amber-200 text-xs text-amber-900 font-semibold">
                <div className="flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                  <span>Refreshing product catalogue...</span>
                </div>
                <span className="text-[11px] text-amber-700 font-mono">Syncing latest inventory</span>
              </div>
            )}

            {isServerError ? (
              <div className="p-12 text-center bg-white rounded-2xl border border-red-200 shadow-sm space-y-4 my-4">
                <div className="w-14 h-14 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto border border-red-200 shadow-inner">
                  <AlertTriangle className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-base font-bold text-slate-900">Could not connect to server</h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {serverErrorMessage || 'Unable to establish a connection with the backend service. Please check your network or ensure the server is running.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsServerError(false);
                    fetchProducts(1, searchBackendQuery, filterCollectionId, productPageSize);
                    fetchCollections(collectionPage, collectionPageSize);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-md transition-all active:scale-95 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  Retry / Refresh Connection
                </button>
              </div>
            ) : isProductsTableLoading ? (
              <div className="w-full divide-y divide-gray-200 bg-white">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="flex items-center justify-between px-4 py-3.5 animate-pulse">
                    <div className="flex items-center gap-4 flex-1">
                      <div className="w-6 h-4 bg-slate-200 rounded"></div>
                      <div className="w-4 h-4 bg-slate-200 rounded-full"></div>
                      <div className="w-10 h-10 bg-slate-200 rounded-lg shrink-0"></div>
                      <div className="space-y-1.5 flex-1 max-w-sm">
                        <div className="w-3/4 h-3.5 bg-slate-200 rounded"></div>
                        <div className="w-1/3 h-2.5 bg-slate-100 rounded"></div>
                      </div>
                      <div className="w-20 h-4 bg-slate-200 rounded hidden md:block"></div>
                      <div className="w-16 h-4 bg-amber-100 rounded hidden sm:block"></div>
                      <div className="w-20 h-3 bg-slate-100 rounded hidden lg:block"></div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-14 h-7 bg-slate-200 rounded-lg"></div>
                      <div className="w-7 h-7 bg-slate-100 rounded-lg"></div>
                    </div>
                  </div>
                ))}
              </div>
            ) : products.length === 0 ? (
              <div className="p-10 text-center bg-white space-y-3">
                <Package className="w-9 h-9 text-slate-300 mx-auto" />
                <h4 className="text-sm font-semibold text-slate-800">No products found</h4>
                {hasActiveFilters && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={handleResetAllFilters}
                      className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
                    >
                      Clear Filters
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Small Screen / Mobile: Natural Vertical Flow of Product Cards */}
                <div className="md:hidden flex flex-col gap-3.5 p-3 sm:p-4 bg-slate-50/70 border-b border-slate-200">
                  {sortedProducts.map((prod) => (
                    <div key={prod.id} className="w-full">
                      <ProductMobileCard
                        prod={prod}
                        collections={collections}
                        handleEditProduct={handleEditProduct}
                        handleDeleteProduct={handleDeleteProduct}
                        handlePushToWebsiteSingle={handlePushToWebsiteSingle}
                        handleDirectPushToWebsite={handleDirectPushToWebsite}
                        handleDirectRemoveFromWebsite={handleDirectRemoveFromWebsite}
                        pushingProductId={pushingProductId}
                        handleViewProduct={handleViewProduct}
                        isSelected={selectedProductIds.includes(prod.id)}
                        onToggleSelect={toggleSelectProduct}
                        handleToggleChecked={handleToggleChecked}
                        isUpdatingChecked={updatingCheckedIds.includes(prod.id)}
                        canEdit={canEdit}
                      />
                    </div>
                  ))}
                </div>

                {/* Desktop Full Table View with Hold & Drag Horizontal Scroll */}
                <div
                  ref={tableScrollRef}
                  onMouseDown={(e) => startDrag(e, tableScrollRef, setIsHoldingTable)}
                  className={`hidden md:block overflow-x-auto w-full border border-slate-200/80 rounded-xl shadow-xs select-none touch-pan-x ${
                    isHoldingTable ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                >
                    <table className="w-full text-left text-sm text-slate-800 font-normal border-collapse table-auto">
                      <thead className="bg-slate-900 text-slate-100 text-[11px] uppercase tracking-wider font-bold border-b border-slate-800">
                        <tr>
                          <th className="px-1.5 py-2 w-9 text-center align-middle">
                            <input
                              type="checkbox"
                              checked={sortedProducts.length > 0 && sortedProducts.every(p => selectedProductIds.includes(p.id))}
                              onChange={toggleSelectAll}
                              className="w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500 border-slate-300 cursor-pointer align-middle"
                              title="Select All"
                            />
                          </th>
                          <th className="px-2 py-2 whitespace-nowrap text-left align-middle min-w-[75px]">Tag</th>
                          <th className="px-2 py-2 whitespace-nowrap text-left align-middle min-w-[90px]">Item</th>
                          <th className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[80px]">Checked</th>
                          <th className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[50px]">Purity</th>
                          <th className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[50px]">Qty</th>
                          <th className="px-2 py-2 whitespace-nowrap text-right align-middle min-w-[65px]">GWT</th>
                          <th className="px-2 py-2 whitespace-nowrap text-right align-middle min-w-[65px]">NWT</th>
                          <th className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[65px]">Website</th>
                          <th className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[60px]">Images</th>
                          <th className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[80px]">Making</th>
                          <th className="px-2 py-2 whitespace-nowrap text-center align-middle min-w-[70px]">Bill No</th>
                          <th className="px-2 py-2 whitespace-nowrap text-right align-middle min-w-[75px] sticky right-0 bg-slate-900 shadow-[-4px_0_8px_-2px_rgba(0,0,0,0.3)] z-20">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {sortedProducts.map((prod, index) => (
                          <ProductRow
                            key={prod.id}
                            prod={prod}
                            collections={collections}
                            index={index}
                            page={productPage}
                            handleEditProduct={handleEditProduct}
                            handleDeleteProduct={handleDeleteProduct}
                            handlePushToWebsiteSingle={handlePushToWebsiteSingle}
                            handleDirectPushToWebsite={handleDirectPushToWebsite}
                            handleDirectRemoveFromWebsite={handleDirectRemoveFromWebsite}
                            pushingProductId={pushingProductId}
                            handleViewProduct={handleViewProduct}
                            isSelected={selectedProductIds.includes(prod.id)}
                            onToggleSelect={toggleSelectProduct}
                            handleToggleChecked={handleToggleChecked}
                            isUpdatingChecked={updatingCheckedIds.includes(prod.id)}
                            canEdit={canEdit}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
              </>
            )}
            {/* Infinite Scroll Bottom Sentinel & Status (No Pages) */}
            <div
              ref={infiniteScrollSentinelRef}
              className="py-4 px-4 bg-white border-t border-slate-100 flex items-center justify-center text-xs text-slate-500"
            >
              {isLoadingMore ? (
                <div className="flex items-center gap-2 text-slate-700 font-semibold py-1">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-700" />
                  <span>Loading more products...</span>
                </div>
              ) : productPage < productTotalPages ? (
                <button
                  type="button"
                  onClick={() => fetchProducts(productPage + 1, searchBackendQuery, filterCollectionId, productPageSize, undefined, true)}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Load More Products ({products.length} of {productTotalCount})
                </button>
              ) : products.length > 0 ? (
                <span className="text-slate-400 font-mono text-[11px]">
                  All {productTotalCount} products loaded • Sorted by Tag Code (Ascending)
                </span>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* COLLECTIONS TAB CONTENT */}
      {activeTab === 'collections' && !isFormActive && (
        <div>
          <div className="flex gap-3 mb-4">
            {canEdit && (
              <button 
                onClick={() => setIsCreatingCollection(true)}
                className="inline-flex items-center gap-1.5 bg-yellow-500 hover:bg-yellow-400 text-black !text-black font-bold py-1.5 px-3 text-xs rounded transition-all shadow-md shadow-yellow-500/20 active:scale-95 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-black" />
                <span className="text-black !text-black font-bold">+ Create Collection</span>
              </button>
            )}
            <button 
              onClick={() => fetchCollections()}
              disabled={isRefreshing}
              className="bg-gray-700 hover:bg-gray-600 text-white font-bold py-1.5 px-3 text-xs rounded transition-all shadow-md active:scale-95 border border-gray-700 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isRefreshing ? '↻ Refreshing...' : '↻ Refresh'}
            </button>
          </div>
          
          <div className="bg-white/5 backdrop-blur-md rounded-2xl border border-white/10 overflow-hidden shadow-2xl overflow-x-auto w-full">
            {isServerError ? (
              <div className="p-12 text-center bg-white rounded-2xl border border-red-200 shadow-sm space-y-4 my-4">
                <div className="w-14 h-14 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto border border-red-200 shadow-inner">
                  <AlertTriangle className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-base font-bold text-slate-900">Could not connect to server</h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {serverErrorMessage || 'Unable to establish a connection with the backend service. Please check your network or ensure the server is running.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsServerError(false);
                    fetchCollections(collectionPage, collectionPageSize);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-md transition-all active:scale-95 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  Retry / Refresh Connection
                </button>
              </div>
            ) : isCollectionsTableLoading ? (
              <div className="w-full divide-y divide-gray-200 bg-white">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center justify-between px-4 py-3.5 animate-pulse">
                    <div className="flex items-center gap-4 flex-1">
                      <div className="w-8 h-4 bg-slate-200 rounded"></div>
                      <div className="w-36 h-4 bg-slate-200 rounded"></div>
                      <div className="w-24 h-4 bg-slate-100 rounded hidden md:block"></div>
                      <div className="w-16 h-4 bg-amber-100/60 rounded"></div>
                      <div className="w-16 h-4 bg-slate-100 rounded"></div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-14 h-7 bg-slate-200 rounded-lg"></div>
                      <div className="w-7 h-7 bg-slate-100 rounded-lg"></div>
                    </div>
                  </div>
                ))}
              </div>
            ) : collections.length === 0 ? (
              <div className="p-8 text-center text-gray-500 text-sm bg-white">No collections found.</div>
            ) : (
              <>
                {/* Mobile Touch Cards View (< md) */}
                <div className="md:hidden p-2.5 space-y-2.5 bg-slate-50/50">
                  {collections.map((col) => (
                    <CollectionMobileCard
                      key={col.id}
                      col={col}
                      products={products}
                      handleEditCollection={handleEditCollection}
                      handleDeleteCollection={handleDeleteCollection}
                      canEdit={canEdit}
                    />
                  ))}
                </div>

                {/* Desktop Full Table View (>= md) */}
                <div className="hidden md:block overflow-x-auto w-full">
                  <table className="w-full min-w-[800px] text-left text-sm text-black font-bold">
                    <thead className="bg-white text-gray-300 text-xs uppercase tracking-wider">
                      <tr>
                        <th className="px-4 py-3">ID</th>
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Slug</th>
                        <th className="px-4 py-3 text-center">Products</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-700/50">
                      {collections.map((col, index) => (
                        <CollectionRow
                          key={col.id}
                          col={col}
                          index={index}
                          page={collectionPage}
                          products={products}
                          handleEditCollection={handleEditCollection}
                          handleDeleteCollection={handleDeleteCollection}
                          canEdit={canEdit}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <PaginationControls 
              currentPage={collectionPage} 
              totalPages={collectionTotalPages} 
              setPage={setCollectionPage} 
              fetchFn={fetchCollections} 
            />
          </div>
        </div>
      )}

      {/* CREATE COLLECTION FORM */}
      {isCreatingCollection && (
        <div className="bg-white backdrop-blur-md rounded-xl border border-gray-300 p-6 shadow-2xl relative">
          {isSubmitting && (
            <div className="absolute inset-0 bg-white rounded-xl z-20 flex justify-center items-center">
              <div className="w-6 h-6 border-2 border-yellow-500 border-t-transparent rounded-full animate-spin"></div>
            </div>
          )}
          <div className="flex justify-between items-center mb-6">
            <h3 className="text-lg font-bold text-yellow-500">{editingCollectionId ? 'Edit' : 'Create New'} Collection</h3>
            <button onClick={handleCloseCollectionForm} className="text-gray-300 hover:text-white text-[calc(12px+0.3vw)] transition-colors">✕ Cancel</button>
          </div>
          <form onSubmit={handleSubmitCollection} className="space-y-5 text-sm">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-medium text-black font-bold mb-1.5">
                  Name <InfoTooltip text="Name of the collection. E.g., Gold Coins" />
                </label>
                <input required type="text" value={colName} onChange={e => setColName(e.target.value)} className="w-full bg-white border border-gray-800 rounded-lg p-2 text-black focus:border-yellow-600 focus:ring-1 focus:ring-yellow-500/50 transition-all outline-none" />
              </div>
              <div>
                <label className="block text-xs font-medium text-black font-bold mb-1.5">
                  Slug <InfoTooltip text="URL-friendly name. E.g., gold-coins" />
                </label>
                <input required type="text" value={colSlug} onChange={e => setColSlug(e.target.value)} className="w-full bg-white border border-gray-800 rounded-lg p-2 text-black focus:border-yellow-600 focus:ring-1 focus:ring-yellow-500/50 transition-all outline-none" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-black font-bold mb-1.5">
                Description <InfoTooltip text="Description shown on the collection page" />
              </label>
              <textarea value={colDesc} onChange={e => setColDesc(e.target.value)} className="w-full bg-white border border-gray-800 rounded-lg p-2 text-black focus:border-yellow-600 focus:ring-1 focus:ring-yellow-500/50 transition-all outline-none h-24 resize-y" />
            </div>
            <div className="flex justify-end space-x-3 pt-5 border-t border-gray-700/50">
              <button type="button" onClick={handleCloseCollectionForm} disabled={isSubmitting} className="px-5 py-2 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 font-semibold rounded-lg transition-colors shadow-sm disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={isSubmitting} className="px-5 py-2 bg-green-600 hover:bg-green-700 text-white font-bold rounded-lg transition-all shadow-md active:scale-95 disabled:opacity-50">
                {isSubmitting ? 'Saving...' : 'Save Collection'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CREATE / EDIT PRODUCT FORM */}
      {isCreatingProduct && (
        <div className="relative mb-6">
          <div className="flex justify-between items-center mb-6 pb-4 border-b border-slate-200/80 flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <span className={`w-1.5 h-4 rounded-full inline-block ${isBatchPushActive ? 'bg-amber-500' : 'bg-amber-500'}`}></span>
              <h3 className="text-base font-bold text-slate-900">
                {isBatchPushActive 
                  ? `Push to Website: Item ${batchPushCurrentPos + 1} of ${batchPushProductIds.length}`
                  : editingProductId 
                    ? 'Edit Product' 
                    : 'Create New Product'}
              </h3>
              {editingProductId && (
                <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                  ID: #{editingProductId}
                </span>
              )}
              {isBatchPushActive && (
                <span className="text-[11px] font-bold text-amber-900 bg-amber-100 px-2 py-0.5 rounded border border-amber-300">
                  Batch Website Push
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                onClick={() => {
                  setIsCreatingProduct(false);
                  setEditingProductId(null);
                  setIsBatchPushActive(false);
                  clearEditParam();
                  if (products.length === 0 || productTotalPages <= 1) {
                    setProductPage(1);
                    fetchProducts(1, searchBackendQuery, filterCollectionId, productPageSize);
                  }
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-slate-900 transition-colors cursor-pointer shadow-2xs"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Products List
              </button>
            </div>
          </div>
          <ProductForm
            key={isBatchPushActive ? `batch-push-${editingProductId}-${batchPushCurrentPos}` : editingProductId ? `prod-${editingProductId}` : 'new-product'}
            productId={editingProductId ? editingProductId.toString() : undefined}
            initialTab={isBatchPushActive ? 'push_website' : 'add_product'}
            batchProductIds={isBatchPushActive ? batchPushProductIds : undefined}
            currentBatchPos={batchPushCurrentPos}
            onBatchNext={handleBatchNext}
            onBatchPrev={handleBatchPrev}
            onEditExisting={(id) => {
              setEditingProductId(Number(id));
              setIsCreatingProduct(false);
              toast.success(`Switched to editing duplicate Item #${id}`);
            }}
            onCancel={() => {
              setIsCreatingProduct(false);
              setEditingProductId(null);
              setIsBatchPushActive(false);
              clearEditParam();
              if (products.length === 0 || productTotalPages <= 1) {
                setProductPage(1);
                fetchProducts(1, searchBackendQuery, filterCollectionId, productPageSize);
              }
            }}
            onSuccess={() => {
              if (isBatchPushActive) {
                handleBatchNext(batchPushCurrentPos + 1);
              } else {
                setIsCreatingProduct(false);
                setEditingProductId(null);
                clearEditParam();
                setProductPage(1);
                fetchProducts(1, searchBackendQuery, filterCollectionId, productPageSize);
              }
            }}
          />
        </div>
      )}



      {/* CONFIRM DELETE MODAL */}
      <ConfirmModal
        isOpen={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setProductToDelete(null);
        }}
        onConfirm={executeDeleteProduct}
        title="Delete Product"
        message="Are you sure you want to delete this product? This action cannot be undone."
        confirmText="Delete"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isDeleting}
      />
      <ConfirmModal
        isOpen={deleteCollectionModalOpen}
        onClose={() => { setDeleteCollectionModalOpen(false); setCollectionToDelete(null); }}
        onConfirm={executeDeleteCollection}
        title="Delete Collection"
        message="Are you sure you want to delete this collection? This action cannot be undone."
        confirmText="Delete"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isDeletingCollection}
      />
      
      <ConfirmModal
        isOpen={draftModalOpen}
        onClose={() => {
          setDraftModalOpen(false);
          startNewProduct(false); // start fresh if they cancel
        }}
        onConfirm={() => {
          setDraftModalOpen(false);
          startNewProduct(true);
        }}
        title="Load Draft"
        message="You have unsaved product changes from a previous session. Would you like to load them?"
        confirmText="Load Draft"
        cancelText="Discard"
      />

      {/* CONFIRM BULK WEBSITE ACTION MODAL */}
      <ConfirmModal
        isOpen={bulkWebsiteAction !== null}
        onClose={() => setBulkWebsiteAction(null)}
        onConfirm={executeBulkWebsiteAction}
        title={bulkWebsiteAction === 'push' ? 'Push Products to Website?' : 'Remove Products from Website?'}
        message={
          bulkWebsiteAction === 'push'
            ? `Are you sure you want to push and update ${selectedProductIds.length} selected product(s) on the website storefront (backend.szaveri.com)?`
            : `Are you sure you want to remove ${selectedProductIds.length} selected product(s) from the website? They will be unpublished immediately.`
        }
        confirmText={bulkWebsiteAction === 'push' ? 'Push to Website' : 'Remove from Website'}
        cancelText="Cancel"
        isDestructive={bulkWebsiteAction === 'remove'}
        isLoading={isBulkWebsiteLoading}
      />

      {/* CONFIRM DIRECT SINGLE PUSH TO WEBSITE MODAL */}
      <ConfirmModal
        isOpen={directPushProduct !== null}
        onClose={() => setDirectPushProduct(null)}
        onConfirm={executeDirectPushToWebsite}
        title="Push Product to Website?"
        message={`Are you sure you want to push and update "${directPushProduct?.tag ? `Tag: ${directPushProduct.tag}` : directPushProduct?.title || directPushProduct?.item || 'Product'}" on the website?`}
        confirmText="Push to Website"
        cancelText="Cancel"
        isDestructive={false}
        isLoading={pushingProductId !== null}
      />

      {/* CONFIRM DIRECT SINGLE REMOVE FROM WEBSITE MODAL */}
      <ConfirmModal
        isOpen={directRemoveProduct !== null}
        onClose={() => setDirectRemoveProduct(null)}
        onConfirm={executeDirectRemoveFromWebsite}
        title="Remove Product from Website?"
        message={`Are you sure you want to remove "${directRemoveProduct?.tag ? `Tag: ${directRemoveProduct.tag}` : directRemoveProduct?.title || directRemoveProduct?.item || 'Product'}" from the website? It will be unpublished immediately.`}
        confirmText="Remove from Website"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={pushingProductId !== null}
      />



      <VisualSearchModal
        isOpen={isVisualSearchModalOpen}
        onClose={() => setIsVisualSearchModalOpen(false)}
        onSelectProduct={async (productId) => {
          setIsVisualSearchModalOpen(false);
          try {
            const res = await adminFetch(`${API_BASE_URL}/products/${productId}/`, { credentials: 'include' });
            if (res.ok) {
              const _resData = await res.json();
              const prod = _resData.success !== undefined ? _resData.data : _resData;
              handleEditProduct(prod);
            }
          } catch (err) {
            console.error(err);
          }
        }}
      />

      {/* Floating Bottom-Left "Go to Top" Button */}
      {showScrollTop && (
        <button
          type="button"
          onClick={scrollToTop}
          className="fixed bottom-6 left-6 z-50 p-3 rounded-full bg-slate-900/95 hover:bg-amber-500 text-amber-400 hover:text-slate-950 shadow-2xl border border-slate-700/60 hover:border-amber-400 backdrop-blur-md transition-all duration-300 active:scale-90 flex items-center justify-center group cursor-pointer animate-in fade-in zoom-in-95"
          title="Go to Top"
          aria-label="Go to Top"
        >
          <ArrowUp className="w-5 h-5 transition-transform group-hover:-translate-y-0.5" />
        </button>
      )}
    </div>
  );
}
