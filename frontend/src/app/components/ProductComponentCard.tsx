'use client';

import React, { useState, useEffect } from 'react';
import {
  Trash2,
  Plus,
  Tag,
  Diamond,
  ChevronDown,
  ChevronUp,
  Copy,
  ArrowUp,
  ArrowDown,
  Scale,
  Gem,
  Check,
  X,
  ShieldCheck,
  Ruler
} from 'lucide-react';
import { ComponentStone, ProductComponentItem, COMPONENT_CONFIGS, COMPONENT_TYPE_OPTIONS } from './ProductForm';
import { cleanNumberInput, blockNonNumericKeys, formatNumberForInput } from '../utils/numberInput';
import { adminFetch } from '../utils/api';
import { useConfigStore } from '@/store/configStore';

export const DEFAULT_STONE_PURITIES = [
  'A+',
  'A',
  'B+',
  'B',
  'Polki'
];

interface StonePreset {
  stone_name: string;
  purity: string;
  rate_per_carat: string;
  flat_rate: string;
}

interface ProductComponentCardProps {
  component: ProductComponentItem;
  index: number;
  totalComponents: number;
  parentTag?: string;
  hasParentTagConflict?: boolean;
  productId?: string;
  siblingHuids?: string[];
  siblingTags?: string[];
  stoneSuggestions?: {
    stone_names: string[];
    purities: string[];
    presets: StonePreset[];
  };
  onUpdate: (field: keyof ProductComponentItem, value: any) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onAddStone: () => void;
  onUpdateStone: (stoneIndex: number, field: keyof ComponentStone, value: string) => void;
  onRemoveStone: (stoneIndex: number) => void;
  isReadOnly?: boolean;
}

export default function ProductComponentCard({
  component,
  index,
  totalComponents,
  parentTag,
  hasParentTagConflict = false,
  productId,
  siblingHuids,
  siblingTags,
  stoneSuggestions,
  onUpdate,
  onRemove,
  onDuplicate,
  onMoveUp,
  onMoveDown,
  onAddStone,
  onUpdateStone,
  onRemoveStone,
  isReadOnly: isReadOnlyProp = false
}: ProductComponentCardProps) {
  const isBilledLocked = Boolean(component.is_billed);
  const isReadOnly = isReadOnlyProp || isBilledLocked;
  const apiBaseUrl = useConfigStore(state => state.apiBaseUrl);
  const [isCollapsed, setIsCollapsed] = useState(false);

  // Piece tag validation state
  const [pieceTagStatus, setPieceTagStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [pieceTagError, setPieceTagError] = useState('');
  const lastCheckedTagRef = React.useRef<string>('');

  const siblingTagsKey = React.useMemo(() => {
    return (siblingTags || []).map(t => t.trim().toUpperCase()).filter(Boolean).sort().join(',');
  }, [(siblingTags || []).join(',')]);

  const parentTagClean = (parentTag || '').trim().toUpperCase();

  useEffect(() => {
    const clean = (component.tag || '').trim();
    if (!clean) {
      if (pieceTagStatus !== 'idle') {
        setPieceTagStatus('idle');
        setPieceTagError('');
      }
      lastCheckedTagRef.current = '';
      return;
    }

    // 1. Conflict with parent product tag
    if (parentTagClean || hasParentTagConflict) {
      setPieceTagStatus('taken');
      setPieceTagError('Cannot enter both Product Tag Code and Piece Tag Code. Please enter only one.');
      lastCheckedTagRef.current = '';
      return;
    }

    // 2. Conflict with sibling pieces in current product
    const siblingList = (siblingTags || []).map(t => t.trim().toUpperCase()).filter(Boolean);
    if (siblingList.includes(clean.toUpperCase())) {
      setPieceTagStatus('taken');
      setPieceTagError(`Duplicate: Piece tag '${clean}' already used in another piece`);
      lastCheckedTagRef.current = '';
      return;
    }

    // 3. Avoid re-checking if tag has already been checked and confirmed available
    if (lastCheckedTagRef.current === clean.toUpperCase() && pieceTagStatus === 'available') {
      return;
    }

    const timer = setTimeout(async () => {
      setPieceTagStatus('checking');
      setPieceTagError('');
      try {
        const cleanApi = (apiBaseUrl || '').replace(/\/+$/, '');
        const adminUrl = cleanApi.endsWith('/admin_panel') ? cleanApi : `${cleanApi}/admin_panel`;
        const url = `${adminUrl}/products/check-tag/?tag=${encodeURIComponent(clean)}${productId ? `&exclude_id=${productId}` : ''}`;
        const res = await adminFetch(url, { credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          const exists = data?.exists !== undefined ? Boolean(data.exists) : Boolean(data?.data?.exists);
          if (exists) {
            setPieceTagStatus('taken');
            setPieceTagError(data?.message || `Tag code '${clean}' is already in use`);
            lastCheckedTagRef.current = '';
          } else {
            setPieceTagStatus('available');
            setPieceTagError('');
            lastCheckedTagRef.current = clean.toUpperCase();
          }
        } else {
          setPieceTagStatus('idle');
        }
      } catch (_) {
        setPieceTagStatus('idle');
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [component.tag, siblingTagsKey, parentTagClean, hasParentTagConflict, apiBaseUrl, productId]);

  const effectivePieceTagStatus: 'idle' | 'checking' | 'available' | 'taken' =
    (hasParentTagConflict && Boolean((component.tag || '').trim())) ? 'taken' : pieceTagStatus;
  const effectivePieceTagError: string =
    (hasParentTagConflict && Boolean((component.tag || '').trim()))
      ? 'Cannot enter both Product Tag Code and Piece Tag Code. Please enter only one.'
      : pieceTagError;

  // Multi-HUID management for earrings / multi-piece components
  const parseRawHuids = (raw: string | undefined): string[] => {
    if (!raw) return [''];
    const parts = raw.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
    return parts.length > 0 ? parts : [''];
  };

  const [huidSlots, setHuidSlots] = useState<string[]>(() => parseRawHuids(component.huid));
  const [huidSlotStatuses, setHuidSlotStatuses] = useState<Record<number, { status: 'idle' | 'checking' | 'available' | 'taken'; error: string }>>({});

  React.useEffect(() => {
    const parts = parseRawHuids(component.huid);
    setHuidSlots(prev => {
      if (prev.join(', ') !== parts.join(', ')) {
        return parts;
      }
      return prev;
    });
  }, [component.huid]);

  const updateHuidSlot = (idx: number, val: string) => {
    const clean = val.toUpperCase();
    const updated = [...huidSlots];
    updated[idx] = clean;
    setHuidSlots(updated);
    
    // Clear error for this slot
    setHuidSlotStatuses(prev => ({
      ...prev,
      [idx]: { status: 'idle', error: '' }
    }));

    const joined = updated.map(s => s.trim()).filter(Boolean).join(', ');
    onUpdate('huid', joined);
  };

  const addHuidSlot = () => {
    setHuidSlots(prev => [...prev, '']);
  };

  const removeHuidSlot = (idx: number) => {
    if (huidSlots.length <= 1) {
      updateHuidSlot(0, '');
      return;
    }
    const updated = huidSlots.filter((_, i) => i !== idx);
    setHuidSlots(updated);
    const joined = updated.map(s => s.trim()).filter(Boolean).join(', ');
    onUpdate('huid', joined);
  };

  const checkSingleHuidUniqueness = async (idx: number, val: string) => {
    const clean = val.trim().toUpperCase();
    if (!clean) {
      setHuidSlotStatuses(prev => ({ ...prev, [idx]: { status: 'idle', error: '' } }));
      return;
    }

    // Check duplicate within the same component
    const otherSlots = huidSlots.filter((_, i) => i !== idx).map(s => s.trim().toUpperCase());
    if (otherSlots.includes(clean)) {
      setHuidSlotStatuses(prev => ({
        ...prev,
        [idx]: { status: 'taken', error: `Duplicate: HUID '${clean}' already entered in this piece` }
      }));
      return;
    }

    // Check duplicate across sibling pieces
    if (siblingHuids && siblingHuids.includes(clean)) {
      setHuidSlotStatuses(prev => ({
        ...prev,
        [idx]: { status: 'taken', error: `Duplicate: HUID '${clean}' already used in another piece of this product` }
      }));
      return;
    }

    setHuidSlotStatuses(prev => ({ ...prev, [idx]: { status: 'checking', error: '' } }));
    try {
      const res = await adminFetch(
        `${apiBaseUrl}/admin_panel/products/check-huid/?huid=${encodeURIComponent(clean)}${productId ? `&exclude_product_id=${productId}` : ''}`
      );
      if (res.ok) {
        const data = await res.json();
        const exists = data?.exists !== undefined ? Boolean(data.exists) : Boolean(data?.data?.exists);
        const errMsg = data?.message || data?.data?.message || `HUID '${clean}' already exists in another product`;
        if (exists) {
          setHuidSlotStatuses(prev => ({
            ...prev,
            [idx]: { status: 'taken', error: errMsg }
          }));
        } else {
          setHuidSlotStatuses(prev => ({
            ...prev,
            [idx]: { status: 'available', error: '' }
          }));
        }
      }
    } catch (e) {
      setHuidSlotStatuses(prev => ({ ...prev, [idx]: { status: 'idle', error: '' } }));
    }
  };

  // Purity dropdown options loaded from localStorage + defaults (prioritizing A+, A, B+)
  const [availablePurities, setAvailablePurities] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('sz_stone_purities_v2') || localStorage.getItem('sz_stone_purities');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const filteredCustom = parsed.filter(
              (p: string) => !['AAA', 'AA', 'A Grade', 'FL / IF', 'I1-I2'].includes(p)
            );
            return Array.from(new Set([...DEFAULT_STONE_PURITIES, ...filteredCustom]));
          }
        }
      } catch (e) {}
    }
    return DEFAULT_STONE_PURITIES;
  });

  // Sync with dynamic suggestions from database
  React.useEffect(() => {
    if (stoneSuggestions?.purities && stoneSuggestions.purities.length > 0) {
      setAvailablePurities(Array.from(new Set(stoneSuggestions.purities.map((s: string) => String(s).trim()).filter(Boolean))));
    }
  }, [stoneSuggestions?.purities]);

  const suggestedStoneNames = React.useMemo(() => {
    const fromApi = stoneSuggestions?.stone_names || [];
    const defaults = [
      'Natural Diamond', 'Lab Grown Diamond', 'Moissanite', 'Emerald',
      'Ruby', 'Blue Sapphire', 'Yellow Sapphire', 'Polki', 'Pearl',
      'Cubic Zirconia (CZ)', 'Navratna', 'Topaz', 'Amethyst'
    ];
    return Array.from(new Set([...fromApi, ...defaults]));
  }, [stoneSuggestions?.stone_names]);

  const [customPurityActiveIndex, setCustomPurityActiveIndex] = useState<number | null>(null);
  const [inlineCustomPurity, setInlineCustomPurity] = useState('');

  const saveAndApplyCustomPurity = (stoneIndex: number, newPurity: string) => {
    const clean = newPurity.trim();
    if (clean) {
      if (!availablePurities.includes(clean)) {
        const updated = [...availablePurities, clean];
        setAvailablePurities(updated);
        try {
          localStorage.setItem('sz_stone_purities_v2', JSON.stringify(updated));
        } catch (err) {}
      }
      onUpdateStone(stoneIndex, 'purity', clean);
    }
    setCustomPurityActiveIndex(null);
    setInlineCustomPurity('');
  };

  const config = COMPONENT_CONFIGS[component.component_type] || COMPONENT_CONFIGS.other;

  // Combobox state for Piece Type selection
  const [isTypeDropdownOpen, setIsTypeDropdownOpen] = useState(false);
  const [typeSearchTerm, setTypeSearchTerm] = useState('');
  const typeComboboxRef = React.useRef<HTMLDivElement>(null);

  // Auto-suggestion state for Custom Size input
  const [sizeInputText, setSizeInputText] = useState('');
  const [isSizeSuggestionsOpen, setIsSizeSuggestionsOpen] = useState(false);
  const sizeSuggestionsRef = React.useRef<HTMLDivElement>(null);

  // Close dropdowns on outside click
  React.useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (typeComboboxRef.current && !typeComboboxRef.current.contains(e.target as Node)) {
        setIsTypeDropdownOpen(false);
      }
      if (sizeSuggestionsRef.current && !sizeSuggestionsRef.current.contains(e.target as Node)) {
        setIsSizeSuggestionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const filteredTypeOptions = React.useMemo(() => {
    const term = typeSearchTerm.trim().toLowerCase();
    if (!term) return COMPONENT_TYPE_OPTIONS;
    return COMPONENT_TYPE_OPTIONS.filter(opt =>
      opt.label.toLowerCase().includes(term) ||
      opt.category.toLowerCase().includes(term) ||
      opt.value.toLowerCase().includes(term)
    );
  }, [typeSearchTerm]);

  const filteredSizeSuggestions = React.useMemo(() => {
    const currentSizes = component.sizes || [];
    const pool = Array.from(new Set([
      ...(config.defaultSizes || []),
      '10cm', '12cm', '14cm', '16cm', '18cm', '20cm', '40cm', '45cm', '50cm', '55cm', '60cm',
      '6 in', '7 in', '8 in', '14 in', '16 in', '18 in', '20 in', '22 in', '24 in',
      '2.2 (54mm)', '2.4 (57.2mm)', '2.6 (60.3mm)', '2.8 (63.5mm)', '2.10 (66.7mm)',
      '10', '12', '14', '16', '18', '20', '22',
      'Standard', 'Small', 'Medium', 'Large', 'Adjustable', 'Free Size'
    ])).filter(s => !currentSizes.includes(s));

    const term = sizeInputText.trim().toLowerCase();
    if (!term) return pool.slice(0, 10);
    return pool.filter(s => s.toLowerCase().includes(term)).slice(0, 12);
  }, [config.defaultSizes, component.sizes, sizeInputText]);

  // Handle metal change and set sensible default purity
  const handleMetalChange = (newMetal: string) => {
    let defaultPurity = '22K';
    if (newMetal === 'silver') defaultPurity = '925 Sterling';
    else if (newMetal === 'platinum') defaultPurity = '950 Platinum';
    else defaultPurity = '22K';

    onUpdate('metal_type', newMetal);
    onUpdate('purity', defaultPurity);
  };

  // Calculate stones summary for this specific piece
  const pieceStonesSummary = React.useMemo(() => {
    let count = 0;
    let carats = 0;
    let price = 0;
    (component.stones || []).forEach(s => {
      count += parseInt(s.quantity as string) || 1;
      carats += parseFloat(s.weight) || 0;
      price += parseFloat(s.price) || 0;
    });
    return { count, carats, price };
  }, [component.stones]);

  return (
    <div className={`relative bg-white rounded-xl border ${isBilledLocked ? 'border-rose-300 ring-1 ring-rose-200 shadow-sm' : 'border-slate-200/90 shadow-2xs'} overflow-hidden`}>
      {/* ── PROMINENT FULL-WIDTH BILLED HEADER RIBBON ── */}
      {isBilledLocked && (
        <div className="bg-gradient-to-r from-rose-600 via-rose-500 to-rose-600 text-white px-5 py-3 flex items-center justify-between text-xs font-semibold shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-white/20 text-white text-xs">
              🔒
            </span>
            <span className="px-3 py-1 rounded-md bg-white text-rose-700 font-mono text-xs font-black uppercase tracking-wider shadow-2xs">
              BILLED • BILL #{component.bill_number || '—'}
            </span>
            <span className="text-white/90 text-xs hidden sm:inline">
              Piece #{index + 1} ({component.name || config.label || 'Piece'}) has been invoiced and is permanently locked.
            </span>
          </div>
          <span className="px-2.5 py-0.5 rounded bg-black/20 text-white font-mono text-[11px] font-bold">
            Locked
          </span>
        </div>
      )}

      {/* ── CARD HEADER BANNER ────────────────────────────────────────────── */}
      <div className="px-5 py-3 bg-slate-50/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Piece Number, Type Dropdown, Piece Name, Piece Tag */}
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
          {/* Piece index badge */}
          <span className="px-2 py-1 rounded-md bg-slate-200 text-slate-800 font-mono font-bold text-xs shrink-0">
            #{index + 1}
          </span>

          {/* Component Type Combobox (Searchable Input + Dropdown) */}
          <div ref={typeComboboxRef} className="relative shrink-0 w-44 sm:w-52">
            <div className="flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden focus-within:border-amber-500 focus-within:ring-1 focus-within:ring-amber-500 transition-colors shadow-2xs">
              <input
                type="text"
                placeholder="Piece Type..."
                value={isTypeDropdownOpen ? typeSearchTerm : (config.label || component.name || component.component_type)}
                disabled={isReadOnly}
                onFocus={() => {
                  setTypeSearchTerm('');
                  setIsTypeDropdownOpen(true);
                }}
                onChange={e => {
                  setTypeSearchTerm(e.target.value);
                  if (!isTypeDropdownOpen) setIsTypeDropdownOpen(true);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const clean = typeSearchTerm.trim();
                    if (clean) {
                      const matched = COMPONENT_TYPE_OPTIONS.find(
                        o => o.label.toLowerCase() === clean.toLowerCase() || o.value.toLowerCase() === clean.toLowerCase()
                      );
                      if (matched) {
                        onUpdate('component_type', matched.value);
                        onUpdate('name', matched.label);
                      } else {
                        const slug = clean.toLowerCase().replace(/[^a-z0-9]+/g, '_');
                        onUpdate('component_type', slug);
                        onUpdate('name', clean);
                      }
                      setIsTypeDropdownOpen(false);
                      setTypeSearchTerm('');
                    }
                  }
                }}
                className="w-full px-2.5 py-1.5 text-xs font-bold text-slate-900 bg-transparent outline-none placeholder:text-slate-400 placeholder:font-normal"
              />
              <button
                type="button"
                tabIndex={-1}
                disabled={isReadOnly}
                onClick={() => {
                  if (!isReadOnly) {
                    setIsTypeDropdownOpen(prev => !prev);
                    if (!isTypeDropdownOpen) setTypeSearchTerm('');
                  }
                }}
                className="px-2 py-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isTypeDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>

            {/* Dropdown Menu */}
            {isTypeDropdownOpen && !isReadOnly && (
              <div className="absolute left-0 top-full mt-1 w-64 max-h-72 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-y-auto divide-y divide-slate-100 animate-in fade-in duration-150">
                {typeSearchTerm.trim() && !COMPONENT_TYPE_OPTIONS.some(o => o.label.toLowerCase() === typeSearchTerm.trim().toLowerCase()) && (
                  <div
                    onClick={() => {
                      const clean = typeSearchTerm.trim();
                      const slug = clean.toLowerCase().replace(/[^a-z0-9]+/g, '_');
                      onUpdate('component_type', slug);
                      onUpdate('name', clean);
                      setIsTypeDropdownOpen(false);
                      setTypeSearchTerm('');
                    }}
                    className="p-2.5 bg-amber-50 hover:bg-amber-100/80 cursor-pointer text-xs font-bold text-amber-900 flex items-center justify-between border-b border-amber-200/60"
                  >
                    <span>Use custom &ldquo;{typeSearchTerm.trim()}&rdquo;</span>
                    <Plus className="w-3.5 h-3.5 text-amber-700" />
                  </div>
                )}

                {filteredTypeOptions.length === 0 ? (
                  <div className="p-3 text-center text-xs text-slate-400">
                    No matching jewellery types. Press Enter to use custom type.
                  </div>
                ) : (
                  ['Gold & Traditional', 'Diamond Jewellery', 'Bullion & Articles', 'Other'].map(category => {
                    const groupOptions = filteredTypeOptions.filter(o => o.category === category);
                    if (groupOptions.length === 0) return null;
                    return (
                      <div key={category} className="py-1">
                        <div className="px-3 py-1 text-[10px] font-black uppercase tracking-wider text-slate-400 bg-slate-50/70">
                          {category}
                        </div>
                        {groupOptions.map(opt => {
                          const isSelected = component.component_type === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                const newCfg = COMPONENT_CONFIGS[opt.value] || COMPONENT_CONFIGS.other;
                                onUpdate('component_type', opt.value);
                                onUpdate('name', newCfg.label);
                                setIsTypeDropdownOpen(false);
                                setTypeSearchTerm('');
                              }}
                              className={`w-full text-left px-3 py-1.5 text-xs font-semibold flex items-center justify-between hover:bg-slate-100 transition-colors cursor-pointer ${
                                isSelected ? 'bg-amber-50 text-amber-900 font-bold' : 'text-slate-800'
                              }`}
                            >
                              <span>{opt.label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-amber-600" />}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Piece Name Input */}
          <div className="flex-1 min-w-[130px] max-w-xs">
            <input
              type="text"
              placeholder="Piece Name (e.g. Ring)"
              value={component.name}
              disabled={isReadOnly}
              onChange={e => onUpdate('name', e.target.value)}
              className="w-full bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-900 placeholder-slate-400 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-colors disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          {/* Piece Tag Code Input */}
          <div className="w-36 shrink-0 relative">
            <input
              type="text"
              placeholder="Piece Tag Code"
              value={component.tag || ''}
              disabled={isReadOnly}
              onChange={e => onUpdate('tag', e.target.value)}
              className={`w-full bg-white border rounded-lg pl-2.5 pr-7 py-1.5 text-xs font-mono font-bold text-slate-900 placeholder-slate-400 focus:ring-1 outline-none transition-colors disabled:bg-slate-100 disabled:text-slate-500 ${
                effectivePieceTagStatus === 'taken' || effectivePieceTagError
                  ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20 bg-rose-50/20'
                  : effectivePieceTagStatus === 'available' && (component.tag || '').trim()
                  ? 'border-emerald-400 focus:border-emerald-500 focus:ring-emerald-500/20'
                  : 'border-slate-300 hover:border-slate-400 focus:border-amber-500 focus:ring-amber-500'
              }`}
              title="Individual piece tag code"
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
              {effectivePieceTagStatus === 'checking' ? (
                <span className="w-3 h-3 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
              ) : effectivePieceTagStatus === 'available' && (component.tag || '').trim() && !effectivePieceTagError ? (
                <span className="text-emerald-600 font-bold text-xs" title="Tag available">✓</span>
              ) : effectivePieceTagStatus === 'taken' || effectivePieceTagError ? (
                <span className="text-rose-600 font-bold text-xs" title={effectivePieceTagError}>✕</span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Piece Tag Error / Conflict Warning */}
        {effectivePieceTagError && (
          <div className="w-full px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700 flex items-center gap-1.5">
            <span>⚠️</span>
            <span>{effectivePieceTagError}</span>
          </div>
        )}

        {/* Right: Card Actions */}
        <div className="flex items-center gap-1.5">
          {!isReadOnly && (
            <>
              {/* Reorder Buttons */}
              <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-2xs">
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={onMoveUp}
                  title="Move Piece Up"
                  className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 disabled:hover:text-slate-400 transition-colors cursor-pointer rounded hover:bg-slate-100"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={index === totalComponents - 1}
                  onClick={onMoveDown}
                  title="Move Piece Down"
                  className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 disabled:hover:text-slate-400 transition-colors cursor-pointer rounded hover:bg-slate-100"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Duplicate Button */}
              <button
                type="button"
                onClick={onDuplicate}
                title="Duplicate piece"
                className="p-1.5 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-100 text-slate-700 hover:text-slate-900 rounded-lg transition-colors cursor-pointer shadow-2xs"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>

              {/* Delete Button */}
              {totalComponents > 1 && (
                <button
                  type="button"
                  onClick={onRemove}
                  title="Delete piece"
                  className="p-1.5 bg-white border border-rose-200 hover:border-rose-300 hover:bg-rose-50 text-rose-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer shadow-2xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}

          {/* Collapse / Expand Toggle */}
          <button
            type="button"
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="p-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 hover:text-slate-900 rounded-lg transition-colors cursor-pointer shadow-2xs"
            title={isCollapsed ? 'Expand Piece' : 'Collapse Piece'}
          >
            {isCollapsed ? <ChevronDown className="w-3.5 h-3.5 text-slate-600" /> : <ChevronUp className="w-3.5 h-3.5 text-slate-600" />}
          </button>
        </div>
      </div>

      {/* ── CARD BODY (COLLAPSIBLE) ────────────────────────────────────────── */}
      {!isCollapsed && (
        <div className="p-6 space-y-6 divide-y divide-slate-100">
          <div>
            {/* 6-Column Metal Specifications & Weights Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
              {/* Metal Type */}
              <div>
                <div className="h-6 mb-1.5 flex items-center">
                  <label className="text-xs font-bold text-slate-800">
                    Metal <span className="text-red-500 font-bold">*</span>
                  </label>
                </div>
                <select
                  disabled={isReadOnly}
                  value={component.metal_type}
                  onChange={e => handleMetalChange(e.target.value)}
                  className="w-full h-10 bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-colors disabled:bg-slate-50 disabled:text-slate-700 cursor-pointer"
                >
                  <option value="gold">Gold</option>
                  <option value="silver">Silver</option>
                  <option value="platinum">Platinum</option>
                </select>
              </div>

              {/* Purity */}
              <div>
                <div className="h-6 mb-1.5 flex items-center">
                  <label className="text-xs font-bold text-slate-800">
                    Purity <span className="text-red-500 font-bold">*</span>
                  </label>
                </div>
                {(() => {
                  const p = (component.purity || '').trim();
                  const upper = p.toUpperCase();
                  let normalizedPurity = p;
                  if (['24K', '22K', '18K', '14K'].includes(upper)) normalizedPurity = upper;
                  else if (upper === '20K') normalizedPurity = '22K';
                  else if (upper === '999' || upper.startsWith('999')) normalizedPurity = '999 Silver';
                  else if (upper === '925' || upper.startsWith('925')) normalizedPurity = '925 Sterling';
                  else if (upper === '950' || upper.startsWith('950')) normalizedPurity = '950 Platinum';

                  const standardOptions = component.metal_type === 'silver'
                    ? ['999 Silver', '925 Sterling']
                    : component.metal_type === 'platinum'
                    ? ['950 Platinum']
                    : ['24K', '22K', '18K', '14K'];

                  const isStandard = standardOptions.some(opt => opt.toLowerCase() === p.toLowerCase());

                  return (
                    <select
                      disabled={isReadOnly}
                      value={normalizedPurity}
                      onChange={e => onUpdate('purity', e.target.value)}
                      className="w-full h-10 bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-colors disabled:bg-slate-50 disabled:text-slate-700 cursor-pointer"
                    >
                      {component.metal_type === 'silver' ? (
                        <>
                          <option value="999 Silver">999 Silver</option>
                          <option value="925 Sterling">925 Sterling</option>
                        </>
                      ) : component.metal_type === 'platinum' ? (
                        <>
                          <option value="950 Platinum">950 Platinum</option>
                        </>
                      ) : (
                        <>
                          <option value="24K">24K</option>
                          <option value="22K">22K</option>
                          <option value="18K">18K</option>
                          <option value="14K">14K</option>
                        </>
                      )}
                      {!isStandard && component.purity && (
                        <option value={component.purity}>{component.purity}</option>
                      )}
                    </select>
                  );
                })()}
              </div>

              {/* Gross Weight (g) */}
              <div>
                <div className="h-6 mb-1.5 flex items-center">
                  <label className="text-xs font-bold text-slate-800">
                    Gross Wt (gm)<span className="text-red-500 font-bold">*</span>
                  </label>
                </div>
                <div className="relative">
                  <input
                    disabled={isReadOnly}
                    type="number"
                    step="0.001"
                    min="0"
                    placeholder="0.000"
                    value={formatNumberForInput(component.gross_weight ?? component.weight)}
                    onFocus={e => e.target.select()}
                    onWheel={e => (e.target as HTMLElement).blur()}
                    onKeyDown={e => blockNonNumericKeys(e, true)}
                    onChange={e => {
                      const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 3 });
                      onUpdate('gross_weight', val);
                      if (!component.weight) onUpdate('weight', val);
                    }}
                    className="w-full h-10 bg-white border border-slate-300 hover:border-slate-400 rounded-lg pl-3 pr-7 py-2 text-xs font-semibold text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-colors font-mono disabled:bg-slate-50 disabled:text-slate-700"
                  />
                  <span className="absolute right-2.5 top-2.5 text-xs text-slate-400 font-bold pointer-events-none">
                    g
                  </span>
                </div>
              </div>

              {/* Net Metal Weight (NWT) */}
              <div>
                <div className="h-6 mb-1.5 flex items-center justify-between gap-1">
                  <label className="text-xs font-bold text-slate-800 truncate">
                    Net Wt (g) <span className="text-red-500 font-bold">*</span>
                  </label>
                  {(() => {
                    const gwt = parseFloat(component.gross_weight || component.weight) || 0;
                    const nwt = parseFloat(component.weight) || 0;
                    if (gwt > nwt && nwt > 0) {
                      return (
                        <span className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-mono font-bold leading-none shrink-0" title="Calculated Stone/Wax weight">
                          Stn: {(gwt - nwt).toFixed(3)}g
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>
                <div className="relative">
                  <input
                    disabled={isReadOnly}
                    required
                    type="number"
                    step="0.001"
                    min="0"
                    placeholder="0.000"
                    value={formatNumberForInput(component.weight)}
                    onFocus={e => e.target.select()}
                    onWheel={e => (e.target as HTMLElement).blur()}
                    onKeyDown={e => blockNonNumericKeys(e, true)}
                    onChange={e => {
                      const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 3 });
                      onUpdate('weight', val);
                    }}
                    className="w-full h-10 bg-white border border-slate-300 hover:border-slate-400 rounded-lg pl-3 pr-7 py-2 text-xs font-semibold text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-colors font-mono disabled:bg-slate-50 disabled:text-slate-700"
                  />
                  <span className="absolute right-2.5 top-2.5 text-xs text-slate-400 font-bold pointer-events-none">
                    g
                  </span>
                </div>
              </div>

              {/* Making Charge (%) */}
              <div>
                <div className="h-6 mb-1.5 flex items-center justify-between gap-1">
                  <label className="text-xs font-bold text-slate-800 truncate">Making (%)</label>
                  {parseFloat(component.making_charge_percent || '0') > 0 && (
                    <span className="text-[10px] text-amber-700 bg-amber-50 font-bold px-1.5 py-0.5 rounded leading-none shrink-0 border border-amber-200">
                      % active
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    disabled={isReadOnly}
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    placeholder="0.00"
                    value={formatNumberForInput(component.making_charge_percent)}
                    onFocus={e => e.target.select()}
                    onKeyDown={e => blockNonNumericKeys(e, true)}
                    onChange={e => {
                      const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 2, max: 100 });
                      onUpdate('making_charge_percent', val);
                      const p = parseFloat(val) || 0;
                      const f = parseFloat(component.addon_price || '0') || 0;
                      onUpdate('making_charge_type', (p > 0 && f > 0) ? 'both' : (p > 0 ? 'percent' : 'flat'));
                    }}
                    className="w-full h-10 bg-white border border-slate-300 hover:border-slate-400 rounded-lg pl-3 pr-7 py-2 text-xs font-semibold text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-colors font-mono disabled:bg-slate-50 disabled:text-slate-700"
                  />
                  <span className="absolute right-2.5 top-2.5 text-xs text-slate-400 font-bold pointer-events-none">%</span>
                </div>
              </div>

              {/* Making Charge (₹ Flat) */}
              <div>
                <div className="h-6 mb-1.5 flex items-center justify-between gap-1">
                  <label className="text-xs font-bold text-slate-800 truncate">Making (₹ Flat)</label>
                  {parseFloat(component.addon_price || '0') > 0 && (
                    <span className="text-[10px] text-emerald-700 bg-emerald-50 font-bold px-1.5 py-0.5 rounded leading-none shrink-0 border border-emerald-200">
                      ₹ active
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    disabled={isReadOnly}
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={formatNumberForInput(component.addon_price)}
                    onFocus={e => e.target.select()}
                    onKeyDown={e => blockNonNumericKeys(e, true)}
                    onChange={e => {
                      const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 2 });
                      onUpdate('addon_price', val);
                      const f = parseFloat(val) || 0;
                      const p = parseFloat(component.making_charge_percent || '0') || 0;
                      onUpdate('making_charge_type', (p > 0 && f > 0) ? 'both' : (p > 0 ? 'percent' : 'flat'));
                    }}
                    className="w-full h-10 bg-white border border-slate-300 hover:border-slate-400 rounded-lg pl-6 pr-3 py-2 text-xs font-semibold text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-colors font-mono disabled:bg-slate-50 disabled:text-slate-700"
                  />
                  <span className="absolute left-2.5 top-2.5 text-xs text-slate-400 font-bold pointer-events-none">₹</span>
                </div>
              </div>
            </div>

            {/* Dedicated Hallmark Unique ID (HUID) Section - Spacious and Never Overlapping */}
            <div className="mt-4 pt-3.5 border-t border-slate-100 bg-slate-50/70 -mx-2 px-3 py-2.5 rounded-xl border border-slate-200/60">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <span>Hallmark Unique ID (HUID)</span>
                    <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">Optional</span>
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500 bg-white px-2 py-0.5 rounded-full border border-slate-200">
                    {huidSlots.length === 1 ? '1 Piece' : `${huidSlots.length} Pieces / Slots`}
                  </span>
                </div>
                {!isReadOnly && (
                  <div className="flex items-center gap-2">
                    {component.component_type === 'earring' && huidSlots.length === 1 && (
                      <button
                        type="button"
                        onClick={() => setHuidSlots(['', ''])}
                        className="text-[11px] text-amber-800 hover:text-amber-900 bg-amber-100/70 hover:bg-amber-200/70 border border-amber-300 px-2 py-0.5 rounded-md font-semibold cursor-pointer transition-colors"
                      >
                        + Earring Pair Mode (2 HUIDs)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={addHuidSlot}
                      className="text-[11px] text-amber-800 hover:text-amber-900 bg-amber-100/70 hover:bg-amber-200/70 border border-amber-300 px-2.5 py-0.5 rounded-md font-semibold cursor-pointer transition-colors flex items-center gap-1 shadow-2xs"
                      title="Add another HUID slot (e.g. for multiple pieces)"
                    >
                      <span>+ Add HUID</span>
                    </button>
                  </div>
                )}
              </div>

              {/* HUID input slots: each slot is spacious, full width on mobile or min 200px on desktop */}
              <div className="flex flex-wrap items-start gap-3">
                {huidSlots.map((slotVal, sIdx) => {
                  const slotState = huidSlotStatuses[sIdx] || { status: 'idle', error: '' };
                  return (
                    <div key={sIdx} className="w-full sm:w-[220px] max-w-sm space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-600 font-medium px-0.5">
                        <span className="font-semibold text-slate-700">
                          {huidSlots.length > 1 ? `Piece #${sIdx + 1} HUID (Optional)` : 'HUID Code (Optional)'}
                        </span>
                        {!isReadOnly && huidSlots.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeHuidSlot(sIdx)}
                            className="text-[10px] text-rose-600 hover:text-rose-700 hover:underline font-semibold cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <div className="relative flex items-center">
                        <input
                          disabled={isReadOnly}
                          type="text"
                          maxLength={20}
                          placeholder={huidSlots.length > 1 ? `e.g. KURP8${sIdx + 1} (optional)` : 'e.g. KURP8E (optional)'}
                          value={slotVal}
                          onChange={e => updateHuidSlot(sIdx, e.target.value)}
                          onBlur={e => checkSingleHuidUniqueness(sIdx, e.target.value)}
                          className={`w-full h-[38px] bg-white border rounded-lg pl-3 pr-8 py-1.5 text-xs font-bold tracking-wider text-slate-900 outline-none uppercase font-mono transition-colors shadow-2xs disabled:bg-slate-100 disabled:text-slate-700 ${
                            slotState.status === 'taken' || slotState.error
                              ? 'border-rose-400 focus:border-rose-500 ring-1 ring-rose-500/20 bg-rose-50/20'
                              : slotState.status === 'available' && slotVal.trim()
                              ? 'border-emerald-400 focus:border-emerald-500 ring-1 ring-emerald-500/20'
                              : 'border-slate-300 hover:border-slate-400 focus:border-amber-500 focus:ring-1 focus:ring-amber-500'
                          }`}
                        />
                        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
                          {slotState.status === 'checking' ? (
                            <span className="w-3.5 h-3.5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                          ) : slotState.status === 'available' && slotVal.trim() && !slotState.error ? (
                            <span className="text-emerald-600 font-bold text-xs" title="HUID available">✓</span>
                          ) : slotState.status === 'taken' || slotState.error ? (
                            <span className="text-rose-600 font-bold text-xs" title="HUID duplicate">✕</span>
                          ) : null}
                        </div>
                      </div>
                      {slotState.error && (
                        <p className="text-[10px] text-rose-600 font-semibold leading-tight">{slotState.error}</p>
                      )}
                      {slotState.status === 'available' && slotVal.trim() && !slotState.error && (
                        <p className="text-[10px] text-emerald-600 font-medium">✓ Available</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Piece Measurements */}
            <div className="mt-4 pt-3.5 border-t border-slate-100">

              {(!config.fields || config.fields.length === 0) ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">Height / Length</label>
                    <div className="flex rounded-lg overflow-hidden border border-slate-300 bg-white focus-within:border-amber-500 focus-within:ring-1 focus-within:ring-amber-500">
                      <input
                        disabled={isReadOnly}
                        type="number"
                        step="any"
                        min="0"
                        placeholder="e.g. 25"
                        value={formatNumberForInput(component.height)}
                        onFocus={e => e.target.select()}
                        onKeyDown={e => blockNonNumericKeys(e, true)}
                        onChange={e => {
                          const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 2 });
                          onUpdate('height', val);
                        }}
                        className="w-full h-10 px-3 text-xs font-semibold text-slate-900 outline-none font-mono"
                      />
                      <select
                        disabled={isReadOnly}
                        value={component.height_unit || 'mm'}
                        onChange={e => onUpdate('height_unit', e.target.value)}
                        className="bg-slate-100 border-l border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none cursor-pointer"
                      >
                        <option value="mm">mm</option>
                        <option value="cm">cm</option>
                        <option value="in">in</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">Width / Breadth</label>
                    <div className="flex rounded-lg overflow-hidden border border-slate-300 bg-white focus-within:border-amber-500 focus-within:ring-1 focus-within:ring-amber-500">
                      <input
                        disabled={isReadOnly}
                        type="number"
                        step="any"
                        min="0"
                        placeholder="e.g. 15"
                        value={formatNumberForInput(component.width)}
                        onFocus={e => e.target.select()}
                        onKeyDown={e => blockNonNumericKeys(e, true)}
                        onChange={e => {
                          const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 2 });
                          onUpdate('width', val);
                        }}
                        className="w-full h-10 px-3 text-xs font-semibold text-slate-900 outline-none font-mono"
                      />
                      <select
                        disabled={isReadOnly}
                        value={component.width_unit || 'mm'}
                        onChange={e => onUpdate('width_unit', e.target.value)}
                        className="bg-slate-100 border-l border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none cursor-pointer"
                      >
                        <option value="mm">mm</option>
                        <option value="cm">cm</option>
                        <option value="in">in</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">Thickness</label>
                    <div className="flex rounded-lg overflow-hidden border border-slate-300 bg-white focus-within:border-amber-500 focus-within:ring-1 focus-within:ring-amber-500">
                      <input
                        disabled={isReadOnly}
                        type="number"
                        step="any"
                        min="0"
                        placeholder="e.g. 2.5"
                        value={formatNumberForInput(component.thickness)}
                        onFocus={e => e.target.select()}
                        onKeyDown={e => blockNonNumericKeys(e, true)}
                        onChange={e => {
                          const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 2 });
                          onUpdate('thickness', val);
                        }}
                        className="w-full h-10 px-3 text-xs font-semibold text-slate-900 outline-none font-mono"
                      />
                      <select
                        disabled={isReadOnly}
                        value={component.thickness_unit || 'mm'}
                        onChange={e => onUpdate('thickness_unit', e.target.value)}
                        className="bg-slate-100 border-l border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none cursor-pointer"
                      >
                        <option value="mm">mm</option>
                        <option value="cm">cm</option>
                        <option value="in">in</option>
                      </select>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {config.fields.map(fld => (
                    <div key={fld.key}>
                      <label className="block text-xs font-bold text-slate-800 mb-1.5">
                        {fld.label}
                      </label>
                      <div className="flex rounded-lg overflow-hidden border border-slate-300 bg-white focus-within:border-amber-500 focus-within:ring-1 focus-within:ring-amber-500">
                        <input
                          disabled={isReadOnly}
                          type="number"
                          step="any"
                          min="0"
                          placeholder={fld.placeholder}
                          value={formatNumberForInput(component[fld.key])}
                          onFocus={e => e.target.select()}
                          onKeyDown={e => blockNonNumericKeys(e, true)}
                          onChange={e => {
                            const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 2 });
                            onUpdate(fld.key, val);
                          }}
                          className="w-full h-10 px-3 text-xs font-semibold text-slate-900 outline-none font-mono"
                        />
                        <select
                          disabled={isReadOnly}
                          value={component[fld.unitKey] || fld.defaultUnit}
                          onChange={e => onUpdate(fld.unitKey, e.target.value)}
                          className="bg-slate-100 border-l border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none cursor-pointer"
                        >
                          <option value="mm">mm</option>
                          <option value="cm">cm</option>
                          <option value="in">in</option>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            {/* Available Sizes for this piece */}
            <div className="mt-4 pt-3.5 border-t border-slate-100 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <label className="text-xs font-bold text-slate-800">
                    Available Sizes
                  </label>
                  <span className="text-[11px] font-medium text-slate-500">
                    (Optional — cm, inches, freeform)
                  </span>
                </div>
                {/* Quick Add Presets */}
                {config.defaultSizes && config.defaultSizes.length > 0 && !isReadOnly && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-500">Quick add:</span>
                    {config.defaultSizes.map((preset) => {
                      const alreadyAdded = (component.sizes || []).includes(preset);
                      return (
                        <button
                          key={preset}
                          type="button"
                          disabled={alreadyAdded}
                          onClick={() => {
                            if (!alreadyAdded) {
                              onUpdate('sizes', [...(component.sizes || []), preset]);
                            }
                          }}
                          className={`text-xs px-2 py-0.5 rounded-md font-semibold transition-all ${
                            alreadyAdded
                              ? 'bg-slate-100 text-slate-400 cursor-default'
                              : 'bg-white border border-slate-300 text-slate-700 hover:border-amber-500 hover:text-amber-800 cursor-pointer shadow-2xs active:scale-95'
                          }`}
                        >
                          +{preset}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Size Chips & Custom Size Input with Auto-Suggestions */}
              <div className="flex flex-wrap items-center gap-2 p-2.5 bg-slate-50/70 rounded-xl border border-slate-200">
                {(component.sizes || []).map((sz, szIdx) => (
                  <span
                    key={szIdx}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg text-xs font-bold shadow-2xs"
                  >
                    <span>{sz}</span>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdate('sizes', (component.sizes || []).filter((_, i) => i !== szIdx));
                        }}
                        className="text-amber-700 hover:text-rose-600 cursor-pointer ml-1 font-bold text-xs"
                        title="Remove size"
                      >
                        ✕
                      </button>
                    )}
                  </span>
                ))}

                {!isReadOnly && (
                  <div ref={sizeSuggestionsRef} className="relative flex items-center gap-1.5">
                    <input
                      type="text"
                      placeholder="+ Custom size (cm, in, etc.)"
                      value={sizeInputText}
                      onFocus={() => setIsSizeSuggestionsOpen(true)}
                      onChange={e => {
                        setSizeInputText(e.target.value);
                        if (!isSizeSuggestionsOpen) setIsSizeSuggestionsOpen(true);
                      }}
                      onBlur={() => {
                        const val = sizeInputText.trim();
                        if (val && !(component.sizes || []).includes(val)) {
                          onUpdate('sizes', [...(component.sizes || []), val]);
                          setSizeInputText('');
                        }
                        setTimeout(() => setIsSizeSuggestionsOpen(false), 250);
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const val = sizeInputText.trim();
                          if (val && !(component.sizes || []).includes(val)) {
                            onUpdate('sizes', [...(component.sizes || []), val]);
                            setSizeInputText('');
                            setIsSizeSuggestionsOpen(false);
                          }
                        }
                      }}
                      className="bg-white border border-dashed border-slate-300 hover:border-slate-400 focus:border-amber-500 focus:border-solid rounded-lg px-3 py-1.5 text-xs text-slate-900 outline-none w-48 font-semibold"
                    />

                    <button
                      type="button"
                      onClick={() => {
                        const val = sizeInputText.trim();
                        if (val && !(component.sizes || []).includes(val)) {
                          onUpdate('sizes', [...(component.sizes || []), val]);
                          setSizeInputText('');
                          setIsSizeSuggestionsOpen(false);
                        }
                      }}
                      className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg transition-colors cursor-pointer shadow-2xs shrink-0"
                    >
                      + Add
                    </button>

                    {/* Auto-suggestions dropdown */}
                    {isSizeSuggestionsOpen && filteredSizeSuggestions.length > 0 && (
                      <div className="absolute left-0 top-full mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-lg z-50 p-1.5 max-h-48 overflow-y-auto space-y-0.5">
                        <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          Suggested Sizes
                        </div>
                        {filteredSizeSuggestions.map((suggestion) => (
                          <button
                            key={suggestion}
                            type="button"
                            onMouseDown={e => {
                              e.preventDefault(); // Prevent onBlur before click registers
                              if (!(component.sizes || []).includes(suggestion)) {
                                onUpdate('sizes', [...(component.sizes || []), suggestion]);
                              }
                              setSizeInputText('');
                              setIsSizeSuggestionsOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-1 text-xs font-semibold rounded-lg hover:bg-amber-50 hover:text-amber-900 text-slate-700 transition-colors flex items-center justify-between cursor-pointer"
                          >
                            <span>+{suggestion}</span>
                            <span className="text-[10px] text-slate-400">add</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {(component.sizes || []).length === 0 && !sizeInputText && (
                  <span className="text-[11px] text-slate-400 italic">
                    {isReadOnly ? 'No sizes specified' : 'Optional. Click quick add presets or type custom size.'}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

          {/* ── SUB-SECTION 2: STONES & GEMS ──────────────────────────── */}
          <div className="pt-6">
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <h5 className="text-xs font-black uppercase tracking-wider text-slate-900">
                  STONES &amp; GEMS
                </h5>
                {component.stones && component.stones.length > 0 && (
                  <span className="text-xs font-bold text-slate-500">
                    ({component.stones.length})
                  </span>
                )}
              </div>

              {!isReadOnly && (
                <button
                  type="button"
                  onClick={onAddStone}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 px-3 py-1.5 rounded-lg transition-colors cursor-pointer shadow-2xs active:scale-95"
                >
                  <Plus className="w-3.5 h-3.5 text-slate-700" />
                  <span>Add Stone</span>
                </button>
              )}
            </div>

            {/* Stones Table or Empty State */}
            {(component.stones || []).length === 0 ? (
              <div className="py-7 px-4 text-center bg-slate-50/60 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 flex items-center justify-center gap-2">
                <span>No stones added to this design.</span>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={onAddStone}
                    className="font-bold text-slate-900 hover:text-amber-700 underline underline-offset-2 cursor-pointer transition-colors"
                  >
                    + Add Stone
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[820px]">
                  <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200 text-[11px] uppercase tracking-wider">
                    <tr>
                      <th className="px-3 py-2.5">Gemstone / Diamond</th>
                      <th className="px-3 py-2.5 w-36">Purity</th>
                      <th className="px-2.5 py-2.5 w-20 text-center">Qty</th>
                      <th className="px-3 py-2.5 w-36">Weight & Unit</th>
                      <th className="px-3 py-2.5 w-28">Rate (₹)</th>
                      <th className="px-3 py-2.5 w-28">Flat Rate (₹)</th>
                      <th className="px-3 py-2.5 w-32 text-right">Total (₹)</th>
                      <th className="px-2 py-2.5 w-12 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {component.stones.map((st, stIdx) => {
                      const stWeight = parseFloat(st.weight as string) || 0;
                      const stPrice = parseFloat(st.price as string) || 0;
                      const stFlat = parseFloat(st.flat_rate as string) || 0;
                      const effectiveRate = st.rate_per_carat !== undefined && st.rate_per_carat !== null && st.rate_per_carat !== ''
                        ? st.rate_per_carat
                        : (stFlat === 0 && stWeight > 0 && stPrice > 0 ? (stPrice / stWeight).toFixed(2) : '');

                      return (
                        <tr key={stIdx} className="hover:bg-slate-50/60 transition-colors">
                          {/* 1. Stone Name with suggestions from database */}
                          <td className="px-3 py-2">
                            <div className="space-y-1">
                              <input
                                type="text"
                                list={`form-common-stones-${index}`}
                                placeholder="Select or type gemstone name *"
                                required
                                value={st.stone_name}
                                onChange={e => {
                                  const val = e.target.value;
                                  onUpdateStone(stIdx, 'stone_name', val);
                                  // Auto-suggest preset from other products if matched
                                  if (stoneSuggestions?.presets && val.trim()) {
                                    const match = stoneSuggestions.presets.find(
                                      p => p.stone_name.trim().toLowerCase() === val.trim().toLowerCase()
                                    );
                                    if (match) {
                                      if (!st.purity && match.purity) onUpdateStone(stIdx, 'purity', match.purity);
                                      if (!st.rate_per_carat && match.rate_per_carat) onUpdateStone(stIdx, 'rate_per_carat', match.rate_per_carat);
                                      if (!st.flat_rate && match.flat_rate) onUpdateStone(stIdx, 'flat_rate', match.flat_rate);
                                    }
                                  }
                                }}
                                className={`w-full bg-white border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 outline-none font-medium transition-colors ${
                                  !st.stone_name || !st.stone_name.trim()
                                    ? 'border-rose-400 focus:border-rose-500 bg-rose-50/20 ring-1 ring-rose-500/20'
                                    : 'border-slate-200 hover:border-slate-300 focus:border-amber-500'
                                }`}
                              />
                              {(!st.stone_name || !st.stone_name.trim()) && (
                                <span className="text-[10px] text-rose-600 font-semibold block">
                                  Gemstone name is required *
                                </span>
                              )}
                            </div>
                            <datalist id={`form-common-stones-${index}`}>
                              {suggestedStoneNames.map((sName, sNameIdx) => (
                                <option key={sNameIdx} value={sName} />
                              ))}
                            </datalist>
                          </td>

                          {/* 2. Purity Dropdown */}
                          <td className="px-3 py-2">
                            {customPurityActiveIndex === stIdx ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  autoFocus
                                  placeholder="e.g. VVS-EF"
                                  value={inlineCustomPurity}
                                  onChange={e => setInlineCustomPurity(e.target.value)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      saveAndApplyCustomPurity(stIdx, inlineCustomPurity);
                                    } else if (e.key === 'Escape') {
                                      setCustomPurityActiveIndex(null);
                                    }
                                  }}
                                  className="w-full bg-white border border-amber-400 rounded-md px-2 py-1 text-xs text-slate-900 outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => saveAndApplyCustomPurity(stIdx, inlineCustomPurity)}
                                  className="p-1 text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer"
                                  title="Save Purity"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCustomPurityActiveIndex(null)}
                                  className="p-1 text-slate-400 hover:bg-slate-100 rounded cursor-pointer"
                                  title="Cancel"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <select
                                value={st.purity || ''}
                                onChange={e => {
                                  const val = e.target.value;
                                  if (val === '__custom__') {
                                    setInlineCustomPurity('');
                                    setCustomPurityActiveIndex(stIdx);
                                  } else {
                                    onUpdateStone(stIdx, 'purity', val);
                                  }
                                }}
                                className="w-full bg-white border border-slate-200 hover:border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:border-amber-500 outline-none font-medium"
                              >
                                <option value="">Select Purity</option>
                                {availablePurities.map(p => (
                                  <option key={p} value={p}>{p}</option>
                                ))}
                                {st.purity && !availablePurities.includes(st.purity) && (
                                  <option value={st.purity}>{st.purity}</option>
                                )}
                                <option value="__custom__" className="text-amber-700 font-bold">+ Custom Purity...</option>
                              </select>
                            )}
                          </td>

                          {/* 3. Quantity */}
                          <td className="px-2.5 py-2">
                            <input
                              type="number"
                              min="1"
                              step="1"
                              placeholder="1"
                              value={formatNumberForInput(st.quantity)}
                              onFocus={e => e.target.select()}
                              onKeyDown={e => blockNonNumericKeys(e, false)}
                              onChange={e => {
                                const val = cleanNumberInput(e.target.value, { allowDecimal: false });
                                onUpdateStone(stIdx, 'quantity', val);
                              }}
                              className="w-full bg-white border border-slate-200 hover:border-slate-300 rounded-lg px-2 py-1.5 text-xs font-mono text-center text-slate-900 focus:border-amber-500 outline-none"
                            />
                          </td>

                          {/* 4. Weight with Unit Dropdown (cts / gm) */}
                          <td className="px-2.5 py-2">
                            <div className="flex items-center rounded-lg border border-slate-200 hover:border-slate-300 focus-within:border-amber-500 bg-white overflow-hidden shadow-2xs">
                              <input
                                type="number"
                                min="0"
                                step="0.001"
                                placeholder="0.000"
                                value={formatNumberForInput(st.weight)}
                                onFocus={e => e.target.select()}
                                onKeyDown={e => blockNonNumericKeys(e, true)}
                                onChange={e => {
                                  const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 3 });
                                  onUpdateStone(stIdx, 'weight', val);
                                }}
                                className="w-full pl-2 pr-1 py-1.5 text-xs font-mono text-slate-900 outline-none bg-transparent"
                              />
                              <select
                                value={st.weight_unit || 'cts'}
                                onChange={e => onUpdateStone(stIdx, 'weight_unit', e.target.value)}
                                className="bg-slate-50 border-l border-slate-200 text-[11px] font-semibold text-slate-700 py-1.5 px-1 outline-none cursor-pointer hover:bg-slate-100"
                                title="Weight Unit"
                              >
                                <option value="cts">cts</option>
                                <option value="gm">gm</option>
                              </select>
                            </div>
                          </td>

                          {/* 5. Rate / Unit (₹) */}
                          <td className="px-3 py-2">
                            <div className="relative">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                placeholder={st.weight_unit === 'gm' ? 'Rate/gm' : 'Rate/ct'}
                                value={formatNumberForInput(effectiveRate)}
                                onFocus={e => e.target.select()}
                                onKeyDown={e => blockNonNumericKeys(e, true)}
                                onChange={e => {
                                  const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 2 });
                                  onUpdateStone(stIdx, 'rate_per_carat', val);
                                }}
                                className="w-full bg-white border border-slate-200 hover:border-slate-300 rounded-lg pl-5 pr-2 py-1.5 text-xs font-mono text-slate-900 focus:border-amber-500 outline-none"
                              />
                              <span className="absolute left-2 top-2 text-xs text-slate-400 font-medium pointer-events-none">
                                ₹
                              </span>
                            </div>
                          </td>

                          {/* 6. Flat Rate (₹) */}
                          <td className="px-3 py-2">
                            <div className="relative">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                placeholder="Flat ₹"
                                value={formatNumberForInput(st.flat_rate)}
                                onFocus={e => e.target.select()}
                                onKeyDown={e => blockNonNumericKeys(e, true)}
                                onChange={e => {
                                  const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 2 });
                                  onUpdateStone(stIdx, 'flat_rate', val);
                                }}
                                className={`w-full bg-white border rounded-lg pl-5 pr-2 py-1.5 text-xs font-mono text-slate-900 outline-none transition-colors ${
                                  stFlat > 0 
                                    ? 'border-blue-400 ring-1 ring-blue-300/60' 
                                    : 'border-slate-200 hover:border-slate-300 focus:border-amber-500'
                                }`}
                              />
                              <span className="absolute left-2 top-2 text-xs text-slate-400 font-medium pointer-events-none">
                                ₹
                              </span>
                            </div>
                          </td>

                          {/* 7. Total (₹) */}
                          <td className="px-3 py-2 text-right">
                            <div className="flex flex-col items-end">
                              <span className="text-xs font-mono font-bold text-slate-900">
                                ₹{(parseFloat(st.price as string) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                              {stFlat > 0 ? (
                                <span className="text-[9px] font-semibold text-blue-700 bg-blue-50 px-1 py-0.2 rounded border border-blue-200">
                                  Flat Rate
                                </span>
                              ) : (stWeight > 0 && parseFloat(effectiveRate as string) > 0) ? (
                                <span className="text-[9px] text-slate-400 font-mono">
                                  {stWeight} × ₹{effectiveRate}
                                </span>
                              ) : null}
                            </div>
                          </td>

                          {/* 8. Delete Action */}
                          <td className="px-2 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => onRemoveStone(stIdx)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                              title="Remove stone"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  {/* Table Footer: Subtotals for this piece */}
                  <tfoot className="bg-slate-50 border-t border-slate-200 text-xs font-semibold text-slate-800">
                    <tr>
                      <td colSpan={2} className="px-3.5 py-2 text-slate-600">Subtotal</td>
                      <td className="px-2.5 py-2 font-mono text-center">{pieceStonesSummary.count} pcs</td>
                      <td className="px-3 py-2 font-mono text-slate-900">{pieceStonesSummary.carats.toFixed(3)} cts</td>
                      <td></td>
                      <td></td>
                      <td className="px-3 py-2 font-mono text-slate-900 text-right">
                        ₹{pieceStonesSummary.price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
