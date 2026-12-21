'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Search,
  Printer,
  AlertTriangle,
  RefreshCw,
  TrendingUp,
  RotateCcw,
  Receipt,
  CheckCircle2,
  Gem,
  Plus,
  Trash2,
  User,
  Store,
  MapPin,
  Save,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfigStore } from '@/store/configStore';
import { useAuthStore } from '@/store/authStore';
import { adminFetch } from '@/app/utils/api';
import RateModal from '@/modals/RateModal';

interface TodayRate {
  id?: number;
  rate_date: string;
  rate_24k: string | number;
  rate_22k: string | number;
  rate_18k: string | number;
  rate_20k?: string | number;
  is_today?: boolean;
}

interface TagSuggestion {
  tag: string;
  item_name: string;
  kind: 'Gold' | 'Diamond';
  purity: string;
  weight: number;
}

interface DiamondRow {
  name: string;
  shape?: string;
  quality?: string;
  clarity?: string;
  color?: string;
  purity: string;
  pcs: number;
  wt: number;
  rate: number;
  rate_per_carat?: number;
  flat_rate?: number;
  value: number;
}

interface StoneRow {
  name: string;
  purity: string;
  wt: number;
  unit: string;
  rate: number;
  value: number;
}

interface EstimateItem {
  item_name: string;
  tag_code: string;
  is_diamond: boolean;
  metal_type: string;
  purity: string;
  applied_rate_per_gm: number;
  rate_date: string;
  gwt: number;
  nwt: number;
  stw: number;
  dtw: number;
  metal_value: number;
  making_value: number;
  stone_value: number;
  other_charges: number;
  diamond_value: number;
  diamond_attached: boolean;
  diamonds: DiamondRow[];
  stones: StoneRow[];
  total: number;
  cgst: number;
  sgst: number;
  gst: number;
  bill_amount: number;
}

const DEFAULT_STORE_NAME = 'S Zaveri & Sons';
const DEFAULT_STORE_ADDRESS = '11, Amore Building, 2nd Road, Khar West, Mumbai - 400052';
const ESTIMATE_SEQ_KEY = 'sz_estimate_seq_num';
const ESTIMATE_DATE_KEY = 'sz_estimate_seq_date';

function getTodayDateKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const u = n % 10;
  return u > 0 ? `${TENS[t]} ${ONES[u]}` : TENS[t];
}

function threeDigitsToWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0 && rem > 0) return `${ONES[h]} Hundred ${twoDigitsToWords(rem)}`;
  if (h > 0) return `${ONES[h]} Hundred`;
  return twoDigitsToWords(rem);
}

function numberToIndianRupeesText(amount: number): string {
  if (!isFinite(amount) || amount < 0) return 'Zero Rupees Only';
  const roundedPaiseTotal = Math.round(amount * 100);
  const rupees = Math.floor(roundedPaiseTotal / 100);
  const paise = roundedPaiseTotal % 100;

  if (rupees === 0 && paise === 0) return 'Zero Rupees Only';

  const parts: string[] = [];
  let rem = rupees;

  const crores = Math.floor(rem / 10000000);
  rem %= 10000000;
  if (crores > 0) parts.push(`${threeDigitsToWords(crores)} Crore`);

  const lakhs = Math.floor(rem / 100000);
  rem %= 100000;
  if (lakhs > 0) parts.push(`${twoDigitsToWords(lakhs)} Lakh`);

  const thousands = Math.floor(rem / 1000);
  rem %= 1000;
  if (thousands > 0) parts.push(`${twoDigitsToWords(thousands)} Thousand`);

  if (rem > 0) parts.push(threeDigitsToWords(rem));

  const rupeeText = parts.length > 0 ? `${parts.join(' ')} Rupees` : 'Zero Rupees';
  if (paise > 0) {
    return `${rupeeText} and ${twoDigitsToWords(paise)} Paise Only`;
  }
  return `${rupeeText} Only`;
}

function formatINR(val: number): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0);
}

function formatWholeINR(val: number): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.ceil(val || 0));
}

function formatWeight(val: number): string {
  if (val === undefined || val === null || isNaN(val)) return '0.00';
  const num = Number(val);
  return num.toFixed(2);
}

function formatDisplayDateTime(d: Date): string {
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  let rawHrs = d.getHours();
  const ampm = rawHrs >= 12 ? 'PM' : 'AM';
  rawHrs = rawHrs % 12;
  const hrs12 = rawHrs ? rawHrs : 12;
  const hrs = String(hrs12).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hrs}:${mins} ${ampm}`;
}

function getSavedEstimateNumber(): string {
  try {
    const today = getTodayDateKey();
    const savedDate = localStorage.getItem(ESTIMATE_DATE_KEY);

    // Daily reset check: If new day or no recorded date, reset to '0'
    if (savedDate !== today) {
      localStorage.setItem(ESTIMATE_DATE_KEY, today);
      localStorage.setItem(ESTIMATE_SEQ_KEY, '0');
      return '0';
    }

    const saved = localStorage.getItem(ESTIMATE_SEQ_KEY);
    if (saved !== null && saved !== undefined && saved.trim() !== '') {
      return saved.trim();
    }
  } catch {}
  return '0';
}

function bumpEstimateNumber(currentVal: string): string {
  const parsed = parseInt(String(currentVal).trim(), 10);
  const next = !isNaN(parsed) && parsed >= 0 ? String(parsed + 1) : '1';
  const today = getTodayDateKey();
  try {
    localStorage.setItem(ESTIMATE_DATE_KEY, today);
    localStorage.setItem(ESTIMATE_SEQ_KEY, next);
  } catch {}
  return next;
}

export default function EstimatePage() {
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);
  const adminUser = useAuthStore((state) => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [designCode, setDesignCode] = useState('');
  const [suggestions, setSuggestions] = useState<TagSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);

  const [loading, setLoading] = useState(false);
  const [rateLoading, setRateLoading] = useState(true);
  const [activeRate, setActiveRate] = useState<TodayRate | null>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('bullionkart_cached_today_rate');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && (parsed.id || parsed.rate_24k || parsed.rate_22k)) {
            return parsed;
          }
        }
      } catch (e) {}
    }
    return null;
  });
  const [isRateModalOpen, setIsRateModalOpen] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [items, setItems] = useState<EstimateItem[]>([]);

  const [estimateNumber, setEstimateNumber] = useState<string>('0');
  const [estimateDateStr, setEstimateDateStr] = useState<string>('');
  const [staffName, setStaffName] = useState<string>('');
  const [shopName, setShopName] = useState<string>('');
  const [shopAddress, setShopAddress] = useState<string>('');
  const [isSavingShop, setIsSavingShop] = useState<boolean>(false);
  const [shopDirty, setShopDirty] = useState<boolean>(false);
  const paperWidth = '80mm';
  const is80 = true;
  const [printHeightMm, setPrintHeightMm] = useState<number>(85);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const receiptRef = useRef<HTMLDivElement>(null);

  const updatePrintHeight = useCallback(() => {
    if (receiptRef.current) {
      const px = receiptRef.current.scrollHeight || receiptRef.current.offsetHeight;
      if (px > 0) {
        // 1px = 25.4 / 96 mm (~0.264583 mm). Add 3mm safety buffer to prevent 2nd page spill.
        const mm = Math.ceil(px * 0.264583) + 3;
        setPrintHeightMm(Math.max(40, mm));
      }
    }
  }, []);

  useEffect(() => {
    updatePrintHeight();
    const timer = setTimeout(updatePrintHeight, 150);
    return () => clearTimeout(timer);
  }, [items, estimateNumber, staffName, shopName, shopAddress, updatePrintHeight]);

  useEffect(() => {
    setEstimateNumber(getSavedEstimateNumber());
    setEstimateDateStr(formatDisplayDateTime(new Date()));

    const checkDailyReset = () => {
      const today = getTodayDateKey();
      const savedDate = localStorage.getItem(ESTIMATE_DATE_KEY);
      if (savedDate && savedDate !== today) {
        localStorage.setItem(ESTIMATE_DATE_KEY, today);
        localStorage.setItem(ESTIMATE_SEQ_KEY, '0');
        setEstimateNumber('0');
      }
    };

    setTimeout(() => inputRef.current?.focus(), 100);

    window.addEventListener('focus', checkDailyReset);
    const interval = setInterval(checkDailyReset, 60000);
    return () => {
      window.removeEventListener('focus', checkDailyReset);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (adminUser) {
      const autoStaff = (adminUser.name || adminUser.username || '').replace(/\s*\(owner\)/i, '').trim();
      setStaffName((prev) => prev || autoStaff);
      setShopName((prev) => prev || adminUser.estimate_shop_name || adminUser.store_name || DEFAULT_STORE_NAME);
      setShopAddress((prev) => prev || adminUser.estimate_address || DEFAULT_STORE_ADDRESS);
    }
  }, [adminUser]);

  const handleSaveShopDetails = async () => {
    setIsSavingShop(true);
    try {
      const res = await adminFetch(`${apiBaseUrl}/admin_panel/auth/me/`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          estimate_shop_name: shopName.trim(),
          estimate_address: shopAddress.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || 'Failed to save shop details');
      }
      const data = await res.json();
      if (data?.user) {
        useAuthStore.setState((state) => ({
          adminUser: state.adminUser ? { ...state.adminUser, ...data.user } : data.user,
        }));
      }
      setShopDirty(false);
      toast.success('Estimate shop details saved');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to save shop details');
    } finally {
      setIsSavingShop(false);
    }
  };

  // Close suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        inputRef.current &&
        !inputRef.current.contains(e.target as Node)
      ) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const fetchActiveRate = useCallback(async () => {
    setRateLoading(true);
    try {
      const res = await adminFetch(`${apiBaseUrl}/rates/today/`);
      if (res.ok) {
        const json = await res.json();
        const payload = json?.data !== undefined ? json.data : (json?.id ? json : null);
        if (payload && (payload.id || payload.rate_24k || payload.rate_22k)) {
          setActiveRate(payload);
          try {
            localStorage.setItem('bullionkart_cached_today_rate', JSON.stringify(payload));
          } catch {}
          return payload as TodayRate;
        }
      }
      // Check cached today rate if available
      try {
        const cached = localStorage.getItem('bullionkart_cached_today_rate');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && (parsed.id || parsed.rate_24k || parsed.rate_22k)) {
            setActiveRate(parsed);
            return parsed as TodayRate;
          }
        }
      } catch {}
      setActiveRate(null);
      return null;
    } catch {
      // On network glitch, fallback to cached
      try {
        const cached = localStorage.getItem('bullionkart_cached_today_rate');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && (parsed.id || parsed.rate_24k || parsed.rate_22k)) {
            setActiveRate(parsed);
            return parsed as TodayRate;
          }
        }
      } catch {}
      setActiveRate(null);
      return null;
    } finally {
      setRateLoading(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    fetchActiveRate();
    const handleRatesUpdated = (e?: any) => {
      if (e?.detail && (e.detail.id || e.detail.rate_24k || e.detail.rate_22k)) {
        setActiveRate(e.detail);
        try {
          localStorage.setItem('bullionkart_cached_today_rate', JSON.stringify(e.detail));
        } catch {}
      }
      fetchActiveRate();
    };
    window.addEventListener('metal-rates-updated', handleRatesUpdated);
    window.addEventListener('metal-rates-changed', handleRatesUpdated);
    return () => {
      window.removeEventListener('metal-rates-updated', handleRatesUpdated);
      window.removeEventListener('metal-rates-changed', handleRatesUpdated);
    };
  }, [fetchActiveRate]);

  // Debounced auto-suggestions for Gold & Diamond design codes
  const fetchSuggestions = useCallback(
    async (query: string) => {
      try {
        const res = await adminFetch(
          `${apiBaseUrl}/estimate/suggest/?q=${encodeURIComponent(query.trim())}`
        );
        if (res.ok) {
          const json = await res.json();
          if (json?.success && Array.isArray(json.data)) {
            const qLower = query.trim().toLowerCase();
            setSuggestions(
              json.data.filter(
                (s: TagSuggestion) =>
                  s.tag &&
                  s.tag.trim() !== '' &&
                  (s.tag.trim().toLowerCase().includes(qLower) ||
                    (s.item_name || '').toLowerCase().includes(qLower))
              )
            );
            setActiveSuggestionIdx(-1);
            return;
          }
        }
      } catch {
        // Fallback below
      }

      // Fallback to standard /products/ & /diamond-products/ search if /estimate/suggest/ is unavailable
      try {
        const qTrim = query.trim();
        const qLower = qTrim.toLowerCase();
        const qEnc = encodeURIComponent(qTrim);
        const [pRes, dRes] = await Promise.all([
          adminFetch(`${apiBaseUrl}/products/?search=${qEnc}`),
          adminFetch(`${apiBaseUrl}/diamond-products/?search=${qEnc}`),
        ]);
        const merged: TagSuggestion[] = [];
        const seen = new Set<string>();
        if (pRes.ok) {
          const pj = await pRes.json();
          const pRows = Array.isArray(pj) ? pj : pj?.results || pj?.data || [];
          for (const p of pRows) {
            const t = (p.tag || '').trim();
            if (t && t.toLowerCase().startsWith(qLower) && !seen.has(t.toLowerCase())) {
              seen.add(t.toLowerCase());
              merged.push({
                tag: t,
                item_name: p.item || p.title || t,
                kind: 'Gold',
                purity: p.purity || '',
                weight: Number(p.weight || 0),
              });
            }
          }
        }
        if (dRes.ok) {
          const dj = await dRes.json();
          const dRows = Array.isArray(dj) ? dj : dj?.results || dj?.data || [];
          for (const d of dRows) {
            const t = (d.tag || '').trim();
            if (t && t.toLowerCase().startsWith(qLower) && !seen.has(t.toLowerCase())) {
              seen.add(t.toLowerCase());
              merged.push({
                tag: t,
                item_name: d.item || d.title || t,
                kind: 'Diamond',
                purity: d.purity || '',
                weight: Number(d.weight || 0),
              });
            }
          }
        }
        setSuggestions(merged.slice(0, 15));
        setActiveSuggestionIdx(-1);
      } catch {}
    },
    [apiBaseUrl]
  );

  useEffect(() => {
    const q = designCode.trim();
    if (!q) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    const timer = setTimeout(() => {
      if (showSuggestions) {
        fetchSuggestions(q);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [designCode, showSuggestions, fetchSuggestions]);

  const handleAddTag = async (overrideTag?: string) => {
    const rawInput = (overrideTag !== undefined ? overrideTag : designCode).trim();
    setShowSuggestions(false);
    if (!rawInput) {
      setErrorMsg('Please enter a Design / Tag code.');
      setErrorCode('MISSING_TAG');
      return;
    }

    if (!activeRate) {
      toast.error("Please enter today's metal rates first.");
      setIsRateModalOpen(true);
      return;
    }

    // Support comma/space separated multiple tags entered at once
    const tags = rawInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    setLoading(true);
    setErrorMsg(null);
    setErrorCode(null);

    try {
      let addedCount = 0;
      for (const code of tags) {
        const alreadyAdded = items.some(
          (it) => it.tag_code.toLowerCase() === code.toLowerCase()
        );
        if (alreadyAdded) {
          toast.error(`Tag "${code}" is already added.`);
          continue;
        }

        const res = await adminFetch(
          `${apiBaseUrl}/estimate/lookup/?tag=${encodeURIComponent(code)}`
        );
        const json = await res.json();

        if (!res.ok || !json?.success) {
          setErrorCode(json?.code || 'ERROR');
          setErrorMsg(json?.message || `Unable to calculate estimate for "${code}".`);
          continue;
        }

        const itemData: EstimateItem = json.data;
        setItems((prev) => {
          if (prev.some((p) => p.tag_code.toLowerCase() === itemData.tag_code.toLowerCase())) {
            return prev;
          }
          return [...prev, itemData];
        });
        addedCount += 1;
      }

      if (addedCount > 0) {
        setDesignCode('');
        setEstimateDateStr(formatDisplayDateTime(new Date()));
        setTimeout(() => inputRef.current?.focus(), 50);
      }
    } catch {
      setErrorCode('NETWORK_ERROR');
      setErrorMsg('Failed to connect to server.');
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveItem = (tagCode: string) => {
    setItems((prev) => prev.filter((it) => it.tag_code !== tagCode));
  };

  const handleSelectSuggestion = (item: TagSuggestion) => {
    setShowSuggestions(false);
    handleAddTag(item.tag);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showSuggestions || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === 'Enter' && activeSuggestionIdx >= 0) {
      e.preventDefault();
      handleSelectSuggestion(suggestions[activeSuggestionIdx]);
    } else if (e.key === 'Escape') {
      setShowSuggestions(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleAddTag();
  };

  const totals = useMemo(() => {
    const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    const gwt = items.reduce((s, i) => s + i.gwt, 0);
    const nwt = items.reduce((s, i) => s + i.nwt, 0);
    const stw = items.reduce((s, i) => s + i.stw, 0);
    const dtw = items.reduce((s, i) => s + i.dtw, 0);
    const metalValue = round2(items.reduce((s, i) => s + i.metal_value, 0));
    const makingValue = round2(items.reduce((s, i) => s + i.making_value, 0));
    const otherCharges = round2(items.reduce((s, i) => s + (i.other_charges ?? i.stone_value), 0));
    const diamondValue = round2(items.reduce((s, i) => s + i.diamond_value, 0));
    const subtotal = Math.ceil(items.reduce((s, i) => s + i.total, 0));
    const gst = Math.ceil(subtotal * 0.03);
    const grandTotal = subtotal + gst;
    return {
      gwt,
      nwt,
      stw,
      dtw,
      metalValue,
      makingValue,
      otherCharges,
      diamondValue,
      subtotal,
      gst,
      grandTotal,
    };
  }, [items]);

function generateReceiptRasterEscPos(
  items: EstimateItem[],
  totals: { subtotal: number; gst: number; grandTotal: number },
  activeRate: TodayRate | null,
  estimateNumber: string,
  staffName: string,
  is80: boolean,
  shopName?: string,
  shopAddress?: string
): number[] | null {
  try {
    const width = is80 ? 576 : 384;
    const scale = is80 ? 1.0 : 0.68;
    const margin = Math.round(16 * scale);
    const colMid = width / 2;

    // Generous canvas height so nothing gets clipped
    const estHeight = 2600 + items.length * 600 + (activeRate ? 200 : 0);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = estHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fill white background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, estHeight);

    ctx.fillStyle = '#000000';
    let y = Math.round(34 * scale);

    // 1. Store Header: Centered, Bold Arial
    ctx.font = `bold ${Math.round(34 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText((shopName || DEFAULT_STORE_NAME).toUpperCase(), colMid, y);
    y += Math.round(33 * scale);

    ctx.font = `normal ${Math.round(22 * scale)}px Arial, Helvetica, sans-serif`;
    const addrLines = (shopAddress || DEFAULT_STORE_ADDRESS).split(/\r?\n/).filter(Boolean);
    for (const line of addrLines) {
      ctx.fillText(line.trim(), colMid, y);
      y += Math.round(26 * scale);
    }

    // Symmetrical dashed divider: space above line equals space below line
    const drawDashedLine = (prevFontSize: number, nextFontSize: number) => {
      const pad = Math.round(14 * scale);
      const prevBottomOffset = Math.round(prevFontSize * 0.15 * scale);
      const nextTopOffset = Math.round(nextFontSize * 0.78 * scale);

      // Advance y to the exact dashed line position
      y += prevBottomOffset + pad;

      ctx.save();
      ctx.setLineDash([Math.round(6 * scale), Math.round(4 * scale)]);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(1.5, 2 * scale);
      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(width - margin, y);
      ctx.stroke();
      ctx.restore();

      // Advance y to the next text's baseline so whitespace below line equals pad
      y += pad + nextTopOffset;
    };

    // Symmetrical dotted divider for diamond breakdown
    const drawDottedLine = (prevFontSize: number, nextFontSize: number) => {
      const pad = Math.round(10 * scale);
      const prevBottomOffset = Math.round(prevFontSize * 0.15 * scale);
      const nextTopOffset = Math.round(nextFontSize * 0.78 * scale);

      y += prevBottomOffset + pad;

      ctx.save();
      ctx.setLineDash([Math.round(2 * scale), Math.round(3 * scale)]);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(width - margin, y);
      ctx.stroke();
      ctx.restore();

      y += pad + nextTopOffset;
    };

    drawDashedLine(22, 24);

    // 2. Metadata: Est No, Date, Staff (Only labels bold, values normal)
    // Row 1: Est No
    ctx.textAlign = 'left';
    ctx.font = `bold ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText('Est No:', margin, y);
    ctx.textAlign = 'right';
    ctx.font = `normal ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText(estimateNumber || '0', width - margin, y);
    y += Math.round(28 * scale);

    // Row 2: Date
    ctx.textAlign = 'left';
    ctx.font = `bold ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText('Date:', margin, y);
    ctx.textAlign = 'right';
    ctx.font = `normal ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText(formatDisplayDateTime(new Date()), width - margin, y);
    y += Math.round(28 * scale);

    // Row 3: Staff
    ctx.textAlign = 'left';
    ctx.font = `bold ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText('Staff:', margin, y);
    ctx.textAlign = 'right';
    ctx.font = `normal ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText(staffName || 'admin', width - margin, y);

    const afterMetadataNextFs = activeRate ? 25 : (items.length === 0 ? 26 : 28);
    drawDashedLine(24, afterMetadataNextFs);

    // 3. Daily Rates (3 Columns: 24K, 22K, 18K - Labels bold, values normal)
    if (activeRate) {
      const col1 = width * 0.18;
      const col2 = width * 0.50;
      const col3 = width * 0.82;

      ctx.textAlign = 'center';
      ctx.font = `bold ${Math.round(26 * scale)}px Arial, Helvetica, sans-serif`;
      ctx.fillText('24K', col1, y);
      ctx.fillText('22K', col2, y);
      ctx.fillText('18K', col3, y);
      y += Math.round(28 * scale);

      ctx.font = `normal ${Math.round(25 * scale)}px Arial, Helvetica, sans-serif`;
      const r24 = activeRate.rate_24k ? `₹${formatWholeINR(Number(activeRate.rate_24k))}` : '-';
      const r22 = activeRate.rate_22k ? `₹${formatWholeINR(Number(activeRate.rate_22k))}` : '-';
      const r18 = activeRate.rate_18k ? `₹${formatWholeINR(Number(activeRate.rate_18k))}` : '-';
      ctx.fillText(r24, col1, y);
      ctx.fillText(r22, col2, y);
      ctx.fillText(r18, col3, y);

      const afterRatesNextFs = items.length === 0 ? 26 : 28;
      drawDashedLine(24, afterRatesNextFs);
    }

    // 4. Items List
    if (items.length === 0) {
      ctx.textAlign = 'left';
      ctx.font = `bold ${Math.round(26 * scale)}px Arial, Helvetica, sans-serif`;
      ctx.fillText('ITEM: ---', margin, y);
      y += Math.round(28 * scale);

      // GWT & NWT (Close to each other in 2 compact columns on left; price column kept clear)
      const wtCol1LabelX = margin;
      const wtCol1ValX = margin + Math.round(74 * scale);
      const wtCol2LabelX = margin + Math.round(185 * scale);
      const wtCol2ValX = wtCol2LabelX + Math.round(74 * scale);

      ctx.textAlign = 'left';
      ctx.font = `bold ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
      ctx.fillText('GWT:', wtCol1LabelX, y);
      ctx.font = `normal ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
      ctx.fillText(`${formatWeight(0)}g`, wtCol1ValX, y);

      ctx.font = `bold ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
      ctx.fillText('NWT:', wtCol2LabelX, y);
      ctx.font = `normal ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
      ctx.fillText(`${formatWeight(0)}g`, wtCol2ValX, y);
      y += Math.round(33 * scale);

      // STW & DTW (Close to each other in 2 compact columns on left)
      ctx.font = `bold ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
      ctx.fillText('STW:', wtCol1LabelX, y);
      ctx.font = `normal ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
      ctx.fillText(`${formatWeight(0)}c`, wtCol1ValX, y);

      ctx.font = `bold ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
      ctx.fillText('DTW:', wtCol2LabelX, y);
      ctx.font = `normal ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
      ctx.fillText(`${formatWeight(0)}c`, wtCol2ValX, y);

      drawDashedLine(23, 26);
    } else {
      for (let itIdx = 0; itIdx < items.length; itIdx++) {
        const it = items[itIdx];
        // Item Title with Tag Code: "DIAMOND RING (18K) - D-12"
        ctx.textAlign = 'left';
        ctx.font = `bold ${Math.round(27 * scale)}px Arial, Helvetica, sans-serif`;
        const itemTitle = `${it.item_name.toUpperCase()} (${it.purity.toUpperCase()}) - ${it.tag_code}`;
        ctx.fillText(itemTitle, margin, y);
        y += Math.round(30 * scale);

        // Weights: GWT, NWT, STW, DTW close to each other on left (price column kept completely separate)
        const wtCol1LabelX = margin;
        const wtCol1ValX = margin + Math.round(74 * scale);
        const wtCol2LabelX = margin + Math.round(185 * scale);
        const wtCol2ValX = wtCol2LabelX + Math.round(74 * scale);

        // Row 1: GWT & NWT
        ctx.textAlign = 'left';
        ctx.font = `bold ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText('GWT:', wtCol1LabelX, y);
        ctx.font = `normal ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText(`${formatWeight(it.gwt)}g`, wtCol1ValX, y);

        ctx.font = `bold ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText('NWT:', wtCol2LabelX, y);
        ctx.font = `normal ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText(`${formatWeight(it.nwt)}g`, wtCol2ValX, y);
        y += Math.round(33 * scale);

        // Row 2: STW & DTW
        ctx.font = `bold ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText('STW:', wtCol1LabelX, y);
        ctx.font = `normal ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText(`${formatWeight(it.stw)}c`, wtCol1ValX, y);

        ctx.font = `bold ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText('DTW:', wtCol2LabelX, y);
        ctx.font = `normal ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText(`${formatWeight(it.dtw)}c`, wtCol2ValX, y);
        y += Math.round(32 * scale);

        // Financials: Gold Value, Making, Other Charges (Right column separated exclusively for prices)
        ctx.textAlign = 'left';
        ctx.font = `bold ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText('Gold Value', margin, y);
        ctx.textAlign = 'right';
        ctx.font = `normal ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText(`₹${formatINR(it.metal_value)}`, width - margin, y);
        y += Math.round(28 * scale);

        ctx.textAlign = 'left';
        ctx.font = `bold ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText('Making', margin, y);
        ctx.textAlign = 'right';
        ctx.font = `normal ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
        ctx.fillText(`₹${formatINR(it.making_value)}`, width - margin, y);

        const otherVal = it.other_charges ?? it.stone_value;
        if (otherVal > 0) {
          y += Math.round(28 * scale);
          ctx.textAlign = 'left';
          ctx.font = `bold ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
          ctx.fillText('Other Charges', margin, y);
          ctx.textAlign = 'right';
          ctx.font = `normal ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
          ctx.fillText(`₹${formatINR(otherVal)}`, width - margin, y);
        }

        // Diamond breakdown: Shape, Weight, Quality, Rate, Pcs - properly spaced and centered
        if (it.diamond_attached && it.diamonds?.length > 0) {
          drawDottedLine(24, 20);

          const availW = width - margin * 2;
          // Justify space-between: Shape on far left (margin), Pcs on far right (width - margin), middle columns spaced evenly
          const dCol2Center = margin + Math.round(availW * 0.29); // Weight
          const dCol3Center = margin + Math.round(availW * 0.50); // Quality
          const dCol4Center = margin + Math.round(availW * 0.73); // Rate

          const maxW1 = Math.round(availW * 0.25);
          const maxW2 = Math.round(availW * 0.18);
          const maxW3 = Math.round(availW * 0.18);
          const maxW4 = Math.round(availW * 0.25);
          const maxW5 = Math.round(availW * 0.14);

          // Header: Shape (left), Weight (center), Quality (center), Rate (center), Pcs (right)
          ctx.font = `bold ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
          ctx.textAlign = 'left';
          ctx.fillText('Shape', margin, y, maxW1);
          ctx.textAlign = 'center';
          ctx.fillText('Weight', dCol2Center, y, maxW2);
          ctx.fillText('Quality', dCol3Center, y, maxW3);
          ctx.fillText('Rate', dCol4Center, y, maxW4);
          ctx.textAlign = 'right';
          ctx.fillText('Pcs', width - margin, y, maxW5);
          y += Math.round(28 * scale);

          // All diamond rows: Shape (left), Weight (center), Quality (center), Rate (center), Pcs (right)
          let totalDiamondVal = 0;
          ctx.font = `normal ${Math.round(23 * scale)}px Arial, Helvetica, sans-serif`;
          for (let dIdx = 0; dIdx < it.diamonds.length; dIdx++) {
            const d = it.diamonds[dIdx];
            totalDiamondVal += Number(d.value || 0);

            const shapeVal = d.shape || (d.name ? d.name.replace(/\s*diamond/i, '').trim() : 'Round');
            const qualityVal = d.quality || d.purity || '-';
            const isFlat = Number(d.flat_rate || 0) > 0;
            const rateVal = isFlat
              ? `₹${formatWholeINR(Number(d.flat_rate))}/Flat`
              : Number(d.rate_per_carat || d.rate || 0) > 0
                ? `₹${formatWholeINR(Number(d.rate_per_carat || d.rate || 0))}/P.C.`
                : '-';
            const pcsVal = String(d.pcs || 1);

            ctx.textAlign = 'left';
            ctx.fillText(shapeVal, margin, y, maxW1);
            ctx.textAlign = 'center';
            ctx.fillText(`${formatWeight(d.wt)}c`, dCol2Center, y, maxW2);
            ctx.fillText(qualityVal, dCol3Center, y, maxW3);
            ctx.fillText(rateVal, dCol4Center, y, maxW4);
            ctx.textAlign = 'right';
            ctx.fillText(pcsVal, width - margin, y, maxW5);
            y += Math.round(26 * scale);
          }

          // Distinct spacing gap above Price so it doesn't feel connected to the diamond rows above
          y += Math.round(12 * scale);

          // Separate row: Price on left, figure on right
          ctx.textAlign = 'left';
          ctx.font = `bold ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
          ctx.fillText('Price', margin, y);
          ctx.textAlign = 'right';
          ctx.font = `normal ${Math.round(24 * scale)}px Arial, Helvetica, sans-serif`;
          ctx.fillText(`₹${formatINR(totalDiamondVal)}`, width - margin, y);
        }

        const lastItemFs = (it.diamond_attached && it.diamonds?.length > 0) ? 24 : 24;
        const nextSectionFs = (itIdx < items.length - 1) ? 27 : 26;
        drawDashedLine(lastItemFs, nextSectionFs);
      }
    }

    // 5. Totals: Total & GST (3%) (Labels bold, values normal)
    ctx.textAlign = 'left';
    ctx.font = `bold ${Math.round(26 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText('Total', margin, y);
    ctx.textAlign = 'right';
    ctx.font = `normal ${Math.round(26 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText(`₹${formatWholeINR(totals.subtotal)}`, width - margin, y);
    y += Math.round(30 * scale);

    ctx.textAlign = 'left';
    ctx.font = `bold ${Math.round(26 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText('GST (3%)', margin, y);
    ctx.textAlign = 'right';
    ctx.font = `normal ${Math.round(26 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText(`₹${formatWholeINR(totals.gst)}`, width - margin, y);

    drawDashedLine(26, 34);

    // 6. GRAND TOTAL: Large, Bold
    ctx.textAlign = 'left';
    ctx.font = `bold ${Math.round(34 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText('GRAND TOTAL', margin, y);
    ctx.textAlign = 'right';
    ctx.fillText(`₹${formatWholeINR(totals.grandTotal)}`, width - margin, y);
    y += Math.round(34 * scale);

    // Words: Wrapped nicely
    ctx.textAlign = 'left';
    ctx.font = `normal ${Math.round(22 * scale)}px Arial, Helvetica, sans-serif`;
    const words = numberToIndianRupeesText(totals.grandTotal).split(' ');
    let currentLine = '';
    for (const w of words) {
      const test = currentLine ? `${currentLine} ${w}` : w;
      if (ctx.measureText(test).width <= width - margin * 2) {
        currentLine = test;
      } else {
        ctx.fillText(currentLine, margin, y);
        y += Math.round(26 * scale);
        currentLine = w;
      }
    }
    if (currentLine) {
      ctx.fillText(currentLine, margin, y);
    }

    drawDashedLine(22, 22);

    // 7. Footer
    ctx.textAlign = 'center';
    ctx.font = `bold ${Math.round(22 * scale)}px Arial, Helvetica, sans-serif`;
    ctx.fillText('** ESTIMATE SLIP **', colMid, y);
    y += Math.round(26 * scale);

    // Actual printed height is y
    const finalHeight = y;
    const imgData = ctx.getImageData(0, 0, width, finalHeight);
    const byteWidth = Math.ceil(width / 8);
    const escBytes: number[] = [];

    // ESC @ (Init)
    escBytes.push(0x1B, 0x40);

    // GS v 0 m xL xH yL yH
    escBytes.push(
      0x1D, 0x76, 0x30, 0x00,
      byteWidth % 256, Math.floor(byteWidth / 256),
      finalHeight % 256, Math.floor(finalHeight / 256)
    );

    const pxData = imgData.data;
    for (let r = 0; r < finalHeight; r++) {
      for (let cb = 0; cb < byteWidth; cb++) {
        let b = 0;
        for (let bit = 0; bit < 8; bit++) {
          const px = cb * 8 + bit;
          if (px < width) {
            const idx = (r * width + px) * 4;
            const red = pxData[idx];
            const green = pxData[idx + 1];
            const blue = pxData[idx + 2];
            const alpha = pxData[idx + 3];
            // Threshold for black ink
            if (alpha > 128 && (red * 0.299 + green * 0.587 + blue * 0.114) < 175) {
              b |= (0x80 >> bit);
            }
          }
        }
        escBytes.push(b);
      }
    }

    // Feed 3 lines & Cut
    escBytes.push(0x0A, 0x0A, 0x0A);
    escBytes.push(0x1D, 0x56, 0x42, 0x00);

    return escBytes;
  } catch (err) {
    console.error('Failed to generate raster receipt:', err);
    return null;
  }
}

  const handlePrint = async () => {
    if (items.length === 0 || isPrinting) return;
    if (!activeRate) {
      toast.error("Please enter today's metal rates before printing.");
      setIsRateModalOpen(true);
      return;
    }
    setIsPrinting(true);
    setEstimateDateStr(formatDisplayDateTime(new Date()));

    const receiptEl = receiptRef.current || document.getElementById('estimate-thermal-receipt');
    if (!receiptEl) {
      setIsPrinting(false);
      return;
    }

    // Remove any stale dynamic style from earlier versions
    document.getElementById('dynamic-thermal-page-style')?.remove();

    // Print via an isolated hidden iframe (clean, no app layout/URLs/headers)
    const oldFrame = document.getElementById('estimate-print-iframe');
    if (oldFrame) oldFrame.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'estimate-print-iframe';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      iframe.remove();
      setIsPrinting(false);
      return;
    }

    const headStyles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
      .filter((el) => el.id !== 'dynamic-thermal-page-style')
      .map((el) => el.outerHTML)
      .join('\n');

    doc.open();
    doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title></title>
  ${headStyles}
  <style>
    @page {
      size: auto;
      margin: 0;
    }
    html, body {
      width: 100% !important;
      height: auto !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
      overflow: visible !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    #estimate-thermal-receipt,
    #estimate-thermal-receipt.estimate-receipt-box {
      position: static !important;
      width: 100% !important;
      min-width: 0 !important;
      max-width: 100% !important;
      margin: 0 !important;
      padding: clamp(3mm, 3.5vw, 10mm) !important;
      font-size: clamp(10px, 2.4vw, 15px) !important;
      line-height: 1.45 !important;
      box-sizing: border-box !important;
      border: none !important;
      box-shadow: none !important;
      background: #ffffff !important;
      color: #000000 !important;
    }
    @media (min-width: 120mm) {
      #estimate-thermal-receipt,
      #estimate-thermal-receipt.estimate-receipt-box {
        zoom: 1.35;
      }
    }
  </style>
</head>
<body>
  ${receiptEl.outerHTML}
</body>
</html>`);
    doc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          iframe.remove();
        }, 1000);
        const nextNum = bumpEstimateNumber(estimateNumber);
        setEstimateNumber(nextNum);
        setIsPrinting(false);
      }
    }, 180);
  };

  const handleReset = () => {
    setDesignCode('');
    setItems([]);
    setErrorMsg(null);
    setErrorCode(null);
    setEstimateDateStr(formatDisplayDateTime(new Date()));
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const handleEstimateNumberChange = (val: string) => {
    setEstimateNumber(val);
    try {
      localStorage.setItem(ESTIMATE_DATE_KEY, getTodayDateKey());
      localStorage.setItem(ESTIMATE_SEQ_KEY, val.trim());
    } catch {}
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden lg:flex lg:flex-col w-full bg-[#FAF7F2] text-slate-900 px-4 sm:px-6 pt-2 pb-4 print:min-h-0 print:h-auto print:overflow-visible print:block print:bg-white print:p-0 print:m-0">
      {/* Flexible Print Rules: auto-adjusts to any paper size (80mm, 58mm, A5, A4, Letter) */}
      <style jsx global>{`
        .estimate-receipt-box {
          width: ${is80 ? '72mm' : '38mm'};
          min-width: ${is80 ? '72mm' : '38mm'};
          max-width: ${is80 ? '72mm' : '38mm'};
          padding: ${is80 ? '2.5mm 2mm' : '1.5mm 1mm'};
          margin: 0 auto;
        }
        @page {
          size: auto;
          margin: 0;
        }
        @media print {
          html,
          body {
            width: 100% !important;
            height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            overflow: visible !important;
          }
          * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            box-sizing: border-box !important;
          }
          body * {
            visibility: hidden !important;
          }
          #estimate-thermal-receipt,
          #estimate-thermal-receipt * {
            visibility: visible !important;
          }
          #estimate-thermal-receipt.estimate-receipt-box {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: clamp(3mm, 3.5vw, 10mm) !important;
            font-size: clamp(10px, 2.4vw, 15px) !important;
            line-height: 1.45 !important;
            box-sizing: border-box !important;
            display: block !important;
            border: none !important;
            box-shadow: none !important;
            background: #ffffff !important;
            color: #000000 !important;
          }
          @media (min-width: 120mm) {
            #estimate-thermal-receipt.estimate-receipt-box {
              zoom: 1.35;
            }
          }
        }
      `}</style>

      {/* Show Warning Banner when today's rates are not entered yet */}
      {!rateLoading && !activeRate && (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-300 rounded-xl px-3 py-1.5 shadow-2xs print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-lg bg-amber-500 text-white flex items-center justify-center font-black text-xs shrink-0">
              !
            </div>
            <p className="text-xs text-amber-950 truncate">
              <span className="font-bold">Today's Metal Rates Missing:</span>{' '}
              <span className="text-amber-900/80">Enter 24K, 22K, 18K rates to calculate estimates.</span>
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setIsRateModalOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-bold shadow-2xs transition-all cursor-pointer shrink-0"
            >
              <TrendingUp className="w-3 h-3" />
              + Enter Today's Rates
            </button>
          )}
        </div>
      )}

      {/* ── TWO-COLUMN LAYOUT: LEFT = CONTROLS & ITEMS, RIGHT = LIVE BILL PREVIEW ── */}
      <div className="w-full flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch print:block">
      {/* ── LEFT COLUMN (Controls, Shop Info, Added Items - Independently Scrollable) ── */}
      <div className="lg:col-span-8 lg:h-full lg:overflow-y-auto lg:pr-1 space-y-4 pb-4 print:hidden">

        {/* Design Code Lookup Card */}
        <form
          onSubmit={handleFormSubmit}
          className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3"
        >
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 relative">
              <label
                htmlFor="estimate-design-code"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
              >
                Design / Tag Code (Add one or multiple)
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="estimate-design-code"
                  ref={inputRef}
                  type="text"
                  autoComplete="off"
                  value={designCode}
                  onFocus={() => {
                    if (designCode.trim()) setShowSuggestions(true);
                  }}
                  onChange={(e) => {
                    const v = e.target.value;
                    setDesignCode(v);
                    setShowSuggestions(v.trim().length > 0);
                  }}
                  onKeyDown={handleInputKeyDown}
                  placeholder="Enter Tag / Design Code (Gold or Diamond)..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-200 outline-none text-sm font-semibold text-slate-900 uppercase placeholder:normal-case placeholder:font-normal"
                />
              </div>

              {/* Auto-suggestion Dropdown (Gold & Diamond) */}
              {showSuggestions && suggestions.length > 0 && (
                <div
                  ref={dropdownRef}
                  className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100"
                >
                  {suggestions.map((item, idx) => (
                    <button
                      key={`${item.kind}-${item.tag}`}
                      type="button"
                      onClick={() => handleSelectSuggestion(item)}
                      className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                        idx === activeSuggestionIdx ? 'bg-amber-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-bold text-xs text-slate-900 shrink-0">
                          {item.tag}
                        </span>
                        <span className="text-xs text-slate-600 truncate">
                          {item.item_name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.purity && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                            {item.purity}
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            item.kind === 'Diamond'
                              ? 'bg-sky-50 text-sky-700 border border-sky-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {item.kind === 'Diamond' && <Gem className="w-2.5 h-2.5" />}
                          {item.kind}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-end gap-2">
              <button
                type="submit"
                disabled={loading || !designCode.trim()}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-black disabled:bg-slate-300 disabled:text-slate-500 text-white text-sm font-bold flex items-center gap-2 transition-colors disabled:cursor-not-allowed"
              >
                {loading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                {loading ? 'Adding...' : 'Add Tag'}
              </button>

              {(designCode || items.length > 0 || errorMsg) && (
                <button
                  type="button"
                  onClick={handleReset}
                  title="Clear All"
                  className="p-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Estimate No. & Staff Who Entered */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="estimate-number-input"
                  className="block text-[11px] font-semibold text-slate-500"
                >
                  Estimate No.
                </label>
                <button
                  type="button"
                  onClick={() => {
                    handleEstimateNumberChange('0');
                    toast.success('Estimate No. reset to 0');
                  }}
                  title="Reset Estimate No. to 0"
                  className="text-[10px] text-slate-400 hover:text-amber-600 transition-colors cursor-pointer flex items-center gap-1 font-medium"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset to 0</span>
                </button>
              </div>
              <input
                id="estimate-number-input"
                type="text"
                value={estimateNumber}
                onChange={(e) => handleEstimateNumberChange(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-mono font-bold text-slate-900 focus:border-amber-500 outline-none"
              />
              <span className="text-[10px] text-slate-400 mt-0.5 block">
                Auto-increments by 1 on print • Resets to 0 daily
              </span>
            </div>

            <div>
              <label
                htmlFor="estimate-staff-input"
                className="block text-[11px] font-semibold text-slate-500 mb-1"
              >
                Staff Who Entered
              </label>
              <div className="relative">
                <User className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  id="estimate-staff-input"
                  type="text"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Staff name"
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 focus:border-amber-500 outline-none"
                />
              </div>
            </div>
          </div>

          {/* Shop Name & Address for Estimate (Saved in DB) */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2 border-t border-slate-100 items-end">
            <div className="sm:col-span-5">
              <label
                htmlFor="estimate-shop-name-input"
                className="block text-[11px] font-semibold text-slate-500 mb-1"
              >
                Shop Name (for Estimate)
              </label>
              <div className="relative">
                <Store className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  id="estimate-shop-name-input"
                  type="text"
                  value={shopName}
                  onChange={(e) => {
                    setShopName(e.target.value);
                    setShopDirty(true);
                  }}
                  placeholder="Enter Shop Name"
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 focus:border-amber-500 outline-none"
                />
              </div>
            </div>

            <div className="sm:col-span-5">
              <label
                htmlFor="estimate-shop-address-input"
                className="block text-[11px] font-semibold text-slate-500 mb-1"
              >
                Shop Address (for Estimate)
              </label>
              <div className="relative">
                <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  id="estimate-shop-address-input"
                  type="text"
                  value={shopAddress}
                  onChange={(e) => {
                    setShopAddress(e.target.value);
                    setShopDirty(true);
                  }}
                  placeholder="Enter Shop Address"
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 focus:border-amber-500 outline-none"
                />
              </div>
            </div>

            {canEdit && (
              <div className="sm:col-span-2">
                <button
                  type="button"
                  onClick={handleSaveShopDetails}
                  disabled={isSavingShop || !shopDirty}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-black disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {isSavingShop ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{isSavingShop ? 'Saving' : 'Save'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Lookup Error Display */}
          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-800">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              {errorCode === 'NO_TODAY_RATE' && canEdit && (
                <button
                  type="button"
                  onClick={() => setIsRateModalOpen(true)}
                  className="shrink-0 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold"
                >
                  Enter Rate
                </button>
              )}
            </div>
          )}
        </form>

        {/* Compact Two-Row Breakdown Cards (Zero horizontal overflow) */}
        {items.length > 0 && (
          <div className="space-y-2.5">
            {items.map((it) => {
              const itemTotal = Math.ceil(it.total);
              const itemGst = Math.ceil(itemTotal * 0.03);
              const itemGrandTotal = itemTotal + itemGst;
              return (
                <div
                  key={it.tag_code}
                  className="bg-white border border-slate-200 rounded-2xl p-3 shadow-xs space-y-2"
                >
                  {/* Row 1: Identity & Weights */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono text-xs font-bold">
                        {it.tag_code}
                      </span>
                      <span className="text-xs font-bold text-slate-900">
                        {it.item_name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                        {it.purity}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span className="font-mono text-slate-700">
                        <strong className="text-[10px] text-slate-400 mr-1">GWT</strong>
                        {formatWeight(it.gwt)}g
                      </span>
                      <span className="font-mono text-slate-700">
                        <strong className="text-[10px] text-slate-400 mr-1">NWT</strong>
                        {formatWeight(it.nwt)}g
                      </span>
                      <span className="font-mono text-slate-700">
                        <strong className="text-[10px] text-slate-400 mr-1">STW</strong>
                        {formatWeight(it.stw)}c
                      </span>
                      <span className="font-mono text-slate-700">
                        <strong className="text-[10px] text-slate-400 mr-1">DTW</strong>
                        {formatWeight(it.dtw)}c
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(it.tag_code)}
                        title="Remove"
                        className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Row 2: Price Breakdown */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-xs">
                    <div className="bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        Metal Value
                      </span>
                      <span className="font-mono font-semibold text-slate-800">
                        ₹{formatINR(it.metal_value)}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        Making
                      </span>
                      <span className="font-mono font-semibold text-slate-800">
                        ₹{formatINR(it.making_value)}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        Other Charges
                      </span>
                      <span className="font-mono font-semibold text-slate-800">
                        ₹{formatINR(it.other_charges ?? it.stone_value)}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        Diamond Val
                      </span>
                      <span className="font-mono font-semibold text-slate-800">
                        ₹{formatINR(it.diamond_value)}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        Total
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        ₹{formatWholeINR(itemTotal)}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        GST (3%)
                      </span>
                      <span className="font-mono font-semibold text-slate-800">
                        ₹{formatWholeINR(itemGst)}
                      </span>
                    </div>
                    <div className="bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      <span className="block text-[10px] font-bold uppercase text-amber-700">
                        Grand Total
                      </span>
                      <span className="font-mono font-black text-slate-900">
                        ₹{formatWholeINR(itemGrandTotal)}
                      </span>
                    </div>
                  </div>

                  {/* Row 3 (Optional): Attached Diamond Breakdown */}
                  {it.diamond_attached && it.diamonds && it.diamonds.length > 0 && (
                    <div className="bg-sky-50/60 border border-sky-200 rounded-xl px-3 py-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-sky-900 mb-1">
                        <Gem className="w-3.5 h-3.5 text-sky-600" />
                        Diamond Breakdown
                      </div>
                      <div className="grid grid-cols-6 gap-2 text-[10px] font-bold uppercase text-slate-500 border-b border-sky-200 pb-1">
                        <span>Shape</span>
                        <span>Quality</span>
                        <span className="text-center">Pcs</span>
                        <span className="text-right">WT (cts)</span>
                        <span className="text-right">Rate</span>
                        <span className="text-right">Value (₹)</span>
                      </div>
                      {it.diamonds.map((d, dIdx) => {
                        const shapeVal = d.shape || (d.name ? d.name.replace(/\s*diamond/i, '').trim() : 'Round');
                        const qualityVal = d.quality || d.purity || '-';
                        const pcsVal = d.pcs || 1;
                        const isFlat = Number(d.flat_rate || 0) > 0;
                        const rateText = isFlat
                          ? `₹${formatINR(Number(d.flat_rate))} (Flat)`
                          : `₹${formatINR(Number(d.rate_per_carat || d.rate || 0))}/ct`;

                        return (
                          <div
                            key={`${it.tag_code}-dia-${dIdx}`}
                            className="grid grid-cols-6 gap-2 text-[11px] py-1 border-b border-sky-100 last:border-b-0 font-mono text-slate-800"
                          >
                            <span className="font-sans font-semibold">{shapeVal}</span>
                            <span className="font-sans">{qualityVal}</span>
                            <span className="text-center">{pcsVal}</span>
                            <span className="text-right">{formatWeight(d.wt)}</span>
                            <span className="text-right">{rateText}</span>
                            <span className="text-right font-bold">₹{formatINR(d.value)}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── RIGHT COLUMN: SCROLLABLE SLIP + FLOATING PRINT BUTTON ── */}
      <div className="lg:col-span-4 lg:h-full lg:flex lg:flex-col lg:min-h-0 gap-3 pb-2 print:col-span-12 print:block print:h-auto print:m-0 print:p-0">
        {/* Thermal Print Preview Frame (Independently Scrollable) */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-white/70 border border-slate-200 rounded-2xl p-4 flex justify-center items-start print:bg-transparent print:border-0 print:overflow-visible print:block print:m-0 print:p-0">
          <div
            id="estimate-thermal-receipt"
            ref={receiptRef}
            className="estimate-receipt-box bg-white text-black shadow-md border border-slate-300 print:shadow-none print:border-0"
            style={{
              boxSizing: 'border-box',
              fontFamily: 'Arial, Helvetica, sans-serif',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1.25,
              color: '#000000',
              breakInside: 'avoid',
              pageBreakInside: 'avoid',
              breakAfter: 'avoid',
              pageBreakAfter: 'avoid',
            }}
          >
            {/* Store Header */}
            <div className="text-center pb-2.5 border-b border-dashed border-black">
              <div className="font-black uppercase tracking-tight" style={{ fontSize: is80 ? '16px' : '11.5px' }}>
                {(shopName || adminUser?.store_name || DEFAULT_STORE_NAME).toUpperCase()}
              </div>
              <div className="font-medium mt-0.5 break-words whitespace-pre-line" style={{ fontSize: is80 ? '11.5px' : '8.5px' }}>
                {shopAddress || DEFAULT_STORE_ADDRESS}
              </div>
            </div>

            {/* Estimate Metadata */}
            <div className="py-2.5 border-b border-dashed border-black space-y-1.5" style={{ fontSize: is80 ? '12px' : '9px' }}>
              <div className="flex justify-between gap-1">
                <span className="font-bold">Est No:</span>
                <span className="font-mono font-bold text-right break-all">
                  {estimateNumber || '0'}
                </span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="font-bold">Date:</span>
                <span className="font-mono text-right">{estimateDateStr}</span>
              </div>
              {staffName && (
                <div className="flex justify-between gap-1">
                  <span className="font-bold">Staff:</span>
                  <span className="font-semibold text-right break-all">{staffName}</span>
                </div>
              )}
            </div>

            {/* Daily Rates Row */}
            {activeRate && (
              <div className="py-2.5 border-b border-dashed border-black">
                <div className="grid grid-cols-3 text-center" style={{ fontSize: is80 ? '13px' : '10px' }}>
                  <span className="font-extrabold uppercase">24K</span>
                  <span className="font-extrabold uppercase">22K</span>
                  <span className="font-extrabold uppercase">18K</span>
                </div>
                <div className="grid grid-cols-3 text-center font-mono font-bold mt-0.5" style={{ fontSize: is80 ? '12.5px' : '9.5px' }}>
                  <span>₹{formatWholeINR(Number(activeRate.rate_24k || 0))}</span>
                  <span>₹{formatWholeINR(Number(activeRate.rate_22k || 0))}</span>
                  <span>₹{formatWholeINR(Number(activeRate.rate_18k || 0))}</span>
                </div>
              </div>
            )}

            {/* Items List */}
            {items.length === 0 ? (
              <div className="py-2.5 border-b border-dashed border-black space-y-1.5">
                <div style={{ fontSize: is80 ? '13px' : '10px' }}>
                  <span className="font-bold text-black">Item: </span>
                  <span className="font-semibold uppercase text-slate-400">---</span>
                </div>
                <table
                  className="text-left border-collapse pt-1 font-mono"
                  style={{ fontSize: is80 ? '12px' : '9px' }}
                >
                  <tbody>
                    <tr>
                      <td className="pr-6 py-1 whitespace-nowrap">
                        <span className="font-bold text-black mr-1">GWT:</span>
                        <span className="text-slate-500">{formatWeight(0)}g</span>
                      </td>
                      <td className="py-1 whitespace-nowrap">
                        <span className="font-bold text-black mr-1">NWT:</span>
                        <span className="text-slate-500">{formatWeight(0)}g</span>
                      </td>
                    </tr>
                    <tr>
                      <td className="pr-6 py-1 whitespace-nowrap">
                        <span className="font-bold text-black mr-1">STW:</span>
                        <span className="text-slate-500">{formatWeight(0)}c</span>
                      </td>
                      <td className="py-1 whitespace-nowrap">
                        <span className="font-bold text-black mr-1">DTW:</span>
                        <span className="text-slate-500">{formatWeight(0)}c</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="divide-y divide-dashed divide-black border-b border-dashed border-black">
                {items.map((it) => (
                  <div key={`slip-${it.tag_code}`} className="py-2.5 space-y-1">
                    <div style={{ fontSize: is80 ? '14px' : '10.5px' }} className="pb-0.5">
                      <span className="font-bold uppercase break-words text-black">
                        {it.item_name} ({it.purity}) - {it.tag_code}
                      </span>
                    </div>

                    <table
                      className="text-left border-collapse py-1 font-mono"
                      style={{ fontSize: is80 ? '12px' : '9px' }}
                    >
                      <tbody>
                        <tr>
                          <td className="pr-6 py-1 whitespace-nowrap">
                            <span className="font-bold text-black mr-2">GWT:</span>
                            <span className="font-medium text-black">{formatWeight(it.gwt)}g</span>
                          </td>
                          <td className="py-1 whitespace-nowrap">
                            <span className="font-bold text-black mr-2">NWT:</span>
                            <span className="font-medium text-black">{formatWeight(it.nwt)}g</span>
                          </td>
                        </tr>
                        <tr>
                          <td className="pr-6 py-1 whitespace-nowrap">
                            <span className="font-bold text-black mr-2">STW:</span>
                            <span className="font-medium text-black">{formatWeight(it.stw)}c</span>
                          </td>
                          <td className="py-1 whitespace-nowrap">
                            <span className="font-bold text-black mr-2">DTW:</span>
                            <span className="font-medium text-black">{formatWeight(it.dtw)}c</span>
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    <div className="pt-0.5 space-y-1" style={{ fontSize: is80 ? '12px' : '9px' }}>
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-black">Gold Value</span>
                        <span className="font-mono font-medium text-black">₹{formatINR(it.metal_value)}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-black">Making</span>
                        <span className="font-mono font-medium text-black">₹{formatINR(it.making_value)}</span>
                      </div>
                      {(it.other_charges ?? it.stone_value) > 0 && (
                        <div className="flex justify-between items-center">
                          <span className="font-bold text-black">Other Charges</span>
                          <span className="font-mono font-medium text-black">
                            ₹{formatINR(it.other_charges ?? it.stone_value)}
                          </span>
                        </div>
                      )}
                      {it.diamond_attached && it.diamonds?.length > 0 && (
                        <div className="pt-1.5 border-t border-dotted border-black space-y-1">
                          <table
                            className="w-full table-fixed border-collapse"
                            style={{ fontSize: is80 ? '12px' : '9px', backgroundColor: 'transparent' }}
                          >
                            <colgroup>
                              <col style={{ width: '24%' }} />
                              <col style={{ width: '18%' }} />
                              <col style={{ width: '18%' }} />
                              <col style={{ width: '26%' }} />
                              <col style={{ width: '14%' }} />
                            </colgroup>
                            <thead>
                              <tr
                                className="font-bold text-black"
                                style={{ backgroundColor: 'transparent', color: '#000000' }}
                              >
                                <th
                                  className="pb-0.5 text-left font-bold text-black truncate px-0"
                                  style={{ backgroundColor: 'transparent', color: '#000000' }}
                                >
                                  Shape
                                </th>
                                <th
                                  className="pb-0.5 text-center font-bold text-black truncate px-0.5"
                                  style={{ backgroundColor: 'transparent', color: '#000000' }}
                                >
                                  Weight
                                </th>
                                <th
                                  className="pb-0.5 text-center font-bold text-black truncate px-0.5"
                                  style={{ backgroundColor: 'transparent', color: '#000000' }}
                                >
                                  Quality
                                </th>
                                <th
                                  className="pb-0.5 text-center font-bold text-black truncate px-0.5"
                                  style={{ backgroundColor: 'transparent', color: '#000000' }}
                                >
                                  Rate
                                </th>
                                <th
                                  className="pb-0.5 text-right font-bold text-black truncate px-0"
                                  style={{ backgroundColor: 'transparent', color: '#000000' }}
                                >
                                  Pcs
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {it.diamonds.map((d, dIdx) => {
                                const shapeVal = d.shape || (d.name ? d.name.replace(/\s*diamond/i, '').trim() : 'Round');
                                const qualityVal = d.quality || d.purity || '-';
                                const isFlat = Number(d.flat_rate || 0) > 0;
                                const rateVal = isFlat
                                  ? `₹${formatWholeINR(Number(d.flat_rate))}/Flat`
                                  : Number(d.rate_per_carat || d.rate || 0) > 0
                                    ? `₹${formatWholeINR(Number(d.rate_per_carat || d.rate || 0))}/P.C.`
                                    : '-';
                                const pcsVal = String(d.pcs || 1);
                                return (
                                  <tr
                                    key={`slip-d-${dIdx}`}
                                    className="font-normal text-black"
                                    style={{ backgroundColor: 'transparent', color: '#000000' }}
                                  >
                                    <td
                                      className="py-1 text-left text-black truncate px-0"
                                      title={shapeVal}
                                      style={{ backgroundColor: 'transparent', color: '#000000' }}
                                    >
                                      {shapeVal}
                                    </td>
                                    <td
                                      className="py-1 text-center font-mono text-black truncate px-0.5"
                                      style={{ backgroundColor: 'transparent', color: '#000000' }}
                                    >
                                      {formatWeight(d.wt)}c
                                    </td>
                                    <td
                                      className="py-1 text-center text-black truncate px-0.5"
                                      title={qualityVal}
                                      style={{ backgroundColor: 'transparent', color: '#000000' }}
                                    >
                                      {qualityVal}
                                    </td>
                                    <td
                                      className="py-1 text-center font-mono text-black truncate px-0.5"
                                      title={rateVal}
                                      style={{ backgroundColor: 'transparent', color: '#000000' }}
                                    >
                                      {rateVal}
                                    </td>
                                    <td
                                      className="py-1 text-right font-mono text-black truncate px-0"
                                      style={{ backgroundColor: 'transparent', color: '#000000' }}
                                    >
                                      {pcsVal}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                          <div
                            className="flex justify-between items-center pt-2.5"
                            style={{ fontSize: is80 ? '12px' : '9px' }}
                          >
                            <span className="font-bold text-black">Price</span>
                            <span className="font-mono font-medium text-black">
                              ₹{formatINR(it.diamonds.reduce((acc, d) => acc + (Number(d.value) || 0), 0))}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Totals & Taxes */}
            <div className="py-2.5 border-b border-dashed border-black space-y-0.5" style={{ fontSize: is80 ? '12.5px' : '9.5px' }}>
              <div className="flex justify-between">
                <span className="font-semibold">Total</span>
                <span className="font-mono font-bold">₹{formatWholeINR(totals.subtotal)}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>GST (3%)</span>
                <span className="font-mono">₹{formatWholeINR(totals.gst)}</span>
              </div>
            </div>

            {/* Grand Bill Amount */}
            <div className="py-2.5 border-b border-dashed border-black">
              <div className="flex justify-between items-baseline gap-1 whitespace-nowrap" style={{ fontSize: is80 ? '15.5px' : '11.5px' }}>
                <span className="font-black uppercase">Grand Total</span>
                <span className="font-mono font-black">₹{formatWholeINR(totals.grandTotal)}</span>
              </div>
              <div className="mt-1 font-semibold leading-tight break-words" style={{ fontSize: is80 ? '11.5px' : '8.5px' }}>
                {numberToIndianRupeesText(totals.grandTotal)}
              </div>
            </div>

            {/* Footer */}
            <div className="pt-2.5 text-center font-bold uppercase tracking-wider" style={{ fontSize: is80 ? '11px' : '8px' }}>
              ** Estimate Slip **
            </div>
          </div>
        </div>

        {/* Print Button Always Floating at Bottom (Hidden in Print) */}
        <button
          type="button"
          onClick={handlePrint}
          disabled={items.length === 0 || isPrinting}
          className="shrink-0 sticky bottom-3 lg:static z-20 w-full px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:bg-slate-200 disabled:text-slate-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-md transition-colors cursor-pointer disabled:cursor-not-allowed print:hidden"
        >
          {isPrinting ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin text-slate-950" />
              <span>Printing...</span>
            </>
          ) : (
            <>
              <Printer className="w-4 h-4" />
              <span>Print Estimate</span>
            </>
          )}
        </button>
      </div>
      </div>

      {/* Rate Entry Modal */}
      <RateModal
        isOpen={isRateModalOpen}
        onClose={() => setIsRateModalOpen(false)}
        initialData={activeRate}
        onSuccess={async (savedRate: any) => {
          toast.success('Rates saved!');
          if (savedRate && (savedRate.id || savedRate.rate_24k || savedRate.rate_22k)) {
            setActiveRate(savedRate);
            try {
              localStorage.setItem('bullionkart_cached_today_rate', JSON.stringify(savedRate));
            } catch {}
          }
          await fetchActiveRate();
          window.dispatchEvent(new CustomEvent('metal-rates-updated', { detail: savedRate }));
        }}
      />
    </div>
  );
}
