'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Plus,
  Trash2,
  Gem,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  Info,
  Check,
  ChevronDown,
  ChevronUp,
  Tag,
  ShieldCheck,
  Ruler,
  Layers,
  Save,
  X,
  Copy,
  ArrowUp,
  ArrowDown,
  Globe,
  Camera,
  Package
} from 'lucide-react';
import toast from 'react-hot-toast';
import dynamic from 'next/dynamic';
import { adminFetch } from '../utils/api';
import { useConfigStore } from '@/store/configStore';
import FileUploadBox from './FileUploadBox';
import { cleanNumberInput, blockNonNumericKeys, formatNumberForInput } from '../utils/numberInput';
import { COMPONENT_CONFIGS, ComponentTypeOption } from './ProductForm';
import LoadingScreen, { CircularLoader } from './LoadingScreen';
import ConfirmModal from '@/modals/ConfirmModal';

// Lazy-load TiptapEditor for performance
const TiptapEditor = dynamic(() => import('./TiptapEditor'), {
  loading: () => (
    <div className="h-44 border border-slate-200 rounded-xl flex items-center justify-center text-slate-400 text-xs bg-slate-50/50">
      Loading rich text editor...
    </div>
  ),
  ssr: false
});

export interface DiamondStoneItem {
  id?: number;
  stone_name: string;
  purity: string;
  quantity: string | number;
  weight: string;
  weight_unit: 'cts' | 'gm';
  rate_per_carat: string;
  flat_rate: string;
  price: string;
}

export interface DiamondDetailItem {
  id?: number;
  shape: string;
  clarity?: string;
  pcs: string | number;
  weight: string;
  rate_per_carat: string;
  flat_rate: string;
  price: string;
}

export interface DiamondComponentItem {
  id?: number;
  tag: string;
  name: string;
  component_type: string;
  metal_type: string; // 'gold' | 'silver'
  purity: string; // '18K', '14K', '22K', '24K' or '925', '999'
  gross_weight: string;
  weight: string;

  // Making Charge (STRICTLY ONLY 1 ACTIVE: percent | per_gram | flat)
  making_type: 'percent' | 'per_gram' | 'flat';
  making_percent: string;
  making_per_gram: string;
  making_flat: string;
  addon_price: string;

  // Multiple HUIDs slots
  huidSlots: string[];

  // Measurements & Certification (ONLY IGI and GIA)
  certificate: string; // 'IGI' | 'GIA' | ''
  sizes: string[]; // Multiple sizes support
  height: string;
  height_unit: string;
  width: string;
  width_unit: string;
  thickness: string;
  thickness_unit: string;

  // Nested Stones & Diamonds
  stones: DiamondStoneItem[];
  diamonds: DiamondDetailItem[];
  [key: string]: any;
}

export const DIAMOND_SHAPES = [
  'Round',
  'Princess',
  'Pears',
  'Baguette',
  'Marquise',
  'Oval',
  'Emerald',
  'Heart',
  'Cushion',
  'Other'
];

export const CERTIFICATE_OPTIONS = [
  { value: '', label: 'None' },
  { value: 'IGI', label: 'IGI' },
  { value: 'GIA', label: 'GIA' }
];

// STRICTLY DIAMOND JEWELLERY ONLY for component dropdown
export const DIAMOND_COMPONENT_TYPE_OPTIONS: ComponentTypeOption[] = [
  { value: 'diamond_ring', label: 'Diamond Ring', category: 'Diamond Jewellery' },
  { value: 'diamond_earring', label: 'Diamond Earrings', category: 'Diamond Jewellery' },
  { value: 'diamond_pendant', label: 'Diamond Pendant', category: 'Diamond Jewellery' },
  { value: 'diamond_pendant_set', label: 'Diamond Pendant Set', category: 'Diamond Jewellery' },
  { value: 'diamond_necklace_set', label: 'Diamond Necklace Set', category: 'Diamond Jewellery' },
  { value: 'diamond_bracelet', label: 'Diamond Bracelet', category: 'Diamond Jewellery' },
  { value: 'diamond_bangle', label: 'Diamond Bangle', category: 'Diamond Jewellery' },
  { value: 'diamond_mangalsutra', label: 'Diamond Mangalsutra', category: 'Diamond Jewellery' },
  { value: 'diamond_mangalsutra_locket', label: 'Diamond Mangalsutra Locket', category: 'Diamond Jewellery' },
  { value: 'diamond_locket', label: 'Diamond Locket', category: 'Diamond Jewellery' },
  { value: 'diamond_nose_pin', label: 'Diamond Nose Pin', category: 'Diamond Jewellery' },
  { value: 'diamond_other', label: 'Other Diamond Piece', category: 'Diamond Jewellery' }
];

interface DiamondProductFormProps {
  productId?: string | number | null;
  initialData?: any;
  viewMode?: boolean;
}

export default function DiamondProductForm({
  productId = null,
  initialData = null,
  viewMode = false
}: DiamondProductFormProps) {
  const router = useRouter();
  const apiBaseUrl = useConfigStore(state => state.apiBaseUrl);
  const API_BASE_URL = `${apiBaseUrl}/admin_panel`;

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingProduct, setIsLoadingProduct] = useState(Boolean(productId && !initialData));

  // Tab & Push to Website Toggle State
  const [activeFormTab, setActiveFormTab] = useState<'add_product' | 'push_website'>('add_product');
  const [isOnWebsite, setIsOnWebsite] = useState(false);
  const [isPushingWebsite, setIsPushingWebsite] = useState(false);
  const [isRemovingFromWebsite, setIsRemovingFromWebsite] = useState(false);
  const [isConfirmRemoveOpen, setIsConfirmRemoveOpen] = useState(false);

  // Product Level Info
  const [tag, setTag] = useState('');
  const [tagError, setTagError] = useState('');
  const [isTagChecking, setIsTagChecking] = useState(false);
  const [tagStatus, setTagStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [vendorCode, setVendorCode] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [title, setTitle] = useState('');
  const [sku, setSku] = useState('');
  const [slug, setSlug] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCollections, setSelectedCollections] = useState<number[]>([]);
  const [availableCollections, setAvailableCollections] = useState<any[]>([]);

  // Direct Collection Quick-Creation States
  const [isAddingCollection, setIsAddingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [isCreatingCollection, setIsCreatingCollection] = useState(false);

  // Checked in Stock (Only used when editing existing product)
  const [isChecked, setIsChecked] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  // Photos (Moved to Push to Website tab with 3 states matching ProductForm)
  const [imageStatus, setImageStatus] = useState<'not_taken' | 'taken_not_uploaded' | 'uploaded'>('not_taken');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [initialImages, setInitialImages] = useState<string[]>([]);
  const [primaryIndex, setPrimaryIndex] = useState<number | null>(0);

  // Custom Size Input per component
  const [customSizeInputs, setCustomSizeInputs] = useState<Record<number, string>>({});

  // Active Type Dropdown state per component
  const [activeTypeDropdownIndex, setActiveTypeDropdownIndex] = useState<number | null>(null);
  const [typeSearchTerm, setTypeSearchTerm] = useState('');
  const typeComboboxRef = useRef<HTMLDivElement>(null);

  // HUID Slot uniqueness validation state: Record<compIdx, Record<slotIdx, { status: string, error: string }>>
  const [huidStatuses, setHuidStatuses] = useState<Record<number, Record<number, { status: string; error: string }>>>({});

  // Component Pieces (Default to Diamond Ring)
  const [components, setComponents] = useState<DiamondComponentItem[]>([
    {
      tag: '',
      name: 'Diamond Ring',
      component_type: 'diamond_ring',
      metal_type: 'gold',
      purity: '18K',
      gross_weight: '',
      weight: '',
      making_type: 'percent',
      making_percent: '',
      making_per_gram: '',
      making_flat: '',
      addon_price: '0.00',
      huidSlots: [''],
      certificate: 'IGI',
      sizes: [],
      height: '',
      height_unit: 'mm',
      width: '',
      width_unit: 'mm',
      thickness: '',
      thickness_unit: 'mm',
      stones: [],
      diamonds: [
        {
          shape: 'Round',
          clarity: 'VVS-EF',
          pcs: '1',
          weight: '',
          rate_per_carat: '',
          flat_rate: '',
          price: '0.00'
        }
      ]
    }
  ]);

  // Dynamic stone & diamond suggestions fetched from database
  const [stoneSuggestions, setStoneSuggestions] = useState<{
    stone_names: string[];
    purities: string[];
    diamond_qualities: string[];
  }>({
    stone_names: [],
    purities: [],
    diamond_qualities: []
  });

  const [customDiamondQualityIndex, setCustomDiamondQualityIndex] = useState<{ compIdx: number; dIdx: number } | null>(null);
  const [inlineCustomDiamondQuality, setInlineCustomDiamondQuality] = useState('');

  const [customStoneQualityIndex, setCustomStoneQualityIndex] = useState<{ compIdx: number; sIdx: number } | null>(null);
  const [inlineCustomStoneQuality, setInlineCustomStoneQuality] = useState('');

  useEffect(() => {
    const loadStoneSuggestions = async () => {
      try {
        const res = await adminFetch(`${apiBaseUrl}/products/stone-suggestions/`);
        if (res.ok) {
          const data = await res.json();
          if (data) {
            setStoneSuggestions({
              stone_names: data.stone_names || [],
              purities: data.purities || [],
              diamond_qualities: data.diamond_qualities || []
            });
          }
        }
      } catch (e) {}
    };
    loadStoneSuggestions();
  }, [apiBaseUrl]);

  const availableDiamondQualities = useMemo(() => {
    const fromApi = stoneSuggestions.diamond_qualities || [];
    if (fromApi.length > 0) {
      return Array.from(new Set(fromApi.map((s: string) => String(s).trim()).filter(Boolean)));
    }
    return [];
  }, [stoneSuggestions.diamond_qualities]);

  const availableStoneQualities = useMemo(() => {
    const fromApi = stoneSuggestions.purities || [];
    if (fromApi.length > 0) {
      return Array.from(new Set(fromApi.map((s: string) => String(s).trim()).filter(Boolean)));
    }
    return [];
  }, [stoneSuggestions.purities]);

  const suggestedStoneNames = useMemo(() => {
    const fromApi = stoneSuggestions.stone_names || [];
    const defaults = [
      'Natural Diamond', 'Lab Grown Diamond', 'Moissanite', 'Emerald',
      'Ruby', 'Blue Sapphire', 'Yellow Sapphire', 'Polki', 'Pearl',
      'Cubic Zirconia (CZ)', 'Navratna', 'Topaz', 'Amethyst'
    ];
    return Array.from(new Set([...fromApi, ...defaults]));
  }, [stoneSuggestions.stone_names]);

  // Check whether Product Tag Code and/or Piece Tag Codes are entered
  const cleanTagStr = tag.trim().toUpperCase();
  const hasProductTag = Boolean(cleanTagStr && cleanTagStr !== 'D' && cleanTagStr !== 'D-');
  const hasPieceTags = components.some(c => {
    const t = (c.tag || '').trim().toUpperCase();
    return Boolean(t && t !== 'D' && t !== 'D-');
  });
  const hasBothTags = hasProductTag && hasPieceTags;
  const effectiveTagStatus: 'idle' | 'checking' | 'available' | 'taken' = hasBothTags ? 'taken' : tagStatus;
  const effectiveTagError: string = hasBothTags
    ? 'Cannot enter both Product Tag Code and Piece Tag Code. Please enter only one.'
    : tagError;

  // Close type dropdown on click outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (typeComboboxRef.current && !typeComboboxRef.current.contains(e.target as Node)) {
        setActiveTypeDropdownIndex(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Fetch Collections
  useEffect(() => {
    const fetchCollections = async () => {
      try {
        const res = await adminFetch(`${API_BASE_URL}/collections/`);
        if (res.ok) {
          const data = await res.json();
          const list = Array.isArray(data) ? data : data.results || [];
          setAvailableCollections(list);
        }
      } catch (err) {
        console.error('Error fetching collections:', err);
      }
    };
    fetchCollections();
  }, [API_BASE_URL]);

  const handleQuickCreateCollection = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newCollectionName.trim();
    if (!trimmed) {
      toast.error('Collection name cannot be empty');
      return;
    }
    if (viewMode) {
      toast.error('Permission denied: View only mode');
      return;
    }
    setIsCreatingCollection(true);
    try {
      const generatedSlug = trimmed
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '') || `col-${Date.now()}`;

      const res = await adminFetch(`${API_BASE_URL}/collections/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: trimmed,
          slug: generatedSlug,
        })
      });

      const jsonRes = await res.json();
      const createdCol = jsonRes.data || jsonRes;
      if (res.ok && createdCol?.id) {
        toast.success(`Collection "${createdCol.name}" created and added!`);
        setAvailableCollections(prev => [...prev, createdCol]);
        setSelectedCollections(prev => [...prev, createdCol.id]);
        setNewCollectionName('');
        setIsAddingCollection(false);
      } else {
        toast.error(jsonRes.message || jsonRes.error || 'Failed to create collection');
      }
    } catch (err: any) {
      toast.error(`Error: ${err.message}`);
    } finally {
      setIsCreatingCollection(false);
    }
  };

  // Fetch Next Tag on New Product
  useEffect(() => {
    if (!productId && !initialData) {
      const fetchNextTag = async () => {
        try {
          const res = await adminFetch(`${API_BASE_URL}/diamond-products/next-tag/`);
          if (res.ok) {
            const data = await res.json();
            if (data.next_tag) setTag(data.next_tag);
          }
        } catch (err) {
          console.error(err);
        }
      };
      fetchNextTag();
    }
  }, [productId, initialData, API_BASE_URL]);

  // Populate Existing Data if Editing
  useEffect(() => {
    if (initialData) {
      populateFormData(initialData);
    } else if (productId) {
      const loadProduct = async () => {
        setIsLoadingProduct(true);
        try {
          const res = await adminFetch(`${API_BASE_URL}/diamond-products/${productId}/`);
          if (res.ok) {
            const data = await res.json();
            const prod = data.data || data;
            populateFormData(prod);
          } else {
            toast.error('Failed to load diamond product');
          }
        } catch (err: any) {
          toast.error(`Error loading product: ${err.message}`);
        } finally {
          setIsLoadingProduct(false);
        }
      };
      loadProduct();
    }
  }, [productId, initialData, API_BASE_URL]);

  const populateFormData = (prod: any) => {
    const loadedComps = Array.isArray(prod.components) ? prod.components : [];
    const hasDistinctPieceTags = loadedComps.some((c: any) => c.tag && c.tag.trim());
    if (hasDistinctPieceTags && loadedComps.length > 0 && prod.tag === loadedComps[0]?.tag) {
      setTag('');
    } else {
      setTag(prod.tag || '');
    }
    setVendorCode(prod.vendor_code || '');
    setQuantity(String(prod.quantity || 1));
    setTitle(prod.title || '');
    setIsChecked(Boolean(prod.is_checked));
    setCheckedAt(prod.checked_at || null);
    setIsOnWebsite(Boolean(prod.is_on_website));
    setSku(prod.sku || '');
    setSlug(prod.slug || '');
    setShortDescription(prod.short_description || '');
    setDescription(prod.description || '');
    const hasAnyImgs = (Array.isArray(prod.images) && prod.images.length > 0) || Boolean(prod.primary_image_url);
    setImageStatus(
      hasAnyImgs
        ? 'uploaded'
        : (prod.image_status === 'taken_not_uploaded' || prod.image_status === 'taken' ? 'taken_not_uploaded' : 'not_taken')
    );

    if (Array.isArray(prod.collections)) {
      setSelectedCollections(prod.collections.map((c: any) => (typeof c === 'object' ? c.id : c)));
    }

    if (Array.isArray(prod.images)) {
      setInitialImages(prod.images);
      if (prod.primary_image_url) {
        const pIdx = prod.images.indexOf(prod.primary_image_url);
        setPrimaryIndex(pIdx >= 0 ? pIdx : 0);
      }
    }

    if (Array.isArray(prod.components) && prod.components.length > 0) {
      setComponents(
        prod.components.map((c: any) => {
          const rawHuids = c.huid ? String(c.huid).split(',').map(s => s.trim().toUpperCase()).filter(Boolean) : [''];
          let compType = c.component_type || 'diamond_ring';
          if (!compType.startsWith('diamond_') && compType !== 'other') {
            compType = `diamond_${compType}`;
          }

          let compSizes: string[] = [];
          if (Array.isArray(c.sizes)) {
            compSizes = c.sizes;
          } else if (c.size) {
            compSizes = String(c.size).split(',').map(s => s.trim()).filter(Boolean);
          }

          return {
            id: c.id,
            tag: c.tag || '',
            name: c.name || 'Diamond Ring',
            component_type: compType,
            metal_type: c.metal_type === 'silver' ? 'silver' : 'gold',
            purity: c.purity || (c.metal_type === 'silver' ? '925' : '18K'),
            gross_weight: c.gross_weight ? String(c.gross_weight) : '',
            weight: c.weight ? String(c.weight) : '',
            making_type: c.making_type || (c.making_percent ? 'percent' : c.making_per_gram ? 'per_gram' : 'flat'),
            making_percent: c.making_percent ? String(c.making_percent) : '',
            making_per_gram: c.making_per_gram ? String(c.making_per_gram) : '',
            making_flat: c.making_flat ? String(c.making_flat) : '',
            addon_price: c.addon_price ? String(c.addon_price) : '0.00',
            huidSlots: rawHuids.length > 0 ? rawHuids : [''],
            certificate: c.certificate || 'IGI',
            sizes: compSizes,
            height: c.height ? String(c.height) : '',
            height_unit: c.height_unit || 'mm',
            width: c.width ? String(c.width) : '',
            width_unit: c.width_unit || 'mm',
            thickness: c.thickness ? String(c.thickness) : '',
            thickness_unit: c.thickness_unit || 'mm',
            stones: Array.isArray(c.stones)
              ? c.stones.map((s: any) => ({
                  id: s.id,
                  stone_name: s.stone_name || 'Stone',
                  purity: s.purity || '',
                  quantity: s.quantity || 1,
                  weight: s.weight ? String(s.weight) : '',
                  weight_unit: s.weight_unit || 'cts',
                  rate_per_carat: s.rate_per_carat ? String(s.rate_per_carat) : '',
                  flat_rate: s.flat_rate ? String(s.flat_rate) : '',
                  price: s.price ? String(s.price) : '0.00'
                }))
              : [],
            diamonds: Array.isArray(c.diamonds)
              ? c.diamonds.map((d: any) => ({
                  id: d.id,
                  shape: d.shape || 'Round',
                  clarity: d.clarity || d.quality || '',
                  pcs: d.pcs || 1,
                  weight: d.weight ? String(d.weight) : '',
                  rate_per_carat: d.rate_per_carat ? String(d.rate_per_carat) : '',
                  flat_rate: d.flat_rate ? String(d.flat_rate) : '',
                  price: d.price ? String(d.price) : '0.00'
                }))
              : [],
            is_billed: Boolean(c.is_billed),
            bill_number: c.bill_number ? String(c.bill_number) : '',
            billed_at: c.billed_at || ''
          };
        })
      );
    }
  };

  // Diamond tag format validation helpers
  const DIAMOND_TAG_REGEX = /^D-?\d+([A-Za-z]|-\d+)?$/i;
  const normalizeDiamondTagInput = (rawVal: string): string => {
    if (!rawVal) return '';
    const upper = rawVal.toUpperCase();
    if (upper === 'D' || upper === 'D-') return 'D-';
    if (/^\d/.test(upper)) return `D-${upper}`;
    if (/^D\d/.test(upper)) return `D-${upper.slice(1)}`;
    if (upper.startsWith('D-')) return upper;
    if (upper.startsWith('D') && upper.length > 1) return `D-${upper.slice(1)}`;
    return `D-${upper}`;
  };
  const isCompleteDiamondTag = (val: string): boolean => {
    const clean = (val || '').trim().toUpperCase();
    if (!clean || clean === 'D' || clean === 'D-') return false;
    return DIAMOND_TAG_REGEX.test(clean);
  };

  const checkTagUniqueness = async (val: string) => {
    const clean = val.trim();
    if (!clean || clean === 'D' || clean === 'D-') {
      setTagStatus('idle');
      setTagError('');
      return;
    }
    if (!isCompleteDiamondTag(clean)) {
      setTagStatus('taken');
      setTagError('Invalid format. Diamond tag code must start with D followed by numbers (e.g. D-101, D-101A, D-101-1).');
      return;
    }
    setIsTagChecking(true);
    setTagStatus('checking');
    try {
      const url = `${API_BASE_URL}/diamond-products/check-tag/?tag=${encodeURIComponent(clean)}${
        productId ? `&exclude_id=${productId}` : ''
      }`;
      const res = await adminFetch(url);
      if (res.ok) {
        const data = await res.json();
        const exists = Boolean(data.exists);
        const valid = data.valid !== undefined ? Boolean(data.valid) : true;
        if (exists || !valid) {
          setTagStatus('taken');
          setTagError(data.message || 'Tag code is duplicate or invalid');
        } else {
          setTagStatus('available');
          setTagError('');
        }
      } else {
        setTagStatus('idle');
      }
    } catch (err) {
      console.error(err);
      setTagStatus('idle');
    } finally {
      setIsTagChecking(false);
    }
  };

  // Live tag code check when typed (debounce on typing pause)
  useEffect(() => {
    const clean = tag.trim();
    if (!clean || clean === 'D' || clean === 'D-') {
      setTagStatus('idle');
      setTagError('');
      return;
    }
    setIsTagChecking(true);
    setTagStatus('checking');
    const timer = setTimeout(() => {
      checkTagUniqueness(clean);
    }, 400);

    return () => clearTimeout(timer);
  }, [tag, API_BASE_URL, productId]);

  // Check Single HUID Uniqueness across all items
  const checkHuidSlotUniqueness = async (compIdx: number, slotIdx: number, val: string) => {
    const clean = val.trim().toUpperCase();
    if (!clean) {
      setHuidStatuses(prev => ({
        ...prev,
        [compIdx]: {
          ...(prev[compIdx] || {}),
          [slotIdx]: { status: 'idle', error: '' }
        }
      }));
      return;
    }

    // Check duplicate within other slots of current form
    let duplicateInForm = false;
    components.forEach((c, cI) => {
      c.huidSlots.forEach((slot, sI) => {
        if ((cI !== compIdx || sI !== slotIdx) && slot.trim().toUpperCase() === clean) {
          duplicateInForm = true;
        }
      });
    });

    if (duplicateInForm) {
      setHuidStatuses(prev => ({
        ...prev,
        [compIdx]: {
          ...(prev[compIdx] || {}),
          [slotIdx]: { status: 'taken', error: 'Duplicate HUID within this product' }
        }
      }));
      return;
    }

    setHuidStatuses(prev => ({
      ...prev,
      [compIdx]: {
        ...(prev[compIdx] || {}),
        [slotIdx]: { status: 'checking', error: '' }
      }
    }));

    try {
      const url = `${API_BASE_URL}/diamond-products/check-huid/?huid=${encodeURIComponent(clean)}${
        productId ? `&exclude_product_id=${productId}` : ''
      }`;
      const res = await adminFetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.exists) {
          setHuidStatuses(prev => ({
            ...prev,
            [compIdx]: {
              ...(prev[compIdx] || {}),
              [slotIdx]: { status: 'taken', error: data.message || 'HUID already in use' }
            }
          }));
        } else {
          setHuidStatuses(prev => ({
            ...prev,
            [compIdx]: {
              ...(prev[compIdx] || {}),
              [slotIdx]: { status: 'available', error: '' }
            }
          }));
        }
      }
    } catch (err) {
      setHuidStatuses(prev => ({
        ...prev,
        [compIdx]: {
          ...(prev[compIdx] || {}),
          [slotIdx]: { status: 'idle', error: '' }
        }
      }));
    }
  };

  // Update Component Item
  const updateComponent = (index: number, field: string, value: any) => {
    setComponents(prev => {
      const updated = [...prev];
      const comp = { ...updated[index], [field]: value };

      // Recalculate Making Charge if relevant fields changed
      if (['making_type', 'making_percent', 'making_per_gram', 'making_flat', 'weight'].includes(field)) {
        const netW = parseFloat(field === 'weight' ? value : comp.weight) || 0;
        const mType = field === 'making_type' ? value : comp.making_type;
        const mPercent = parseFloat(field === 'making_percent' ? value : comp.making_percent) || 0;
        const mPerGram = parseFloat(field === 'making_per_gram' ? value : comp.making_per_gram) || 0;
        const mFlat = parseFloat(field === 'making_flat' ? value : comp.making_flat) || 0;

        let totalAddon = 0;
        if (mType === 'flat') {
          totalAddon = mFlat;
        } else if (mType === 'per_gram') {
          totalAddon = mPerGram * netW;
        } else if (mType === 'percent') {
          totalAddon = (mPercent / 100) * (netW * 7000);
        }
        comp.addon_price = totalAddon.toFixed(2);
      }

      updated[index] = comp;
      return updated;
    });
  };

  // Add & Remove HUID Slots
  const addHuidSlot = (compIdx: number) => {
    setComponents(prev => {
      const updated = [...prev];
      updated[compIdx] = {
        ...updated[compIdx],
        huidSlots: [...updated[compIdx].huidSlots, '']
      };
      return updated;
    });
  };

  const removeHuidSlot = (compIdx: number, slotIdx: number) => {
    setComponents(prev => {
      const updated = [...prev];
      const slots = updated[compIdx].huidSlots.filter((_, idx) => idx !== slotIdx);
      updated[compIdx] = {
        ...updated[compIdx],
        huidSlots: slots.length > 0 ? slots : ['']
      };
      return updated;
    });
  };

  const updateHuidSlot = (compIdx: number, slotIdx: number, val: string) => {
    const clean = val.toUpperCase();
    setComponents(prev => {
      const updated = [...prev];
      const slots = [...updated[compIdx].huidSlots];
      slots[slotIdx] = clean;
      updated[compIdx] = {
        ...updated[compIdx],
        huidSlots: slots
      };
      return updated;
    });
  };

  // Multiple Sizes Support per component
  const addSizeToComponent = (compIdx: number, sizeVal: string) => {
    const clean = sizeVal.trim();
    if (!clean) return;
    setComponents(prev => {
      const updated = [...prev];
      const cur = updated[compIdx].sizes || [];
      if (!cur.includes(clean)) {
        updated[compIdx] = {
          ...updated[compIdx],
          sizes: [...cur, clean]
        };
      }
      return updated;
    });
  };

  const removeSizeFromComponent = (compIdx: number, sizeIdx: number) => {
    setComponents(prev => {
      const updated = [...prev];
      const cur = updated[compIdx].sizes || [];
      updated[compIdx] = {
        ...updated[compIdx],
        sizes: cur.filter((_, i) => i !== sizeIdx)
      };
      return updated;
    });
  };

  // Add Component Piece
  const addComponent = () => {
    setComponents(prev => [
      ...prev,
      {
        tag: '',
        name: 'Diamond Ring',
        component_type: 'diamond_ring',
        metal_type: 'gold',
        purity: '18K',
        gross_weight: '',
        weight: '',
        making_type: 'percent',
        making_percent: '',
        making_per_gram: '',
        making_flat: '',
        addon_price: '0.00',
        huidSlots: [''],
        certificate: 'IGI',
        sizes: [],
        height: '',
        height_unit: 'mm',
        width: '',
        width_unit: 'mm',
        thickness: '',
        thickness_unit: 'mm',
        stones: [],
        diamonds: [
          {
            shape: 'Round',
            pcs: '1',
            weight: '',
            rate_per_carat: '',
            flat_rate: '',
            price: '0.00'
          }
        ]
      }
    ]);
  };

  const removeComponent = (index: number) => {
    if (components.length <= 1) {
      toast.error('At least one component piece is required');
      return;
    }
    setComponents(prev => prev.filter((_, i) => i !== index));
  };

  const duplicateComponent = (index: number) => {
    const target = components[index];
    const cloned: DiamondComponentItem = {
      ...JSON.parse(JSON.stringify(target)),
      id: undefined,
      tag: '',
      huidSlots: [''],
      sizes: [...(target.sizes || [])],
      stones: target.stones.map(s => ({ ...s, id: undefined })),
      diamonds: target.diamonds.map(d => ({ ...d, id: undefined })),
      is_billed: false,
      bill_number: '',
      billed_at: ''
    };
    setComponents(prev => [...prev.slice(0, index + 1), cloned, ...prev.slice(index + 1)]);
    toast.success('Piece duplicated');
  };

  const moveComponent = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= components.length) return;
    setComponents(prev => {
      const updated = [...prev];
      const temp = updated[index];
      updated[index] = updated[targetIndex];
      updated[targetIndex] = temp;
      return updated;
    });
  };

  // Nested Stones Management (Matching Products fields)
  const addStoneToComponent = (compIdx: number) => {
    setComponents(prev => {
      const updated = [...prev];
      updated[compIdx] = {
        ...updated[compIdx],
        stones: [
          ...updated[compIdx].stones,
          {
            stone_name: 'Colored Stone',
            purity: '',
            quantity: 1,
            weight: '',
            weight_unit: 'cts',
            rate_per_carat: '',
            flat_rate: '',
            price: '0.00'
          }
        ]
      };
      return updated;
    });
  };

  const updateStoneInComponent = (compIdx: number, stoneIdx: number, field: string, val: any) => {
    setComponents(prev => {
      const updated = [...prev];
      const stones = [...updated[compIdx].stones];
      const st = { ...stones[stoneIdx], [field]: val };

      if (['weight', 'rate_per_carat', 'flat_rate', 'quantity'].includes(field)) {
        const wt = parseFloat(field === 'weight' ? val : st.weight) || 0;
        const rate = parseFloat(field === 'rate_per_carat' ? val : st.rate_per_carat) || 0;
        const flat = parseFloat(field === 'flat_rate' ? val : st.flat_rate) || 0;
        if (flat > 0) {
          st.price = flat.toFixed(2);
        } else if (rate > 0 && wt > 0) {
          st.price = (rate * wt).toFixed(2);
        }
      }

      stones[stoneIdx] = st;
      updated[compIdx] = { ...updated[compIdx], stones };
      return updated;
    });
  };

  const removeStoneFromComponent = (compIdx: number, stoneIdx: number) => {
    setComponents(prev => {
      const updated = [...prev];
      updated[compIdx] = {
        ...updated[compIdx],
        stones: updated[compIdx].stones.filter((_, idx) => idx !== stoneIdx)
      };
      return updated;
    });
  };

  // Nested Diamonds Management (NO color, NO clarity — strictly shape, pcs, weight, rate, flat rate)
  const addDiamondToComponent = (compIdx: number) => {
    setComponents(prev => {
      const updated = [...prev];
      updated[compIdx] = {
        ...updated[compIdx],
        diamonds: [
          ...updated[compIdx].diamonds,
          {
            shape: 'Round',
            clarity: 'VVS-EF',
            pcs: '1',
            weight: '',
            rate_per_carat: '',
            flat_rate: '',
            price: '0.00'
          }
        ]
      };
      return updated;
    });
  };

  const updateDiamondInComponent = (compIdx: number, dIdx: number, field: string, val: any) => {
    setComponents(prev => {
      const updated = [...prev];
      const diamonds = [...updated[compIdx].diamonds];
      const d = { ...diamonds[dIdx], [field]: val };

      if (['weight', 'rate_per_carat', 'flat_rate', 'pcs'].includes(field)) {
        const wt = parseFloat(field === 'weight' ? val : d.weight) || 0;
        const rate = parseFloat(field === 'rate_per_carat' ? val : d.rate_per_carat) || 0;
        const flat = parseFloat(field === 'flat_rate' ? val : d.flat_rate) || 0;
        if (flat > 0) {
          d.price = flat.toFixed(2);
        } else if (rate > 0 && wt > 0) {
          d.price = (rate * wt).toFixed(2);
        }
      }

      diamonds[dIdx] = d;
      updated[compIdx] = { ...updated[compIdx], diamonds };
      return updated;
    });
  };

  const removeDiamondFromComponent = (compIdx: number, dIdx: number) => {
    setComponents(prev => {
      const updated = [...prev];
      updated[compIdx] = {
        ...updated[compIdx],
        diamonds: updated[compIdx].diamonds.filter((_, idx) => idx !== dIdx)
      };
      return updated;
    });
  };

  // Website Push & Remove Handlers
  const executePushToWebsite = async (id: number | string) => {
    setIsPushingWebsite(true);
    try {
      const res = await adminFetch(`${API_BASE_URL}/diamond-products/${id}/push-website/`, {
        method: 'POST'
      });
      const result = await res.json();
      if (result.success || res.ok) {
        toast.success(result.message || 'Diamond published to website storefront!');
        setIsOnWebsite(true);
      } else {
        toast.error(result.message || result.error || 'Failed to push to website');
      }
    } catch (err: any) {
      toast.error(`Error syncing to website: ${err.message}`);
    } finally {
      setIsPushingWebsite(false);
    }
  };

  const executeRemoveFromWebsite = async () => {
    if (!productId) {
      setIsOnWebsite(false);
      setIsConfirmRemoveOpen(false);
      return;
    }
    setIsRemovingFromWebsite(true);
    try {
      const res = await adminFetch(`${API_BASE_URL}/diamond-products/${productId}/remove-website/`, {
        method: 'POST'
      });
      const result = await res.json();
      if (result.success || res.ok) {
        toast.success(result.message || 'Diamond unpublished from website');
        setIsOnWebsite(false);
      } else {
        toast.error(result.message || result.error || 'Failed to remove from website');
      }
    } catch (err: any) {
      toast.error(`Error removing from website: ${err.message}`);
    } finally {
      setIsRemovingFromWebsite(false);
      setIsConfirmRemoveOpen(false);
    }
  };

  // Piece Tag Change Handler with D- prefix
  const handlePieceTagChange = (compIdx: number, rawVal: string) => {
    if (!rawVal || !rawVal.trim()) {
      updateComponent(compIdx, 'tag', '');
      setPieceTagStatuses(prev => ({ ...prev, [compIdx]: { status: 'idle', error: '' } }));
      return;
    }
    const val = normalizeDiamondTagInput(rawVal);
    updateComponent(compIdx, 'tag', val);
  };

  // Piece tag validation state per component index
  const [pieceTagStatuses, setPieceTagStatuses] = useState<Record<number, { status: 'idle' | 'checking' | 'available' | 'taken'; error: string }>>({});

  const checkPieceTagUniqueness = async (compIdx: number, val: string) => {
    const clean = val.trim();
    if (!clean || clean === 'D' || clean === 'D-') {
      setPieceTagStatuses(prev => ({ ...prev, [compIdx]: { status: 'idle', error: '' } }));
      return;
    }

    if (!isCompleteDiamondTag(clean)) {
      setPieceTagStatuses(prev => ({
        ...prev,
        [compIdx]: {
          status: 'taken',
          error: 'Diamond tag code must start with D followed by numbers (e.g. D-101, D-101A, D-101-1).'
        }
      }));
      return;
    }

    // Check sibling duplicate in current product
    const otherPieceTags = components
      .filter((_, i) => i !== compIdx)
      .map(c => (c.tag || '').trim().toUpperCase())
      .filter(Boolean);

    if (otherPieceTags.includes(clean.toUpperCase())) {
      setPieceTagStatuses(prev => ({
        ...prev,
        [compIdx]: { status: 'taken', error: `Duplicate: Piece tag '${clean}' already used in another piece` }
      }));
      return;
    }

    setPieceTagStatuses(prev => ({ ...prev, [compIdx]: { status: 'checking', error: '' } }));
    try {
      const url = `${API_BASE_URL}/diamond-products/check-tag/?tag=${encodeURIComponent(clean)}${
        productId ? `&exclude_id=${productId}` : ''
      }`;
      const res = await adminFetch(url);
      if (res.ok) {
        const data = await res.json();
        const exists = Boolean(data.exists);
        const valid = data.valid !== undefined ? Boolean(data.valid) : true;
        if (exists || !valid) {
          setPieceTagStatuses(prev => ({
            ...prev,
            [compIdx]: { status: 'taken', error: data.message || `Tag code '${clean}' is not valid or already in use` }
          }));
        } else {
          setPieceTagStatuses(prev => ({
            ...prev,
            [compIdx]: { status: 'available', error: '' }
          }));
        }
      } else {
        setPieceTagStatuses(prev => ({ ...prev, [compIdx]: { status: 'idle', error: '' } }));
      }
    } catch (_) {
      setPieceTagStatuses(prev => ({ ...prev, [compIdx]: { status: 'idle', error: '' } }));
    }
  };

  // Live piece tag checking with debounce
  useEffect(() => {
    const timers = components.map((c, idx) => {
      const clean = (c.tag || '').trim();
      if (!clean || clean === 'D' || clean === 'D-') {
        setPieceTagStatuses(prev => ({ ...prev, [idx]: { status: 'idle', error: '' } }));
        return null;
      }
      return setTimeout(() => {
        checkPieceTagUniqueness(idx, clean);
      }, 400);
    });

    return () => {
      timers.forEach(t => t && clearTimeout(t));
    };
  }, [components.map(c => c.tag).join(','), API_BASE_URL, productId]);
  const formatCleanErrorMessage = (err: any): string => {
    if (!err) return 'Save failed';
    const raw = typeof err === 'string' ? err : (err.error || err.detail || err.message || JSON.stringify(err));
    const str = String(raw).toLowerCase();

    if (str.includes('huid') && (str.includes('duplicate') || str.includes('exist') || str.includes('unique') || str.includes('already') || str.includes('assigned'))) {
      if (typeof err === 'object' && err.huid) {
        return Array.isArray(err.huid) ? err.huid.join(', ') : String(err.huid);
      }
      return typeof err === 'string' ? err : 'HUID is duplicate. Each piece must have a unique HUID.';
    }
    if (str.includes('tag') && (str.includes('duplicate') || str.includes('exist') || str.includes('unique'))) {
      return 'Tag code is duplicate across inventory';
    }
    if (str.includes('title') && (str.includes('required') || str.includes('blank'))) {
      return 'Product title is required';
    }
    if (str.includes('tag') && (str.includes('required') || str.includes('blank'))) {
      return 'Tag code is required';
    }

    if (typeof err === 'object' && err !== null) {
      if (typeof err.message === 'string' && err.message) {
        return formatCleanErrorMessage(err.message);
      }
      if (typeof err.error === 'string' && err.error) {
        return formatCleanErrorMessage(err.error);
      }
      const parts: string[] = [];
      for (const [k, v] of Object.entries(err)) {
        if (k === 'success' || v === null || v === undefined) continue;
        const fieldName = k.replace(/_/g, ' ');
        const valStr = Array.isArray(v) ? v.join(', ') : (typeof v === 'object' ? formatCleanErrorMessage(v) : String(v));
        if (valStr && valStr !== 'Save failed') {
          parts.push(`${fieldName}: ${valStr}`);
        }
      }
      return parts.join(' | ') || (typeof err.message === 'string' ? err.message : 'Save failed');
    }

    return String(raw).replace(/^Save failed:\s*/i, '');
  };

  // Form Submit Handler
  const handleSubmit = async (e?: React.FormEvent, andPushWebsite: boolean = false) => {
    if (e) e.preventDefault();

    if (hasBothTags) {
      toast.error('Cannot enter both Product Tag Code and Piece Tag Code. Please enter only one.');
      return;
    }

    // Either user enters complete product tag code or individual piece tags
    if (!hasProductTag && !hasPieceTags) {
      toast.error('Please enter a Tag Code for the product or tag codes for individual pieces');
      return;
    }

    if (hasProductTag && (!cleanTagStr.startsWith('D') || cleanTagStr === 'D' || cleanTagStr === 'D-' || !isCompleteDiamondTag(cleanTagStr))) {
      toast.error('Diamond tag code must start with D followed by numbers (e.g. D-101, D-101A, D-101-1)');
      return;
    }

    if (effectiveTagStatus === 'taken' || effectiveTagError) {
      toast.error(effectiveTagError || 'Tag code is already taken. Please enter a unique tag.');
      return;
    }

    // Validate each piece tag
    for (let cI = 0; cI < components.length; cI++) {
      const comp = components[cI];
      const pTag = (comp.tag || '').trim();
      if (!pTag) continue;
      const pTagUpper = pTag.toUpperCase();
      if (pTagUpper === 'D' || pTagUpper === 'D-' || !isCompleteDiamondTag(pTag)) {
        toast.error(`Piece #${cI + 1} tag code '${pTag}' is invalid or incomplete. Must start with D followed by numbers (e.g. D-101, D-101A).`);
        return;
      }
      const st = pieceTagStatuses[cI];
      if (st && (st.status === 'taken' || st.error)) {
        toast.error(`Piece #${cI + 1} (${pTag}): ${st.error || 'Tag is already in use.'}`);
        return;
      }
      if (st && st.status === 'checking') {
        toast.error(`Piece #${cI + 1} tag is still being validated. Please wait a second.`);
        return;
      }
    }

    // Validate that piece tags are unique across sibling pieces
    const seenPieceTagsInForm = new Set<string>();
    for (let cI = 0; cI < components.length; cI++) {
      const comp = components[cI];
      const pTag = (comp.tag || '').trim();
      if (!pTag) continue;
      const pTagUpper = pTag.toUpperCase();
      if (seenPieceTagsInForm.has(pTagUpper)) {
        toast.error(`Duplicate Piece Tag '${pTag}' detected across pieces. Each piece tag must be unique.`);
        return;
      }
      seenPieceTagsInForm.add(pTagUpper);
    }

    // Validate that Gross Weight and Net Weight cannot be zero or empty
    for (let cI = 0; cI < components.length; cI++) {
      const comp = components[cI];
      const gwt = parseFloat(comp.gross_weight || comp.weight || '0') || 0;
      const nwt = parseFloat(comp.weight || '0') || 0;
      const pieceLabel = comp.name?.trim() ? `Piece "${comp.name}"` : `Piece #${cI + 1}`;

      if (gwt <= 0) {
        toast.error(`Gross weight cannot be 0 for ${pieceLabel}. Please enter a valid gross weight.`);
        return;
      }
      if (nwt <= 0) {
        toast.error(`Net metal weight cannot be 0 for ${pieceLabel}. Please enter a valid net weight.`);
        return;
      }
      if (nwt > gwt) {
        toast.error(`Net weight (${nwt.toFixed(3)}g) cannot exceed gross weight (${gwt.toFixed(3)}g) for ${pieceLabel}.`);
        return;
      }
    }

    // Check HUID errors
    for (let cI = 0; cI < components.length; cI++) {
      const comp = components[cI];
      for (let sI = 0; sI < comp.huidSlots.length; sI++) {
        const state = (huidStatuses[cI] && huidStatuses[cI][sI]) || { status: 'idle', error: '' };
        if (state.status === 'taken' || state.error) {
          toast.error(`Piece #${cI + 1} HUID #${sI + 1}: ${state.error || 'Duplicate HUID'}`);
          return;
        }
      }
    }

    setIsSubmitting(true);
    try {
      // 1. Upload new photos if selected
      let uploadedUrls: string[] = [...initialImages];
      if (selectedFiles.length > 0) {
        const formData = new FormData();
        selectedFiles.forEach(file => formData.append('images', file));
        const uploadRes = await adminFetch(`${API_BASE_URL}/upload-images/`, {
          method: 'POST',
          body: formData
        });
        if (uploadRes.ok) {
          const uploadData = await uploadRes.json();
          const newUrls = uploadData.urls || [];
          uploadedUrls = [...uploadedUrls, ...newUrls];
        }
      }

      const primaryUrl =
        primaryIndex !== null && uploadedUrls[primaryIndex]
          ? uploadedUrls[primaryIndex]
          : uploadedUrls[0] || null;

      const primaryPiece = components[0];
      const autoTitle = title.trim() || primaryPiece.name || 'Diamond Jewellery';

      const primaryPieceTag = components.find(c => {
        const t = (c.tag || '').trim().toUpperCase();
        return Boolean(t && t !== 'D' && t !== 'D-');
      })?.tag?.trim() || '';

      const payload = {
        tag: hasProductTag ? cleanTagStr : primaryPieceTag,
        vendor_code: vendorCode.trim() || null,
        quantity: parseInt(quantity) || 1,
        title: autoTitle,
        item: primaryPiece.name || 'Diamond Ring',
        collections: selectedCollections,
        is_checked: isChecked,
        checked_at: isChecked ? (checkedAt || new Date().toISOString()) : null,
        is_on_website: andPushWebsite ? true : isOnWebsite,
        sku: sku.trim() || null,
        slug: slug.trim() || null,
        short_description: shortDescription.trim() || null,
        description: description || '',
        images: uploadedUrls,
        primary_image_url: primaryUrl,
        image_status: (uploadedUrls.length > 0 || primaryUrl)
          ? 'uploaded'
          : (imageStatus === 'taken_not_uploaded' ? 'taken_not_uploaded' : 'not_taken'),
        components: components.map((c, idx) => ({
          tag: c.tag.trim() || '',
          name: c.name.trim() || 'Diamond Ring',
          component_type: c.component_type || 'diamond_ring',
          metal_type: c.metal_type,
          purity: c.purity,
          gross_weight: parseFloat(c.gross_weight) || 0,
          weight: parseFloat(c.weight) || 0,
          making_type: c.making_type,
          making_percent: c.making_type === 'percent' ? parseFloat(c.making_percent) || 0 : 0,
          making_per_gram: c.making_type === 'per_gram' ? parseFloat(c.making_per_gram) || 0 : 0,
          making_flat: c.making_type === 'flat' ? parseFloat(c.making_flat) || 0 : 0,
          addon_price: parseFloat(c.addon_price) || 0,
          huid: c.huidSlots.map(s => s.trim().toUpperCase()).filter(Boolean).join(','),
          certificate: c.certificate || '',
          size: (c.sizes && c.sizes.length > 0) ? c.sizes.join(', ') : '',
          height: parseFloat(c.height) || null,
          height_unit: c.height_unit || 'mm',
          width: parseFloat(c.width) || null,
          width_unit: c.width_unit || 'mm',
          thickness: parseFloat(c.thickness) || null,
          thickness_unit: c.thickness_unit || 'mm',
          order: idx,
          stones: c.stones.map(s => ({
            stone_name: s.stone_name,
            purity: s.purity || '',
            quantity: parseInt(String(s.quantity)) || 1,
            weight: parseFloat(s.weight) || 0,
            weight_unit: s.weight_unit || 'cts',
            rate_per_carat: parseFloat(s.rate_per_carat) || 0,
            flat_rate: parseFloat(s.flat_rate) || 0,
            price: parseFloat(s.price) || 0
          })),
          diamonds: c.diamonds.map(d => ({
            shape: d.shape,
            clarity: d.clarity || '',
            pcs: parseInt(String(d.pcs)) || 1,
            weight: parseFloat(d.weight) || 0,
            rate_per_carat: parseFloat(d.rate_per_carat) || 0,
            flat_rate: parseFloat(d.flat_rate) || 0,
            price: parseFloat(d.price) || 0
          }))
        }))
      };

      const url = productId
        ? `${API_BASE_URL}/diamond-products/${productId}/`
        : `${API_BASE_URL}/diamond-products/`;
      const method = productId ? 'PUT' : 'POST';

      const res = await adminFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        let errJson: any = null;
        try {
          errJson = await res.json();
        } catch {
          const txt = await res.text();
          throw new Error(`Server error (${res.status}): ${txt.slice(0, 150)}`);
        }
        const cleanMsg = formatCleanErrorMessage(errJson);
        throw new Error(cleanMsg);
      }

      const savedData = await res.json();
      const savedId = (savedData.data && savedData.data.id) || savedData.id || productId;

      toast.success(productId ? 'Diamond updated successfully!' : 'Diamond saved successfully!');

      if (andPushWebsite && savedId) {
        await executePushToWebsite(savedId);
      }

      router.push('/diamond');
      router.refresh();
    } catch (err: any) {
      toast.error(err.message || 'An error occurred while saving');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoadingProduct) {
    return (
      <div className="min-h-[400px] flex flex-col items-center justify-center p-8 text-center bg-white rounded-2xl border border-slate-200">
        <RefreshCw className="w-8 h-8 text-amber-500 animate-spin mb-3" />
        <p className="text-sm font-bold text-slate-800">Loading Diamond Product Data...</p>
      </div>
    );
  }

  // Filter piece options for type combobox (STRICTLY DIAMOND OPTIONS ONLY)
  const filteredTypeOptions = (term: string) => {
    const t = term.trim().toLowerCase();
    if (!t) return DIAMOND_COMPONENT_TYPE_OPTIONS;
    return DIAMOND_COMPONENT_TYPE_OPTIONS.filter(
      opt => opt.label.toLowerCase().includes(t) || opt.value.toLowerCase().includes(t)
    );
  };

  return (
    <form onSubmit={e => handleSubmit(e, false)} className="w-full space-y-4 pb-20">
      {/* ── TOP HEADER BAR: TITLE + SWITCHER BUTTONS + CANCEL IN ONE ROW ───── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => router.back()}
            className="p-1.5 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Go Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight whitespace-nowrap">
              {viewMode ? 'View Diamond' : productId ? 'Edit Diamond' : 'Add Diamond'}
            </h2>
            {tag && (
              <span className="text-xs font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-md">
                {tag}
              </span>
            )}
          </div>

        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => router.push('/diamond')}
            className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            {viewMode ? 'Back to List' : 'Cancel'}
          </button>
          {!viewMode && (
            <button
              type="button"
              onClick={() => handleSubmit(undefined, false)}
              disabled={isSubmitting || isRemovingFromWebsite}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl shadow-xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              <span>{productId ? 'Save Changes' : 'Save Diamond'}</span>
            </button>
          )}
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* ── MAIN DIAMOND PRODUCT SECTION ─────────────────────────────────── */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      <div className="space-y-5 animate-in fade-in duration-200">
          {/* ── SECTION 1: INVENTORY & TAG DETAILS ────────────────────────────── */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <Tag className="w-4 h-4 text-amber-600" />
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
                1. Core Inventory Information
              </h2>
            </div>

            {/* Clean 4-column row: Tag Code, Vendor Code, Quantity, Collection */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Tag Code */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-0.5">
                    Tag Code {!hasPieceTags && <span className="text-red-500 font-bold">*</span>}
                  </span>
                  {hasPieceTags && <span className="text-[10px] text-slate-400 font-medium">(Set Tag)</span>}
                </label>
                <div className="relative">
                  <input
                    disabled={viewMode}
                    type="text"
                    placeholder={hasPieceTags ? "Set Tag (or use piece tags)" : "e.g. D-101"}
                    value={tag}
                    onChange={e => {
                      const raw = e.target.value;
                      if (!raw || !raw.trim()) {
                        setTag('');
                        setTagError('');
                        setTagStatus('idle');
                        return;
                      }
                      const val = normalizeDiamondTagInput(raw);
                      setTag(val);
                      if (tagError) setTagError('');
                    }}
                    onBlur={e => checkTagUniqueness(e.target.value)}
                    className={`w-full h-10 bg-white border rounded-lg pl-3 pr-8 py-2 text-xs font-bold text-slate-900 focus:ring-2 outline-none transition-colors font-mono ${
                      effectiveTagStatus === 'taken' || effectiveTagError
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
                        : effectiveTagStatus === 'available' && isCompleteDiamondTag(tag)
                        ? 'border-emerald-400 focus:border-emerald-500 focus:ring-emerald-500/20'
                        : 'border-slate-300 hover:border-slate-400 focus:border-amber-500 focus:ring-amber-500/20'
                    }`}
                  />
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
                    {isTagChecking ? (
                      <span className="w-3.5 h-3.5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                    ) : effectiveTagStatus === 'available' && isCompleteDiamondTag(tag) && !effectiveTagError ? (
                      <span className="text-emerald-600 font-bold text-xs" title="Tag code available">✓</span>
                    ) : (effectiveTagStatus === 'taken' || effectiveTagError) && tag.trim() && tag.trim() !== 'D' && tag.trim() !== 'D-' ? (
                      <span className="text-rose-600 font-bold text-xs" title={effectiveTagError || "Tag code taken"}>✕</span>
                    ) : null}
                  </div>
                </div>
                {effectiveTagStatus === 'available' && isCompleteDiamondTag(tag) && !effectiveTagError && (
                  <p className="text-[11px] text-emerald-600 font-semibold mt-1 flex items-center gap-1">
                    <span>✓</span> <span>Tag code available</span>
                  </p>
                )}
                {effectiveTagError && (
                  <p className="text-[11px] text-rose-600 font-semibold mt-1">{effectiveTagError}</p>
                )}
              </div>

              {/* Vendor Code */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  Vendor Code
                </label>
                <input
                  disabled={viewMode}
                  type="text"
                  placeholder="e.g. 89012345 or VEN-09"
                  value={vendorCode}
                  onChange={e => setVendorCode(e.target.value)}
                  className="w-full h-10 bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-colors font-mono"
                />
              </div>

              {/* Quantity */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5 flex items-center justify-between">
                  <span>Quantity <span className="text-red-500 font-bold">*</span></span>
                </label>
                <input
                  disabled={viewMode}
                  type="number"
                  min="1"
                  value={quantity}
                  onChange={e => setQuantity(e.target.value)}
                  className="w-full h-10 bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none font-mono"
                />
              </div>

              {/* Collection */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  Collection <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <select
                  disabled={viewMode}
                  value=""
                  onChange={e => {
                    const val = e.target.value;
                    if (val === '__new__') {
                      setIsAddingCollection(true);
                    } else if (val) {
                      const numId = parseInt(val);
                      if (!selectedCollections.includes(numId)) {
                        setSelectedCollections(prev => [...prev, numId]);
                      }
                    }
                  }}
                  className="w-full h-10 bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:border-amber-500 outline-none transition-colors cursor-pointer"
                >
                  <option value="">+ Assign to Collection... (Optional)</option>
                  <option value="__new__" className="text-amber-700 font-bold bg-amber-50">
                    + Create New Collection...
                  </option>
                  {availableCollections
                    .filter(c => !selectedCollections.includes(c.id))
                    .map(col => (
                      <option key={col.id} value={col.id}>
                        {col.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {/* Quick-create collection input — shown right below row */}
            {isAddingCollection && (
              <div className="p-2.5 rounded-xl border border-amber-300 bg-amber-50/70 shadow-xs animate-in fade-in duration-200">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Enter new collection name"
                    value={newCollectionName}
                    onChange={e => setNewCollectionName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleQuickCreateCollection();
                      }
                    }}
                    autoFocus
                    className="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 outline-none font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => handleQuickCreateCollection()}
                    disabled={isCreatingCollection || !newCollectionName.trim()}
                    className="px-3 py-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold cursor-pointer transition-all active:scale-95 shadow-xs"
                  >
                    {isCreatingCollection ? '...' : 'Add'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingCollection(false)}
                    className="px-2 py-1 text-slate-400 hover:text-slate-700 text-xs font-bold rounded cursor-pointer"
                    title="Cancel"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}

            {/* Selected Collections Badges */}
            {selectedCollections.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {selectedCollections.map(colId => {
                  const col = availableCollections.find(c => c.id === colId);
                  return col ? (
                    <span
                      key={col.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300 text-xs font-bold text-amber-950"
                    >
                      <span>{col.name}</span>
                      {!viewMode && (
                        <button
                          type="button"
                          onClick={() => setSelectedCollections(prev => prev.filter(id => id !== colId))}
                          className="text-amber-700 hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
                        >
                          ✕
                        </button>
                      )}
                    </span>
                  ) : null;
                })}
              </div>
            )}

            {/* Checked in Stock (ONLY VISIBLE WHEN EDITING) */}
            {Boolean(productId) && (
              <div className="pt-2 border-t border-slate-100">
                <label className="inline-flex items-center gap-3 h-10 px-3.5 rounded-lg border border-slate-200 bg-slate-50/70 cursor-pointer select-none">
                  <input
                    disabled={viewMode}
                    type="checkbox"
                    checked={isChecked}
                    onChange={e => {
                      const checked = e.target.checked;
                      setIsChecked(checked);
                      setCheckedAt(checked ? new Date().toISOString() : null);
                    }}
                    className="w-4 h-4 accent-amber-600 rounded cursor-pointer"
                  />
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">Checked in Stock</span>
                    {isChecked && checkedAt && (
                      <span className="text-[10px] font-mono text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                        Verified: {new Date(checkedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                </label>
              </div>
            )}
          </div>

          {/* ── SECTION 2: COMPONENT PIECES (DIAMOND ONLY) ── */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-amber-600" />
                <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
                  2. Component Pieces ({components.length})
                </h2>
              </div>
              {!viewMode && (
                <button
                  type="button"
                  onClick={addComponent}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Another Piece</span>
                </button>
              )}
            </div>

            {components.map((comp, compIdx) => {
              const config = COMPONENT_CONFIGS[comp.component_type] || COMPONENT_CONFIGS.diamond_ring || COMPONENT_CONFIGS.other;
              const isBilledLocked = Boolean(comp.is_billed);
              const isPieceReadOnly = viewMode || isBilledLocked;

              return (
                <div
                  key={compIdx}
                  className={`relative bg-white rounded-2xl border p-5 sm:p-6 shadow-xs overflow-hidden ${
                    isBilledLocked ? 'border-rose-300 ring-1 ring-rose-200' : 'border-slate-200'
                  }`}
                >
                  {/* ── PROMINENT FULL-WIDTH BILLED HEADER RIBBON ── */}
                  {isBilledLocked && (
                    <div className="-mx-5 -mt-5 sm:-mx-6 sm:-mt-6 mb-5 bg-gradient-to-r from-rose-600 via-rose-500 to-rose-600 text-white px-5 py-3 flex items-center justify-between text-xs font-semibold shadow-sm">
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-white/20 text-white text-xs">
                          🔒
                        </span>
                        <span className="px-3 py-1 rounded-md bg-white text-rose-700 font-mono text-xs font-black uppercase tracking-wider shadow-2xs">
                          BILLED • BILL #{comp.bill_number || '—'}
                        </span>
                        <span className="text-white/90 text-xs hidden sm:inline">
                          Piece #{compIdx + 1} ({comp.name || config.label || 'Piece'}) has been invoiced and is permanently locked.
                        </span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded bg-black/20 text-white font-mono text-[11px] font-bold">
                        Locked
                      </span>
                    </div>
                  )}

                  <div className="space-y-5">
                  {/* Piece Header Bar with Diamond-only Combobox */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center font-mono">
                        #{compIdx + 1}
                      </span>

                      {/* Dropdown Combobox STRICTLY DIAMOND JEWELLERY ONLY */}
                      <div className="relative">
                        <button
                          disabled={isPieceReadOnly}
                          type="button"
                          onClick={() => {
                            if (activeTypeDropdownIndex === compIdx) {
                              setActiveTypeDropdownIndex(null);
                            } else {
                              setActiveTypeDropdownIndex(compIdx);
                              setTypeSearchTerm('');
                            }
                          }}
                          className="h-9 px-3 rounded-lg border border-slate-300 hover:border-slate-400 bg-white text-xs font-bold text-slate-900 flex items-center gap-2 cursor-pointer shadow-2xs disabled:bg-slate-100 disabled:text-slate-500"
                        >
                          <span>{comp.name || 'Diamond Ring'}</span>
                          <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                        </button>

                        {activeTypeDropdownIndex === compIdx && !isPieceReadOnly && (
                          <div
                            ref={typeComboboxRef}
                            className="absolute left-0 top-10 w-64 bg-white border border-slate-200 rounded-xl shadow-xl z-50 p-2 space-y-1.5 animate-in fade-in zoom-in-95 duration-150"
                          >
                            <input
                              type="text"
                              placeholder="Search diamond piece..."
                              value={typeSearchTerm}
                              onChange={e => setTypeSearchTerm(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 focus:border-amber-500 outline-none"
                              autoFocus
                            />
                            <div className="max-h-56 overflow-y-auto space-y-1">
                              {filteredTypeOptions(typeSearchTerm).map(opt => (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => {
                                    updateComponent(compIdx, 'component_type', opt.value);
                                    updateComponent(compIdx, 'name', opt.label);
                                    setActiveTypeDropdownIndex(null);
                                  }}
                                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-between ${
                                    comp.component_type === opt.value
                                      ? 'bg-amber-500 text-slate-950 font-bold'
                                      : 'hover:bg-slate-100 text-slate-800'
                                  }`}
                                >
                                  <span>{opt.label}</span>
                                  {comp.component_type === opt.value && <Check className="w-3.5 h-3.5" />}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Piece Title/Custom Name */}
                      <input
                        disabled={isPieceReadOnly}
                        type="text"
                        placeholder="Piece Name (e.g. Center Ring)"
                        value={comp.name}
                        onChange={e => updateComponent(compIdx, 'name', e.target.value)}
                        className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 outline-none w-44 disabled:bg-slate-100 disabled:text-slate-500"
                      />

                      {/* Piece Tag Code with D- prefix */}
                      <div className="relative">
                        <input
                          disabled={isPieceReadOnly}
                          type="text"
                          placeholder="e.g. D-101A"
                          value={comp.tag}
                          onChange={e => handlePieceTagChange(compIdx, e.target.value)}
                          className={`h-9 pl-3 pr-7 rounded-lg border font-mono text-xs font-bold text-slate-900 outline-none w-36 uppercase transition-colors disabled:bg-slate-100 disabled:text-slate-500 ${
                            (hasBothTags && comp.tag.trim()) || pieceTagStatuses[compIdx]?.status === 'taken' || pieceTagStatuses[compIdx]?.error
                              ? 'border-rose-400 bg-rose-50/30 text-rose-700 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20'
                              : pieceTagStatuses[compIdx]?.status === 'available' && isCompleteDiamondTag(comp.tag)
                              ? 'border-emerald-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
                              : 'border-slate-300 hover:border-slate-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20'
                          }`}
                        />
                        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
                          {pieceTagStatuses[compIdx]?.status === 'checking' ? (
                            <span className="w-3 h-3 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                          ) : pieceTagStatuses[compIdx]?.status === 'available' && isCompleteDiamondTag(comp.tag) && !pieceTagStatuses[compIdx]?.error && !hasBothTags ? (
                            <span className="text-emerald-600 font-bold text-xs" title="Tag available">✓</span>
                          ) : (pieceTagStatuses[compIdx]?.status === 'taken' || pieceTagStatuses[compIdx]?.error || hasBothTags) && comp.tag.trim() && comp.tag.trim() !== 'D' && comp.tag.trim() !== 'D-' ? (
                            <span className="text-rose-600 font-bold text-xs" title={pieceTagStatuses[compIdx]?.error || 'Invalid or duplicate tag'}>✕</span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Piece Tag Error display */}
                    {(pieceTagStatuses[compIdx]?.error || (hasBothTags && comp.tag.trim() ? 'Cannot enter both Product Tag Code and Piece Tag Code. Please enter only one.' : '')) && (
                      <div className="w-full px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700 flex items-center gap-1.5">
                        <span>⚠️</span>
                        <span>{pieceTagStatuses[compIdx]?.error || 'Cannot enter both Product Tag Code and Piece Tag Code. Please enter only one.'}</span>
                      </div>
                    )}

                    {/* Actions: Move Up, Move Down, Duplicate, Delete */}
                    {!isPieceReadOnly && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => moveComponent(compIdx, 'up')}
                          disabled={compIdx === 0}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveComponent(compIdx, 'down')}
                          disabled={compIdx === components.length - 1}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateComponent(compIdx)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                          title="Duplicate Piece"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {components.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeComponent(compIdx)}
                            className="p-1.5 rounded-lg text-red-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            title="Remove Piece"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* ── METALS, PURITIES & WEIGHTS ── */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {/* Metal Type (Gold or Silver) */}
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        Metal <span className="text-red-500">*</span>
                      </label>
                      <select
                        disabled={viewMode}
                        value={comp.metal_type}
                        onChange={e => {
                          const m = e.target.value;
                          updateComponent(compIdx, 'metal_type', m);
                          updateComponent(compIdx, 'purity', m === 'silver' ? '925' : '18K');
                        }}
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 focus:border-amber-500 text-xs font-bold text-slate-900 outline-none bg-white cursor-pointer"
                      >
                        <option value="gold">Gold</option>
                        <option value="silver">Silver</option>
                      </select>
                    </div>

                    {/* Purity (Gold: strictly 18K and 14K, Silver: 925 and 999) */}
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        Purity <span className="text-red-500">*</span>
                      </label>
                      <select
                        disabled={viewMode}
                        value={comp.purity}
                        onChange={e => updateComponent(compIdx, 'purity', e.target.value)}
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 focus:border-amber-500 text-xs font-bold text-slate-900 outline-none bg-white cursor-pointer"
                      >
                        {comp.metal_type === 'silver' ? (
                          <>
                            <option value="925">925</option>
                            <option value="999">999</option>
                          </>
                        ) : (
                          <>
                            <option value="18K">18K</option>
                            <option value="14K">14K</option>
                          </>
                        )}
                      </select>
                    </div>

                    {/* Gross Wt (GWT) */}
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        Gross Wt (GWT) <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          disabled={viewMode}
                          required
                          type="number"
                          step="0.001"
                          placeholder="0.000"
                          value={comp.gross_weight}
                          onFocus={e => e.target.select()}
                          onWheel={e => (e.target as HTMLElement).blur()}
                          onKeyDown={e => blockNonNumericKeys(e, true)}
                          onChange={e => {
                            const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 3 });
                            updateComponent(compIdx, 'gross_weight', val);
                          }}
                          className="w-full h-10 px-3 pr-7 rounded-lg border border-slate-300 focus:border-amber-500 text-xs font-mono font-bold text-slate-900 outline-none"
                        />
                        <span className="absolute right-2.5 top-2.5 text-xs font-bold text-slate-400">g</span>
                      </div>
                    </div>

                    {/* Net Wt (NWT) */}
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        Net Wt (NWT) <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          disabled={viewMode}
                          required
                          type="number"
                          step="0.001"
                          placeholder="0.000"
                          value={comp.weight}
                          onFocus={e => e.target.select()}
                          onWheel={e => (e.target as HTMLElement).blur()}
                          onKeyDown={e => blockNonNumericKeys(e, true)}
                          onChange={e => {
                            const val = cleanNumberInput(e.target.value, { allowDecimal: true, maxDecimals: 3 });
                            updateComponent(compIdx, 'weight', val);
                          }}
                          className="w-full h-10 px-3 pr-7 rounded-lg border border-slate-300 focus:border-amber-500 text-xs font-mono font-bold text-slate-900 outline-none"
                        />
                        <span className="absolute right-2.5 top-2.5 text-xs font-bold text-slate-400">g</span>
                      </div>
                    </div>
                  </div>

                  {/* ── MULTI-HUID SLOTS SYSTEM PER COMPONENT ── */}
                  <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200/80 space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-amber-600" />
                        <span>Hallmark Unique ID (HUID)</span>
                        <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">Optional</span>
                      </label>
                      {!viewMode && (
                        <button
                          type="button"
                          onClick={() => addHuidSlot(compIdx)}
                          className="text-[11px] font-bold text-amber-800 hover:text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-300 px-2 py-0.5 rounded-md transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add HUID</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-start gap-2.5">
                      {comp.huidSlots.map((slotVal, slotIdx) => {
                        const state = (huidStatuses[compIdx] && huidStatuses[compIdx][slotIdx]) || {
                          status: 'idle',
                          error: ''
                        };
                        return (
                          <div key={slotIdx} className="w-full sm:w-52 space-y-1">
                            <div className="flex items-center justify-between text-[10px] text-slate-500 px-0.5">
                              <span className="font-semibold">HUID #{slotIdx + 1} (Optional)</span>
                              {!viewMode && comp.huidSlots.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removeHuidSlot(compIdx, slotIdx)}
                                  className="text-rose-600 hover:underline cursor-pointer"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                            <div className="relative">
                              <input
                                disabled={viewMode}
                                type="text"
                                maxLength={20}
                                placeholder="e.g. KURP8E (optional)"
                                value={slotVal}
                                onChange={e => updateHuidSlot(compIdx, slotIdx, e.target.value)}
                                onBlur={e => checkHuidSlotUniqueness(compIdx, slotIdx, e.target.value)}
                                className={`w-full h-9 px-2.5 pr-7 rounded-lg border font-mono text-xs font-black uppercase outline-none transition-colors ${
                                  state.status === 'taken' || state.error
                                    ? 'border-rose-400 bg-rose-50/20 text-rose-700'
                                    : state.status === 'available' && slotVal.trim()
                                    ? 'border-emerald-400 bg-emerald-50/20 text-emerald-800'
                                    : 'border-slate-300 focus:border-amber-500 text-slate-900'
                                }`}
                              />
                              <div className="absolute right-2 top-2.5 pointer-events-none">
                                {state.status === 'checking' ? (
                                  <RefreshCw className="w-3 h-3 text-slate-400 animate-spin" />
                                ) : state.status === 'available' && slotVal.trim() ? (
                                  <span className="text-emerald-600 font-bold text-xs">✓</span>
                                ) : state.status === 'taken' || state.error ? (
                                  <span className="text-rose-600 font-bold text-xs">✕</span>
                                ) : null}
                              </div>
                            </div>
                            {state.error && <p className="text-[10px] font-bold text-rose-600">{state.error}</p>}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* ── MEASUREMENTS & CERTIFICATE & MULTIPLE SIZES IN SEPARATE LINE ── */}
                  <div className="p-3.5 bg-slate-50/50 rounded-xl border border-slate-200/70 space-y-3.5">
                    {/* Line 1: Certificate & Dynamic Dimension Fields */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 items-end">
                      {/* Certificate (ONLY None, IGI, GIA) */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1">Certificate</label>
                        <select
                          disabled={viewMode}
                          value={comp.certificate}
                          onChange={e => updateComponent(compIdx, 'certificate', e.target.value)}
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 focus:border-amber-500 text-xs font-bold text-slate-900 outline-none bg-white cursor-pointer"
                        >
                          {CERTIFICATE_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Dynamic fields from config */}
                      {(() => {
                        const fields = config?.fields || [
                          { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 2.0', defaultUnit: 'mm' }
                        ];

                        return fields.map((fld: any) => (
                          <div key={fld.key}>
                            <label className="block text-xs font-bold text-slate-800 mb-1">
                              {fld.label} ({comp[fld.unitKey] || fld.defaultUnit || 'mm'})
                            </label>
                            <div className="flex rounded-lg overflow-hidden border border-slate-300 bg-white focus-within:border-amber-500">
                              <input
                                disabled={viewMode}
                                type="number"
                                step="any"
                                placeholder={fld.placeholder || '0.00'}
                                value={comp[fld.key] || ''}
                                onChange={e => updateComponent(compIdx, fld.key, e.target.value)}
                                className="w-full h-10 px-3 text-xs font-mono font-semibold text-slate-900 outline-none"
                              />
                              <select
                                disabled={viewMode}
                                value={comp[fld.unitKey] || fld.defaultUnit || 'mm'}
                                onChange={e => updateComponent(compIdx, fld.unitKey, e.target.value)}
                                className="bg-slate-100 border-l border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none cursor-pointer"
                              >
                                <option value="mm">mm</option>
                                <option value="cm">cm</option>
                                <option value="in">in</option>
                              </select>
                            </div>
                          </div>
                        ));
                      })()}
                    </div>

                    {/* Line 2: SIZES IN SEPARATE LINE (MULTIPLE SIZES WITH QUICK-ADD PRESETS) */}
                    <div className="pt-2 border-t border-slate-200/80 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <label className="text-xs font-bold text-slate-800">
                            Available Sizes
                          </label>
                        </div>

                        {/* Quick Add Presets */}
                        {config?.defaultSizes && config.defaultSizes.length > 0 && !viewMode && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-medium text-slate-500">Quick add:</span>
                            {config.defaultSizes.map((sz: string) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => addSizeToComponent(compIdx, sz)}
                                className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white hover:bg-amber-100 hover:text-amber-900 border border-slate-200 hover:border-amber-300 transition-colors cursor-pointer text-slate-700"
                              >
                                +{sz}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Active Size Chips & Custom Input in Separate Full Line */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {(comp.sizes || []).map((sz, szIdx) => (
                          <span
                            key={szIdx}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300 text-xs font-bold text-amber-950 shadow-2xs"
                          >
                            <span>{sz}</span>
                            {!viewMode && (
                              <button
                                type="button"
                                onClick={() => removeSizeFromComponent(compIdx, szIdx)}
                                className="text-amber-700 hover:text-rose-600 cursor-pointer ml-1 font-bold text-xs"
                                title="Remove size"
                              >
                                ✕
                              </button>
                            )}
                          </span>
                        ))}

                        {!viewMode && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              placeholder="+ Custom size (e.g. 14, 2.4, 18 in)"
                              value={customSizeInputs[compIdx] || ''}
                              onChange={e =>
                                setCustomSizeInputs(prev => ({ ...prev, [compIdx]: e.target.value }))
                              }
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const val = (customSizeInputs[compIdx] || '').trim();
                                  if (val) {
                                    addSizeToComponent(compIdx, val);
                                    setCustomSizeInputs(prev => ({ ...prev, [compIdx]: '' }));
                                  }
                                }
                              }}
                              className="bg-white border border-dashed border-slate-300 hover:border-slate-400 focus:border-amber-500 focus:border-solid rounded-lg px-3 py-1.5 text-xs text-slate-900 outline-none w-52 font-semibold"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const val = (customSizeInputs[compIdx] || '').trim();
                                if (val) {
                                  addSizeToComponent(compIdx, val);
                                  setCustomSizeInputs(prev => ({ ...prev, [compIdx]: '' }));
                                }
                              }}
                              className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg transition-colors cursor-pointer shadow-2xs shrink-0"
                            >
                              + Add
                            </button>
                          </div>
                        )}

                        {(comp.sizes || []).length === 0 && !customSizeInputs[compIdx] && (
                          <span className="text-[11px] text-slate-400 italic">
                            {viewMode ? 'No sizes specified' : 'Optional. Click quick add presets or type custom size.'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* ── MAKING CHARGE (ONLY 1 ACTIVE OPTION) ── */}
                  <div className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                        <span>Making Charge Type</span>
                      </span>
                      <div className="text-xs font-bold text-slate-900">
                        Total Making: <span className="font-mono text-amber-900 font-black">₹{comp.addon_price || '0.00'}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {/* 1. Making % */}
                      <div
                        onClick={() => !viewMode && updateComponent(compIdx, 'making_type', 'percent')}
                        className={`p-2.5 rounded-lg border transition-all cursor-pointer ${
                          comp.making_type === 'percent'
                            ? 'bg-white border-amber-500 ring-2 ring-amber-500/20'
                            : 'bg-white/60 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-bold text-slate-800">Making %</span>
                          <input
                            type="radio"
                            name={`making_type_${compIdx}`}
                            checked={comp.making_type === 'percent'}
                            onChange={() => updateComponent(compIdx, 'making_type', 'percent')}
                            disabled={viewMode}
                            className="accent-amber-600"
                          />
                        </div>
                        <div className="relative">
                          <input
                            disabled={viewMode || comp.making_type !== 'percent'}
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={comp.making_percent}
                            onChange={e => updateComponent(compIdx, 'making_percent', e.target.value)}
                            className="w-full h-8 px-2 pr-6 rounded border border-slate-300 text-xs font-mono font-bold outline-none disabled:bg-slate-100 disabled:text-slate-400"
                          />
                          <span className="absolute right-2 top-1.5 text-xs text-slate-400 font-bold">%</span>
                        </div>
                      </div>

                      {/* 2. Making Per Gram */}
                      <div
                        onClick={() => !viewMode && updateComponent(compIdx, 'making_type', 'per_gram')}
                        className={`p-2.5 rounded-lg border transition-all cursor-pointer ${
                          comp.making_type === 'per_gram'
                            ? 'bg-white border-amber-500 ring-2 ring-amber-500/20'
                            : 'bg-white/60 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-bold text-slate-800">Per Gram (₹/g)</span>
                          <input
                            type="radio"
                            name={`making_type_${compIdx}`}
                            checked={comp.making_type === 'per_gram'}
                            onChange={() => updateComponent(compIdx, 'making_type', 'per_gram')}
                            disabled={viewMode}
                            className="accent-amber-600"
                          />
                        </div>
                        <div className="relative">
                          <input
                            disabled={viewMode || comp.making_type !== 'per_gram'}
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={comp.making_per_gram}
                            onChange={e => updateComponent(compIdx, 'making_per_gram', e.target.value)}
                            className="w-full h-8 pl-5 pr-2 rounded border border-slate-300 text-xs font-mono font-bold outline-none disabled:bg-slate-100 disabled:text-slate-400"
                          />
                          <span className="absolute left-2 top-1.5 text-xs text-slate-400 font-bold">₹</span>
                        </div>
                      </div>

                      {/* 3. Flat Making */}
                      <div
                        onClick={() => !viewMode && updateComponent(compIdx, 'making_type', 'flat')}
                        className={`p-2.5 rounded-lg border transition-all cursor-pointer ${
                          comp.making_type === 'flat'
                            ? 'bg-white border-amber-500 ring-2 ring-amber-500/20'
                            : 'bg-white/60 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-bold text-slate-800">Flat Rate (₹)</span>
                          <input
                            type="radio"
                            name={`making_type_${compIdx}`}
                            checked={comp.making_type === 'flat'}
                            onChange={() => updateComponent(compIdx, 'making_type', 'flat')}
                            disabled={viewMode}
                            className="accent-amber-600"
                          />
                        </div>
                        <div className="relative">
                          <input
                            disabled={viewMode || comp.making_type !== 'flat'}
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={comp.making_flat}
                            onChange={e => updateComponent(compIdx, 'making_flat', e.target.value)}
                            className="w-full h-8 pl-5 pr-2 rounded border border-slate-300 text-xs font-mono font-bold outline-none disabled:bg-slate-100 disabled:text-slate-400"
                          />
                          <span className="absolute left-2 top-1.5 text-xs text-slate-400 font-bold">₹</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ── SEPARATE DIAMONDS TABLE (NO COLOR, NO CLARITY — STRICTLY SHAPE, PCS, WEIGHT, RATE, FLAT RATE) ── */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-amber-500" />
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                          Diamonds in this Piece ({comp.diamonds.length})
                        </h4>
                      </div>
                      {!viewMode && (
                        <button
                          type="button"
                          onClick={() => addDiamondToComponent(compIdx)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-all cursor-pointer shadow-2xs"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Diamond</span>
                        </button>
                      )}
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs min-w-[700px] border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider bg-white/60">
                            <th className="py-2.5 px-3 w-36">Diamond Shape</th>
                            <th className="py-2.5 px-3 w-32">Quality</th>
                            <th className="py-2.5 px-3 w-24">Pieces (Pcs)</th>
                            <th className="py-2.5 px-3 w-32">Weight (cts)</th>
                            <th className="py-2.5 px-3 w-36">Rate/Carat (₹)</th>
                            <th className="py-2.5 px-3 w-36">Flat Rate (₹)</th>
                            <th className="py-2.5 px-3 w-36 text-right">Total (₹)</th>
                            {!viewMode && <th className="py-2.5 px-3 w-12 text-center"></th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {comp.diamonds.map((dia, dIdx) => (
                            <tr key={dIdx} className="hover:bg-white/80 transition-colors">
                              {/* Diamond Shape */}
                              <td className="py-2 px-3">
                                <select
                                  disabled={viewMode}
                                  value={dia.shape}
                                  onChange={e => updateDiamondInComponent(compIdx, dIdx, 'shape', e.target.value)}
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 bg-white outline-none focus:border-amber-500"
                                >
                                  {DIAMOND_SHAPES.map(s => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              </td>

                              {/* Quality / Clarity */}
                              <td className="py-2 px-3">
                                {customDiamondQualityIndex?.compIdx === compIdx && customDiamondQualityIndex?.dIdx === dIdx ? (
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="text"
                                      placeholder="Custom..."
                                      value={inlineCustomDiamondQuality}
                                      onChange={e => setInlineCustomDiamondQuality(e.target.value)}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          updateDiamondInComponent(compIdx, dIdx, 'clarity', inlineCustomDiamondQuality.trim());
                                          setCustomDiamondQualityIndex(null);
                                        }
                                      }}
                                      className="w-full h-9 px-2 rounded-lg border border-amber-500 bg-amber-50/40 text-xs font-bold text-amber-950 outline-none"
                                      autoFocus
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        updateDiamondInComponent(compIdx, dIdx, 'clarity', inlineCustomDiamondQuality.trim());
                                        setCustomDiamondQualityIndex(null);
                                      }}
                                      className="p-1.5 rounded-md bg-amber-500 text-slate-950 hover:bg-amber-400 text-xs font-bold"
                                      title="Apply"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setCustomDiamondQualityIndex(null)}
                                      className="p-1.5 rounded-md bg-slate-200 text-slate-600 hover:bg-slate-300 text-xs"
                                      title="Cancel"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <select
                                    disabled={viewMode}
                                    value={dia.clarity || ''}
                                    onChange={e => {
                                      const val = e.target.value;
                                      if (val === '__custom__') {
                                        setInlineCustomDiamondQuality(dia.clarity || '');
                                        setCustomDiamondQualityIndex({ compIdx, dIdx });
                                      } else {
                                        updateDiamondInComponent(compIdx, dIdx, 'clarity', val);
                                      }
                                    }}
                                    className="w-full h-9 px-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 bg-white outline-none focus:border-amber-500"
                                  >
                                    <option value="">Select Quality</option>
                                    {availableDiamondQualities.map(q => (
                                      <option key={q} value={q}>{q}</option>
                                    ))}
                                    {dia.clarity && !availableDiamondQualities.includes(dia.clarity) && (
                                      <option value={dia.clarity}>{dia.clarity}</option>
                                    )}
                                    <option value="__custom__" className="text-amber-700 font-bold">+ Custom Quality...</option>
                                  </select>
                                )}
                              </td>

                              {/* Pieces */}
                              <td className="py-2 px-3">
                                <input
                                  disabled={viewMode}
                                  type="number"
                                  min="1"
                                  value={dia.pcs}
                                  onChange={e => updateDiamondInComponent(compIdx, dIdx, 'pcs', e.target.value)}
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono font-bold text-slate-900 outline-none focus:border-amber-500"
                                />
                              </td>

                              {/* Weight in Carats */}
                              <td className="py-2 px-3">
                                <input
                                  disabled={viewMode}
                                  type="number"
                                  step="0.001"
                                  placeholder="0.000"
                                  value={dia.weight}
                                  onChange={e => updateDiamondInComponent(compIdx, dIdx, 'weight', e.target.value)}
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono font-bold text-slate-900 outline-none focus:border-amber-500"
                                />
                              </td>

                              {/* Rate per Carat */}
                              <td className="py-2 px-3">
                                <input
                                  disabled={viewMode}
                                  type="number"
                                  step="0.01"
                                  placeholder="0.00"
                                  value={dia.rate_per_carat}
                                  onChange={e => updateDiamondInComponent(compIdx, dIdx, 'rate_per_carat', e.target.value)}
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono font-semibold text-slate-900 outline-none focus:border-amber-500"
                                />
                              </td>

                              {/* Flat Rate */}
                              <td className="py-2 px-3">
                                <input
                                  disabled={viewMode}
                                  type="number"
                                  step="0.01"
                                  placeholder="0.00"
                                  value={dia.flat_rate}
                                  onChange={e => updateDiamondInComponent(compIdx, dIdx, 'flat_rate', e.target.value)}
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono font-semibold text-slate-900 outline-none focus:border-amber-500"
                                />
                              </td>

                              {/* Total Amount */}
                              <td className="py-2 px-3 text-right font-mono font-black text-xs text-slate-900">
                                ₹{dia.price || '0.00'}
                              </td>

                              {/* Remove */}
                              {!viewMode && (
                                <td className="py-2 px-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => removeDiamondFromComponent(compIdx, dIdx)}
                                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                    title="Remove Diamond"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* ── SEPARATE COLORED STONES TABLE (EXACTLY AS IN PRODUCTS) ── */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Info className="w-4 h-4 text-slate-500" />
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                          Colored Stones &amp; Gems ({comp.stones.length})
                        </h4>
                      </div>
                      {!viewMode && (
                        <button
                          type="button"
                          onClick={() => addStoneToComponent(compIdx)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold transition-all cursor-pointer shadow-2xs"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Stone</span>
                        </button>
                      )}
                    </div>

                    {comp.stones.length === 0 ? (
                      <p className="text-[11px] text-slate-400 italic">No colored stones in this piece</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs min-w-[750px] border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider bg-white/60">
                              <th className="py-2.5 px-3">Stone Name</th>
                              <th className="py-2.5 px-3 w-20">Qty</th>
                              <th className="py-2.5 px-3 w-36">Weight &amp; Unit</th>
                              <th className="py-2.5 px-3 w-32">Rate (₹)</th>
                              <th className="py-2.5 px-3 w-32">Flat (₹)</th>
                              <th className="py-2.5 px-3 w-32 text-right">Total (₹)</th>
                              {!viewMode && <th className="py-2.5 px-3 w-12 text-center"></th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {comp.stones.map((st, sIdx) => (
                              <tr key={sIdx} className="hover:bg-white/80 transition-colors">
                                {/* Stone Name */}
                                <td className="py-2 px-3">
                                  <input
                                    disabled={viewMode}
                                    type="text"
                                    list="diamond-stone-names-list"
                                    placeholder="e.g. Ruby, Emerald, Sapphire"
                                    value={st.stone_name}
                                    onChange={e => updateStoneInComponent(compIdx, sIdx, 'stone_name', e.target.value)}
                                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-900 outline-none focus:border-amber-500"
                                  />
                                </td>

                                {/* Quantity */}
                                <td className="py-2 px-3">
                                  <input
                                    disabled={viewMode}
                                    type="number"
                                    min="1"
                                    value={st.quantity}
                                    onChange={e => updateStoneInComponent(compIdx, sIdx, 'quantity', e.target.value)}
                                    className="w-full h-9 px-2 rounded-lg border border-slate-200 text-xs font-mono font-bold text-slate-900 outline-none focus:border-amber-500"
                                  />
                                </td>

                                {/* Weight & Unit */}
                                <td className="py-2 px-3">
                                  <div className="flex rounded-lg overflow-hidden border border-slate-200 bg-white focus-within:border-amber-500">
                                    <input
                                      disabled={viewMode}
                                      type="number"
                                      step="0.001"
                                      placeholder="0.000"
                                      value={st.weight}
                                      onChange={e => updateStoneInComponent(compIdx, sIdx, 'weight', e.target.value)}
                                      className="w-full h-9 px-2.5 text-xs font-mono font-bold text-slate-900 outline-none"
                                    />
                                    <select
                                      disabled={viewMode}
                                      value={st.weight_unit}
                                      onChange={e => updateStoneInComponent(compIdx, sIdx, 'weight_unit', e.target.value)}
                                      className="bg-slate-100 border-l border-slate-200 px-2 py-1.5 text-xs font-bold text-slate-700 outline-none cursor-pointer"
                                    >
                                      <option value="cts">cts</option>
                                      <option value="gm">gm</option>
                                    </select>
                                  </div>
                                </td>

                                {/* Rate */}
                                <td className="py-2 px-3">
                                  <input
                                    disabled={viewMode}
                                    type="number"
                                    step="0.01"
                                    placeholder="0.00"
                                    value={st.rate_per_carat}
                                    onChange={e => updateStoneInComponent(compIdx, sIdx, 'rate_per_carat', e.target.value)}
                                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono outline-none focus:border-amber-500"
                                  />
                                </td>

                                {/* Flat Rate */}
                                <td className="py-2 px-3">
                                  <input
                                    disabled={viewMode}
                                    type="number"
                                    step="0.01"
                                    placeholder="0.00"
                                    value={st.flat_rate}
                                    onChange={e => updateStoneInComponent(compIdx, sIdx, 'flat_rate', e.target.value)}
                                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono outline-none focus:border-amber-500"
                                  />
                                </td>

                                {/* Total Price */}
                                <td className="py-2 px-3 text-right font-mono font-black text-xs text-slate-900">
                                  ₹{st.price || '0.00'}
                                </td>

                                {/* Delete */}
                                {!viewMode && (
                                  <td className="py-2 px-3 text-center">
                                    <button
                                      type="button"
                                      onClick={() => removeStoneFromComponent(compIdx, sIdx)}
                                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                      title="Remove Stone"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Images */}
          <div className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-amber-600" />
                <span>Product Images</span>
              </span>
            </div>
            <FileUploadBox
              initialImages={initialImages}
              onFilesChange={(newFiles) => {
                setSelectedFiles(newFiles);
                setImageStatus(newFiles.length > 0 || initialImages.length > 0 ? 'uploaded' : 'not_taken');
              }}
              onExistingImagesChange={(imgs) => {
                setInitialImages(imgs);
                setImageStatus(selectedFiles.length > 0 || imgs.length > 0 ? 'uploaded' : 'not_taken');
              }}
            />
          </div>

          {/* Note */}
          <div className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs">
            <label className="block text-xs font-bold text-slate-800 mb-1.5">
              Note
            </label>
            <textarea
              rows={2}
              placeholder="Add an optional note about this diamond product..."
              value={shortDescription}
              onChange={e => setShortDescription(e.target.value)}
              className="w-full bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-3 py-2 text-xs text-slate-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-colors resize-y"
            />
          </div>
        </div>

      {/* ── BOTTOM ACTION BAR (MATCHING PRODUCTS FORM) ── */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => router.push('/diamond')}
            className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Cancel
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          {!viewMode && (
            <button
              type="button"
              onClick={e => handleSubmit(e, false)}
              disabled={isSubmitting || isRemovingFromWebsite}
              className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold transition-all shadow-md active:scale-95 disabled:opacity-50 flex items-center justify-center min-w-[125px] cursor-pointer"
            >
              {isSubmitting ? (
                <span className="flex items-center gap-2 text-white">
                  <CircularLoader size="xs" color="white" />
                  <span>Saving...</span>
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-white font-bold">
                  <Save className="w-4 h-4 text-amber-400" />
                  <span>{productId ? 'Save Changes' : 'Save Diamond'}</span>
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* ── SUBMISSION LOADING OVERLAY ── */}
      {isSubmitting && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl p-8 max-w-sm w-full shadow-2xl border border-slate-200 flex flex-col items-center text-center space-y-4">
            <CircularLoader size="xl" color="gold" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {productId ? 'Updating Diamond...' : 'Saving Diamond...'}
              </h3>
              <p className="text-xs text-slate-500 mt-1">Please wait a moment...</p>
            </div>
            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
              <div className="bg-amber-500 h-full rounded-full animate-pulse w-3/4"></div>
            </div>
          </div>
        </div>
      )}

      {/* ── CONFIRM REMOVE FROM WEBSITE MODAL ── */}
      <ConfirmModal
        isOpen={isConfirmRemoveOpen}
        onClose={() => setIsConfirmRemoveOpen(false)}
        onConfirm={executeRemoveFromWebsite}
        title="Remove Diamond from Website?"
        message={`Are you sure you want to remove "${title || (tag ? `Tag: ${tag}` : `Diamond #${productId}`)}" from the website? It will be unpublished and hidden from the customer storefront immediately.`}
        confirmText="Remove from Website"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isRemovingFromWebsite}
      />

      {/* ── SUGGESTED STONE NAMES DATALIST ── */}
      <datalist id="diamond-stone-names-list">
        {suggestedStoneNames.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </form>
  );
}
