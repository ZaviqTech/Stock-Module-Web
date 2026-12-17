'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import FileUploadBox from './FileUploadBox';
import ProductComponentCard from './ProductComponentCard';
import {
  Trash2,
  Plus,
  X,
  Layers,
  Save,
  ChevronLeft,
  ChevronRight,
  Package,
  Gem,
  Globe,
  Camera,
  Edit,
  RefreshCw
} from 'lucide-react';
import toast from 'react-hot-toast';
import dynamic from 'next/dynamic';
import { adminFetch } from '../utils/api';
import { cleanNumberInput, blockNonNumericKeys, formatNumberForInput } from '../utils/numberInput';
import { useAuthStore } from '@/store/authStore';
import { useConfigStore } from '@/store/configStore';
import { useAdminDataStore } from '@/store/adminDataStore';
import LoadingScreen, { CircularLoader } from './LoadingScreen';
import ConfirmModal from '@/modals/ConfirmModal';

// Lazy-load TiptapEditor for performance
const TiptapEditor = dynamic(() => import('./TiptapEditor'), {
  loading: () => (
    <div className="h-44 border border-slate-200 rounded-xl flex items-center justify-center text-slate-400 text-xs bg-slate-50/50">
      Loading rich text editor...
    </div>
  ),
  ssr: false,
});

export interface ComponentStone {
  id?: number;
  stone_name: string;
  purity?: string;
  quantity: string | number;
  weight: string;
  weight_unit?: string;
  rate_per_carat?: string;
  flat_rate?: string;
  price: string;
}

export interface ProductComponentItem {
  id?: number;
  tag?: string;
  name: string;
  component_type: string;
  metal_type: string;
  purity: string;
  huid?: string;
  gross_weight?: string;
  weight: string;
  length?: string;
  length_unit?: string;
  breadth?: string;
  breadth_unit?: string;
  height: string;
  height_unit?: string;
  width: string;
  width_unit?: string;
  thickness: string;
  thickness_unit?: string;
  making_charge_type?: 'flat' | 'percent' | 'both';
  making_charge_percent?: string;
  addon_price: string;
  sizes: string[];
  custom_measurements?: { name: string; measurement: string }[];
  stones: ComponentStone[];
  is_billed?: boolean;
  bill_number?: string;
  billed_at?: string;
}

export interface ComponentDimensionField {
  key: 'height' | 'width' | 'thickness';
  unitKey: 'height_unit' | 'width_unit' | 'thickness_unit';
  label: string;
  placeholder: string;
  defaultUnit: string;
}

export interface DimensionFieldConfig {
  label: string;
  placeholder: string;
  unit: string;
}

export interface ComponentTypeConfig {
  label: string;
  fields: ComponentDimensionField[];
  defaultSizes: string[];
}

export interface ComponentTypeOption {
  value: string;
  label: string;
  category: string;
}

export const COMPONENT_TYPE_OPTIONS: ComponentTypeOption[] = [
  // Gold & Traditional Jewellery
  { value: 'necklace', label: 'Necklace', category: 'Gold & Traditional' },
  { value: 'chain', label: 'Chain', category: 'Gold & Traditional' },
  { value: 'mangalsutra', label: 'Mangalsutra', category: 'Gold & Traditional' },
  { value: 'ms_locket', label: 'MS Locket', category: 'Gold & Traditional' },
  { value: 'bangle', label: 'Bangle', category: 'Gold & Traditional' },
  { value: 'bracelet', label: 'Bracelet', category: 'Gold & Traditional' },
  { value: 'earring', label: 'Earrings', category: 'Gold & Traditional' },
  { value: 'ring', label: 'Ring', category: 'Gold & Traditional' },
  { value: 'locket', label: 'Locket', category: 'Gold & Traditional' },
  { value: 'pendant', label: 'Pendant', category: 'Gold & Traditional' },
  { value: 'maang_tikka', label: 'Maang Tikka', category: 'Gold & Traditional' },

  // Articles & Bullion
  { value: 'gold_sheet_artwork', label: 'Gold Sheet Art Work', category: 'Bullion & Articles' },
  { value: 'silver_article', label: 'Silver Article', category: 'Bullion & Articles' },
  { value: 'gold_bar', label: 'Gold Bar', category: 'Bullion & Articles' },
  { value: 'silver_bar', label: 'Silver Bar', category: 'Bullion & Articles' },
  { value: 'silver_coin', label: 'Silver Coin', category: 'Bullion & Articles' },

  // Other Piece
  { value: 'other', label: 'Other Piece', category: 'Other' },
];

export const COMPONENT_CONFIGS: Record<string, ComponentTypeConfig> = {
  necklace: {
    label: 'Necklace',
    fields: [
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 15', defaultUnit: 'mm' }
    ],
    defaultSizes: ['10cm', '12cm', '14cm', '16cm', '18cm', '20cm', '16 in', '18 in', 'Standard']
  },
  chain: {
    label: 'Chain',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 50', defaultUnit: 'cm' }
    ],
    defaultSizes: ['10cm', '12cm', '14cm', '16cm', '18cm', '20cm', '18 in', '20 in', '24 in', 'Standard']
  },
  mangalsutra: {
    label: 'Mangalsutra',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 45', defaultUnit: 'cm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 12', defaultUnit: 'mm' }
    ],
    defaultSizes: ['10cm', '12cm', '14cm', '16cm', '18cm', '20cm', '18 in', '20 in', '22 in', 'Standard']
  },
  ms_locket: {
    label: 'MS Locket',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 25', defaultUnit: 'mm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 18', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },
  bangle: {
    label: 'Bangle',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Inner Diameter', placeholder: 'e.g. 57.2', defaultUnit: 'mm' },
      { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 2.5', defaultUnit: 'mm' }
    ],
    defaultSizes: ['2.2 (54mm)', '2.4 (57.2mm)', '2.6 (60.3mm)', '2.8 (63.5mm)', '2.10 (66.7mm)']
  },
  bracelet: {
    label: 'Bracelet',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Inner Diameter', placeholder: 'e.g. 60', defaultUnit: 'mm' },
      { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 3.0', defaultUnit: 'mm' }
    ],
    defaultSizes: ['10cm', '12cm', '14cm', '16cm', '18cm', '20cm', '6 in', '7 in', '8 in', 'Standard']
  },
  earring: {
    label: 'Earrings',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Drop Length', placeholder: 'e.g. 35', defaultUnit: 'mm' },
      { key: 'width', unitKey: 'width_unit', label: 'Broadness', placeholder: 'e.g. 15', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },
  ring: {
    label: 'Ring',
    fields: [
      { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 1.8', defaultUnit: 'mm' }
    ],
    defaultSizes: ['10', '12', '14', '16', '18', '20', '22']
  },
  locket: {
    label: 'Locket',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 25', defaultUnit: 'mm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 18', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },
  pendant: {
    label: 'Pendant',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 25', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },
  diamond_pendant: {
    label: 'Diamond Pendant',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 25', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },
  maang_tikka: {
    label: 'Maang Tikka',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 12', defaultUnit: 'cm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 3.0', defaultUnit: 'cm' }
    ],
    defaultSizes: ['Standard']
  },

  // Diamond variants
  diamond_necklace_set: {
    label: 'Diamond Necklace Set',
    fields: [
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 15', defaultUnit: 'mm' },
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 42', defaultUnit: 'cm' }
    ],
    defaultSizes: ['10cm', '12cm', '14cm', '16cm', '18cm', '20cm', '16 in', '18 in', 'Standard']
  },
  diamond_pendant_set: {
    label: 'Diamond Pendant Set',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Drop Length', placeholder: 'e.g. 30', defaultUnit: 'mm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 18', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },
  diamond_locket: {
    label: 'Diamond Locket',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 25', defaultUnit: 'mm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 18', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },
  diamond_bracelet: {
    label: 'Diamond Bracelet',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Inner Diameter', placeholder: 'e.g. 60', defaultUnit: 'mm' },
      { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 3.0', defaultUnit: 'mm' }
    ],
    defaultSizes: ['10cm', '12cm', '14cm', '16cm', '18cm', '20cm', '6 in', '7 in', '8 in', 'Standard']
  },
  diamond_bangle: {
    label: 'Diamond Bangle',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Inner Diameter', placeholder: 'e.g. 57.2', defaultUnit: 'mm' },
      { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 2.5', defaultUnit: 'mm' }
    ],
    defaultSizes: ['2.2 (54mm)', '2.4 (57.2mm)', '2.6 (60.3mm)', '2.8 (63.5mm)', '2.10 (66.7mm)']
  },
  diamond_earring: {
    label: 'Diamond Earrings',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Drop Length', placeholder: 'e.g. 30', defaultUnit: 'mm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 12', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },
  diamond_ring: {
    label: 'Diamond Ring',
    fields: [
      { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 2.0', defaultUnit: 'mm' }
    ],
    defaultSizes: ['10', '12', '14', '16', '18', '20', '22']
  },
  diamond_mangalsutra: {
    label: 'Diamond Mangalsutra',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 45', defaultUnit: 'cm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 12', defaultUnit: 'mm' }
    ],
    defaultSizes: ['10cm', '12cm', '14cm', '16cm', '18cm', '20cm', '18 in', '20 in', 'Standard']
  },
  diamond_mangalsutra_locket: {
    label: 'Diamond Mangalsutra Locket',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 28', defaultUnit: 'mm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 20', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },
  diamond_nose_pin: {
    label: 'Diamond Nose Pin',
    fields: [
      { key: 'width', unitKey: 'width_unit', label: 'Diameter', placeholder: 'e.g. 4', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },

  // Bullion & Articles
  gold_sheet_artwork: {
    label: 'Gold Sheet Art Work',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Frame Length', placeholder: 'e.g. 15', defaultUnit: 'in' },
      { key: 'width', unitKey: 'width_unit', label: 'Frame Width', placeholder: 'e.g. 12', defaultUnit: 'in' }
    ],
    defaultSizes: ['6x8 in', '8x10 in', '10x12 in', '12x15 in', 'Standard']
  },
  silver_article: {
    label: 'Silver Article',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Height', placeholder: 'e.g. 10', defaultUnit: 'cm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 8', defaultUnit: 'cm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large']
  },
  gold_bar: {
    label: 'Gold Bar',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 30', defaultUnit: 'mm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 18', defaultUnit: 'mm' },
      { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 2.0', defaultUnit: 'mm' }
    ],
    defaultSizes: ['1g', '2g', '5g', '10g', '20g', '50g', '100g', 'Standard']
  },
  silver_bar: {
    label: 'Silver Bar',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length', placeholder: 'e.g. 50', defaultUnit: 'mm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 30', defaultUnit: 'mm' },
      { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 3.0', defaultUnit: 'mm' }
    ],
    defaultSizes: ['10g', '20g', '50g', '100g', '250g', '500g', '1000g', 'Standard']
  },
  silver_coin: {
    label: 'Silver Coin',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Diameter', placeholder: 'e.g. 38', defaultUnit: 'mm' },
      { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 2.5', defaultUnit: 'mm' }
    ],
    defaultSizes: ['5g', '10g', '20g', '50g', '100g', 'Standard']
  },

  // Other Piece
  other: {
    label: 'Other Piece',
    fields: [
      { key: 'height', unitKey: 'height_unit', label: 'Length / Height', placeholder: 'e.g. 10', defaultUnit: 'cm' },
      { key: 'width', unitKey: 'width_unit', label: 'Width', placeholder: 'e.g. 5', defaultUnit: 'cm' },
      { key: 'thickness', unitKey: 'thickness_unit', label: 'Thickness', placeholder: 'e.g. 2', defaultUnit: 'mm' }
    ],
    defaultSizes: ['Standard', 'Small', 'Medium', 'Large', 'Adjustable']
  }
};

export default function ProductForm({
  productId,
  onSuccess,
  onCancel,
  initialTab = 'add_product',
  batchProductIds,
  currentBatchPos = 0,
  onBatchNext,
  onBatchPrev,
  isViewOnly = false,
  onEditExisting,
}: {
  productId?: string;
  onSuccess?: () => void;
  onCancel?: () => void;
  initialTab?: 'add_product' | 'push_website';
  batchProductIds?: number[];
  currentBatchPos?: number;
  onBatchNext?: (nextPos: number) => void;
  onBatchPrev?: (prevPos: number) => void;
  isViewOnly?: boolean;
    onEditExisting?: (id: number | string) => void;
}) {
  const router = useRouter();
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);
  const adminUser = useAuthStore((state) => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';

  const [viewMode, setViewMode] = useState<boolean>(Boolean(isViewOnly));

  const { gold22kPct, gold18kPct } = useAdminDataStore();
  const cleanApiBaseUrl = (apiBaseUrl || '').replace(/\/+$/, '');
  const API_BASE_URL = `${cleanApiBaseUrl}/admin_panel`;

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Tab & Push to Website Toggle State
  const [activeFormTab, setActiveFormTab] = useState<'add_product' | 'push_website'>(initialTab || 'add_product');
  const [isPushingWebsite, setIsPushingWebsite] = useState(false);

  const [isOnWebsite, setIsOnWebsite] = useState(false);
  const [isRemovingFromWebsite, setIsRemovingFromWebsite] = useState(false);
  const [isConfirmRemoveOpen, setIsConfirmRemoveOpen] = useState(false);
  const [isConfirmUpdateOpen, setIsConfirmUpdateOpen] = useState(false);

  const [collections, setCollections] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);

  // Direct Collection Quick-Creation States
  const [isAddingCollection, setIsAddingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [isCreatingCollection, setIsCreatingCollection] = useState(false);

  // Product Level States
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [title, setTitle] = useState('');
  const [item, setItem] = useState('');
  const [vendorCode, setVendorCode] = useState('');
  const [sku, setSku] = useState('');
  const [tag, setTag] = useState('');
  const [tagError, setTagError] = useState('');
  const [isCheckingTag, setIsCheckingTag] = useState(false);
  const [tagStatus, setTagStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
    const [duplicateProduct, setDuplicateProduct] = useState<any>(null);
    const [showCompareModal, setShowCompareModal] = useState(false);
  const [slug, setSlug] = useState('');

  // Component-wise Measurement Helpers (Push to Website specifications)
  const updateComponentMeasurement = (compIdx: number, field: string, val: string) => {
    setComponents(prev => prev.map((c, i) => i === compIdx ? { ...c, [field]: val } : c));
  };

  const handleAddCustomMeasurementToComp = (compIdx: number) => {
    setComponents(prev => prev.map((c, i) => {
      if (i !== compIdx) return c;
      const cur = c.custom_measurements || [];
      return { ...c, custom_measurements: [...cur, { name: '', measurement: '' }] };
    }));
  };

  const handleUpdateCustomMeasurementInComp = (compIdx: number, customIdx: number, field: 'name' | 'measurement', val: string) => {
    setComponents(prev => prev.map((c, i) => {
      if (i !== compIdx) return c;
      const cur = [...(c.custom_measurements || [])];
      cur[customIdx] = { ...cur[customIdx], [field]: val };
      return { ...c, custom_measurements: cur };
    }));
  };

  const handleRemoveCustomMeasurementFromComp = (compIdx: number, customIdx: number) => {
    setComponents(prev => prev.map((c, i) => {
      if (i !== compIdx) return c;
      const cur = (c.custom_measurements || []).filter((_, idx) => idx !== customIdx);
      return { ...c, custom_measurements: cur };
    }));
  };

  const parseMeasurementsFromData = (data: any) => {
    const addInfo = Array.isArray(data?.additional_info) ? data.additional_info : [];
    const measSection = addInfo.find((a: any) => a.type === 'measurements' || a.header === 'Measurements & Specifications');
    if (measSection && measSection.raw) {
      if (Array.isArray(measSection.raw.components)) {
        // Component-wise raw specs exist, map them to components
        const rawComps = measSection.raw.components;
        setComponents(prev => prev.map((c, i) => {
          const match = rawComps[i];
          if (!match) return c;
          return {
            ...c,
            length: match.length ?? c.length ?? '',
            length_unit: match.length_unit ?? c.length_unit ?? 'cm',
            breadth: match.breadth ?? c.breadth ?? (c.width || ''),
            breadth_unit: match.breadth_unit ?? c.breadth_unit ?? (c.width_unit || 'mm'),
            height: match.height ?? c.height ?? '',
            height_unit: match.height_unit ?? c.height_unit ?? 'mm',
            thickness: match.thickness ?? c.thickness ?? '',
            thickness_unit: match.thickness_unit ?? c.thickness_unit ?? 'mm',
            sizes: Array.isArray(match.sizes) && match.sizes.length > 0 ? match.sizes : (c.sizes || []),
            custom_measurements: Array.isArray(match.custom) ? match.custom : (c.custom_measurements || [])
          };
        }));
      } else {
        // Legacy single-product fallback: apply to first piece
        setComponents(prev => prev.map((c, i) => {
          if (i === 0) {
            return {
              ...c,
              length: measSection.raw.length || c.length || '',
              length_unit: measSection.raw.length_unit || c.length_unit || 'cm',
              breadth: measSection.raw.breadth || c.breadth || (c.width || ''),
              breadth_unit: measSection.raw.breadth_unit || c.breadth_unit || (c.width_unit || 'mm'),
              height: measSection.raw.height || c.height || '',
              height_unit: measSection.raw.height_unit || c.height_unit || 'mm',
              thickness: measSection.raw.thickness || c.thickness || '',
              thickness_unit: measSection.raw.thickness_unit || c.thickness_unit || 'mm',
              custom_measurements: Array.isArray(measSection.raw.custom) ? measSection.raw.custom : (c.custom_measurements || [])
            };
          }
          return c;
        }));
      }
      setAdditionalInfo(addInfo.filter((a: any) => a.type !== 'measurements' && a.header !== 'Measurements & Specifications'));
    } else {
      setAdditionalInfo(addInfo);
    }
  };

  const getCompiledAdditionalInfo = () => {
    // Compile component-wise specifications & measurements
    const componentSpecs = components.map((comp, idx) => {
      const config = COMPONENT_CONFIGS[comp.component_type] || COMPONENT_CONFIGS.other;
      const compName = comp.name?.trim() || config.label || `Piece #${idx + 1}`;
      
      const len = (comp.length || '').trim();
      const brd = (comp.breadth || comp.width || '').trim();
      const hgt = (comp.height || '').trim();
      const thk = (comp.thickness || '').trim();
      const szs = comp.sizes || [];
      const customs = (comp.custom_measurements || []).filter(c => (c.name || '').trim() || (c.measurement || '').trim());

      const lines: string[] = [];
      if (len) lines.push(`Length: ${len} ${comp.length_unit || 'cm'}`);
      if (brd) lines.push(`Breadth: ${brd} ${comp.breadth_unit || comp.width_unit || 'mm'}`);
      if (hgt) lines.push(`Height: ${hgt} ${comp.height_unit || 'mm'}`);
      if (thk) lines.push(`Thickness: ${thk} ${comp.thickness_unit || 'mm'}`);
      if (szs.length > 0) lines.push(`Available Sizes: ${szs.join(', ')}`);
      customs.forEach(c => {
        if (c.name.trim() && c.measurement.trim()) {
          lines.push(`${c.name.trim()}: ${c.measurement.trim()}`);
        }
      });

      return {
        name: compName,
        component_type: comp.component_type,
        length: len,
        length_unit: comp.length_unit || 'cm',
        breadth: brd,
        breadth_unit: comp.breadth_unit || comp.width_unit || 'mm',
        height: hgt,
        height_unit: comp.height_unit || 'mm',
        thickness: thk,
        thickness_unit: comp.thickness_unit || 'mm',
        sizes: szs,
        custom: customs,
        hasSpecs: lines.length > 0,
        summary: lines.join(' • ')
      };
    });

    const hasAnySpec = componentSpecs.some(c => c.hasSpecs);
    const baseInfo = additionalInfo.filter((a: any) => a.type !== 'measurements' && a.header !== 'Measurements & Specifications');

    if (!hasAnySpec) return baseInfo;

    const htmlParagraphs = componentSpecs
      .filter(c => c.hasSpecs)
      .map(c => `<p><strong>${c.name}:</strong> ${c.summary}</p>`);

    return [
      ...baseInfo,
      {
        header: 'Measurements & Specifications',
        type: 'measurements',
        raw: {
          components: componentSpecs
        },
        description: htmlParagraphs.join('')
      }
    ];
  };

  const [isChecked, setIsChecked] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [checkAgainRequested, setCheckAgainRequested] = useState(false);
  const [isUpdatingCheckedStatus, setIsUpdatingCheckedStatus] = useState(false);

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

  const formRef = React.useRef<HTMLFormElement>(null);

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
      return 'Tag code is duplicate';
    }
    if (str.includes('sku') && (str.includes('duplicate') || str.includes('exist') || str.includes('unique'))) {
      return 'SKU is duplicate';
    }
    if (str.includes('bill') && (str.includes('duplicate') || str.includes('exist') || str.includes('unique'))) {
      return 'Bill number is duplicate';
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

  const checkTagUniqueness = async (tagVal: string) => {
    const clean = tagVal.trim();
    if (!clean) {
      setTagError('');
      setTagStatus('idle');
      return;
    }
    setIsCheckingTag(true);
    setTagStatus('checking');
    try {
      const url = `${API_BASE_URL}/products/check-tag/?tag=${encodeURIComponent(clean)}${productId ? `&exclude_id=${productId}` : ''}`;
      const res = await adminFetch(url, { credentials: 'include' });
      const data = await res.json();
      const exists = data?.exists !== undefined ? Boolean(data.exists) : Boolean(data?.data?.exists);
      if (exists) {
        setTagError('Tag code is duplicate');
        setTagStatus('taken');
      } else {
        setTagError('');
        setTagStatus('available');
      }
    } catch (_) {
      setTagStatus('idle');
    } finally {
      setIsCheckingTag(false);
    }
  };

  // Live tag code check when entered (debounce on typing pause)
  useEffect(() => {
    const clean = tag.trim();
    if (!clean) {
      setTagError('');
      setTagStatus('idle');
      return;
    }
    setIsCheckingTag(true);
    setTagStatus('checking');
    const timer = setTimeout(() => {
      checkTagUniqueness(clean);
    }, 400);

    return () => clearTimeout(timer);
  }, [tag, API_BASE_URL, productId]);

  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [availability, setAvailability] = useState('1');
  const [availabilityStatus, setAvailabilityStatus] = useState('in_stock');
  const [expectedDeliveryTime, setExpectedDeliveryTime] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState<{ header: string; description: string; type?: string; raw?: any }[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [existingImages, setExistingImages] = useState<string[]>([]);
  const [imageMetadata, setImageMetadata] = useState<{ zoom: number | string; x: number; y: number }[]>([]);
  const [primaryImageIndex, setPrimaryImageIndex] = useState<number | null>(null);
  const [imageStatus, setImageStatus] = useState<'not_taken' | 'taken_not_uploaded' | 'uploaded'>('not_taken');

  // Gemstone suggestions loaded dynamically from database across other products
  const [stoneSuggestions, setStoneSuggestions] = useState<{
    stone_names: string[];
    purities: string[];
    presets: { stone_name: string; purity: string; rate_per_carat: string; flat_rate: string }[];
  }>({
    stone_names: [
      'Natural Diamond', 'Lab Grown Diamond', 'Moissanite', 'Emerald',
      'Ruby', 'Blue Sapphire', 'Yellow Sapphire', 'Polki', 'Pearl',
      'Cubic Zirconia (CZ)', 'Navratna', 'Topaz', 'Amethyst'
    ],
    purities: [],
    presets: []
  });

  useEffect(() => {
    const loadStoneSuggestions = async () => {
      try {
        const res = await adminFetch(`${apiBaseUrl}/products/stone-suggestions/`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.stone_names) {
            setStoneSuggestions({
              stone_names: data.stone_names || [],
              purities: data.purities || [],
              presets: data.presets || []
            });
          }
        }
      } catch (e) {}
    };
    loadStoneSuggestions();
  }, [apiBaseUrl]);


  // Component Level States
  const [components, setComponents] = useState<ProductComponentItem[]>([
    {
      tag: '',
      name: 'Necklace',
      component_type: 'necklace',
      metal_type: 'gold',
      purity: '22K',
      huid: '',
      gross_weight: '',
      weight: '',
      length: '',
      length_unit: 'cm',
      breadth: '',
      breadth_unit: 'mm',
      height: '',
      height_unit: 'cm',
      width: '',
      width_unit: 'cm',
      thickness: '',
      thickness_unit: 'mm',
      making_charge_type: 'flat',
      making_charge_percent: '',
      addon_price: '',
      sizes: [],
      custom_measurements: [],
      stones: []
    }
  ]);

  // Check whether Product Tag Code and/or Piece Tag Codes are entered
  const cleanTagStr = tag.trim().toUpperCase();
  const hasProductTag = Boolean(cleanTagStr);
  const hasPieceTags = useMemo(() => {
    return components.some(c => Boolean(c.tag && c.tag.trim().length > 0));
  }, [components]);
  const hasBothTags = hasProductTag && hasPieceTags;
  const effectiveTagStatus: 'idle' | 'checking' | 'available' | 'taken' = hasBothTags ? 'taken' : tagStatus;
  const effectiveTagError: string = hasBothTags
    ? 'Cannot enter both Product Tag Code and Piece Tag Code. Please enter only one.'
    : tagError;

  // Calculations across components
  const totalWeight = useMemo(() => {
    return components.reduce((sum, c) => sum + (parseFloat(c.weight) || 0), 0);
  }, [components]);

  const totalAddonPrice = useMemo(() => {
    return components.reduce((sum, c) => sum + (parseFloat(c.addon_price) || 0), 0);
  }, [components]);

  // Gemstones & Diamonds Summary
  const totalStonesSummary = useMemo(() => {
    let count = 0;
    let carats = 0;
    let price = 0;
    components.forEach(c => {
      (c.stones || []).forEach(s => {
        count += parseInt(s.quantity as string) || 1;
        carats += parseFloat(s.weight) || 0;
        price += parseFloat(s.price) || 0;
      });
    });
    return { count, carats, price };
  }, [components]);

  // Quick Direct Collection Creation Handler
  const handleQuickCreateCollection = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newCollectionName.trim();
    if (!trimmed) {
      toast.error('Collection name cannot be empty');
      return;
    }
    if (!canEdit) {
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
        // Add to local state
        setCollections(prev => [...prev, createdCol]);
        // Sync with global store if available
        try {
          const curStoreCols = useAdminDataStore.getState().collections;
          useAdminDataStore.getState().setCollections([...curStoreCols, createdCol]);
        } catch (_) {}
        // Automatically select for this product
        setSelectedCollections(prev => [...prev, createdCol.id.toString()]);
        // Reset and close
        setNewCollectionName('');
        setIsAddingCollection(false);
      } else {
        const err = jsonRes.error || jsonRes.message || (typeof createdCol === 'object' ? JSON.stringify(createdCol) : 'Failed to create collection');
        toast.error(`Error: ${err}`);
      }
    } catch (err) {
      console.error(err);
      toast.error('Network error creating collection');
    } finally {
      setIsCreatingCollection(false);
    }
  };

  const handleMarkChecked = async () => {
    setIsChecked(true);
    const nowIso = new Date().toISOString();
    setCheckedAt(nowIso);
    setCheckAgainRequested(true);
    if (productId) {
      setIsUpdatingCheckedStatus(true);
      try {
        const res = await adminFetch(`${API_BASE_URL}/products/${productId}/toggle-checked/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'check_again', is_checked: true })
        });
        const data = await res.json();
        if (res.ok) {
          const newIso = data.checked_at || nowIso;
          setCheckedAt(newIso);
          useAdminDataStore.getState().updateProductInStore({
            id: Number(productId),
            is_checked: true,
            checked_at: newIso
          });
        }
      } catch (_) {} finally {
        setIsUpdatingCheckedStatus(false);
      }
    }
    toast.success('Marked as checked ✓');
  };

  const handleCheckAgain = async () => {
    const nowIso = new Date().toISOString();
    setCheckedAt(nowIso);
    setCheckAgainRequested(true);
    if (productId) {
      setIsUpdatingCheckedStatus(true);
      try {
        const res = await adminFetch(`${API_BASE_URL}/products/${productId}/toggle-checked/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'check_again', is_checked: true })
        });
        const data = await res.json();
        if (res.ok) {
          const newIso = data.checked_at || nowIso;
          setCheckedAt(newIso);
          useAdminDataStore.getState().updateProductInStore({
            id: Number(productId),
            is_checked: true,
            checked_at: newIso
          });
        }
      } catch (_) {} finally {
        setIsUpdatingCheckedStatus(false);
      }
    }
    toast.success('Checked date updated ✓');
  };

  const handleRevertChecked = async () => {
    setIsChecked(false);
    setCheckedAt(null);
    setCheckAgainRequested(false);
    if (productId) {
      setIsUpdatingCheckedStatus(true);
      try {
        const res = await adminFetch(`${API_BASE_URL}/products/${productId}/toggle-checked/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'revert', is_checked: false })
        });
        if (res.ok) {
          useAdminDataStore.getState().updateProductInStore({
            id: Number(productId),
            is_checked: false,
            checked_at: null
          });
        }
      } catch (_) {} finally {
        setIsUpdatingCheckedStatus(false);
      }
    }
    toast.success('Checked status reverted');
  };

  const handleRemoveFromWebsite = () => {
    if (!productId) {
      setIsOnWebsite(false);
      toast.success('Website push cancelled');
      return;
    }
    setIsConfirmRemoveOpen(true);
  };

  const executeRemoveFromWebsite = async () => {
    setIsConfirmRemoveOpen(false);
    setIsRemovingFromWebsite(true);
    const toastId = toast.loading('Removing product from website...');
    try {
      const res = await adminFetch(`${API_BASE_URL}/products/${productId}/remove-website/`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setIsOnWebsite(false);
        useAdminDataStore.getState().updateProductInStore({
          id: Number(productId),
          is_on_website: false,
        });
        toast.success(data.message || 'Product removed from website successfully!', { id: toastId });
      } else {
        toast.error(data.error || data.message || 'Failed to remove from website', { id: toastId });
      }
    } catch (err: any) {
      toast.error(`Error: ${err.message || 'Network request failed'}`, { id: toastId });
    } finally {
      setIsRemovingFromWebsite(false);
    }
  };

  const executeDirectSyncWebsite = async () => {
    setIsConfirmUpdateOpen(false);
    try {
      setIsPushingWebsite(true);
      const toastId = toast.loading('Syncing latest product data to website...');
      const res = await adminFetch(`${API_BASE_URL}/products/${productId}/push-website/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(data.message || 'Website data updated successfully!', { id: toastId });
      } else {
        toast.error(data.error || 'Failed to update website', { id: toastId });
      }
    } catch (e: any) {
      toast.error(e?.message || 'Error updating website');
    } finally {
      setIsPushingWebsite(false);
    }
  };

  // Component management handlers
  const addComponent = (type: string = 'other', defaultName?: string) => {
    const config = COMPONENT_CONFIGS[type] || COMPONENT_CONFIGS.other;
    const name = defaultName || config.label;
    setComponents(prev => [
      ...prev,
      {
        tag: '',
        name,
        component_type: type,
        metal_type: prev.length > 0 ? prev[0].metal_type : 'gold',
        purity: prev.length > 0 ? prev[0].purity : '22K',
        huid: '',
        gross_weight: '',
        weight: '',
        length: '',
        length_unit: 'cm',
        breadth: '',
        breadth_unit: 'mm',
        height: '',
        height_unit: config.fields.find(f => f.key === 'height')?.defaultUnit || 'mm',
        width: '',
        width_unit: config.fields.find(f => f.key === 'width')?.defaultUnit || 'mm',
        thickness: '',
        thickness_unit: config.fields.find(f => f.key === 'thickness')?.defaultUnit || 'mm',
        making_charge_type: 'flat',
        making_charge_percent: '',
        addon_price: '0',
        sizes: [],
        custom_measurements: [],
        stones: []
      }
    ]);
    toast.success(`Added ${name} to suite`);
  };

  const removeComponent = (index: number) => {
    if (components.length <= 1) {
      toast.error('At least one piece component is required for a product');
      return;
    }
    const removedName = components[index].name;
    setComponents(prev => prev.filter((_, idx) => idx !== index));
    toast.success(`Removed "${removedName}"`);
  };

  const duplicateComponent = (index: number) => {
    const comp = components[index];
    const baseName = comp.name.replace(/\s*\(Copy\)/g, '').replace(/\s*\(Piece\s*\d+\)/g, '').trim();
    const clone: ProductComponentItem = {
      ...comp,
      id: undefined, // Fresh copy
      tag: '', // Reset tag for clone - each piece needs its own tag or blank
      huid: '', // Reset HUID for clone - HUID must always be unique!
      name: `${baseName} (Piece ${components.length + 1})`,
      length: comp.length || '',
      length_unit: comp.length_unit || 'cm',
      breadth: comp.breadth || '',
      breadth_unit: comp.breadth_unit || 'mm',
      height: comp.height || '',
      height_unit: comp.height_unit || 'mm',
      width: comp.width || '',
      width_unit: comp.width_unit || 'mm',
      thickness: comp.thickness || '',
      thickness_unit: comp.thickness_unit || 'mm',
      sizes: [...(comp.sizes || [])],
      custom_measurements: (comp.custom_measurements || []).map(m => ({ ...m })),
      stones: (comp.stones || []).map(s => ({ ...s, id: undefined })),
      is_billed: false,
      bill_number: '',
      billed_at: ''
    };
    setComponents(prev => {
      const next = [...prev];
      next.splice(index + 1, 0, clone);
      return next;
    });
    toast.success(`Duplicated "${comp.name}" (HUID reset for uniqueness)`);
  };

  const moveComponent = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= components.length) return;
    setComponents(prev => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[targetIndex];
      next[targetIndex] = temp;
      return next;
    });
  };

  const updateComponent = (index: number, field: keyof ProductComponentItem, value: any) => {
    setComponents(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  // Sizes handlers
  const addSizeToComponent = (compIndex: number, sizeVal: string) => {
    const trimmed = sizeVal.trim();
    if (!trimmed) return;
    setComponents(prev => {
      const updated = [...prev];
      const curSizes = updated[compIndex].sizes || [];
      if (!curSizes.includes(trimmed)) {
        updated[compIndex] = { ...updated[compIndex], sizes: [...curSizes, trimmed] };
      }
      return updated;
    });
  };

  const removeSizeFromComponent = (compIndex: number, sizeIndex: number) => {
    setComponents(prev => {
      const updated = [...prev];
      const curSizes = [...(updated[compIndex].sizes || [])];
      curSizes.splice(sizeIndex, 1);
      updated[compIndex] = { ...updated[compIndex], sizes: curSizes };
      return updated;
    });
  };

  // Stones handlers per component
  const addStoneToComponent = (compIndex: number) => {
    setComponents(prev => {
      const updated = [...prev];
      const curStones = updated[compIndex].stones || [];
      const defaultStoneName = (stoneSuggestions?.stone_names && stoneSuggestions.stone_names.length > 0)
        ? stoneSuggestions.stone_names[0]
        : 'Natural Diamond';
      updated[compIndex] = {
        ...updated[compIndex],
        stones: [
          ...curStones,
          {
            stone_name: defaultStoneName,
            purity: 'A+',
            quantity: '1',
            weight: '',
            weight_unit: 'cts',
            rate_per_carat: '',
            flat_rate: '',
            price: '0'
          }
        ]
      };
      return updated;
    });
  };

  const updateStoneInComponent = (compIndex: number, stoneIndex: number, field: keyof ComponentStone, value: string) => {
    setComponents(prev => {
      const updated = [...prev];
      const curStones = [...(updated[compIndex].stones || [])];
      const currentStone = { ...curStones[stoneIndex], [field]: value };

      // Flat rate vs Rate/ct calculation:
      // If flat_rate is entered (> 0): Price = Flat Rate
      // When flat_rate is absent / empty / 0: Price = Weight (cts) * Rate per carat (₹/ct)
      const currentFlat = parseFloat(field === 'flat_rate' ? value : currentStone.flat_rate || '0') || 0;
      const currentWeight = parseFloat(field === 'weight' ? value : currentStone.weight || '0') || 0;
      const currentRate = parseFloat(field === 'rate_per_carat' ? value : currentStone.rate_per_carat || '0') || 0;

      if (field === 'flat_rate') {
        if (currentFlat > 0) {
          currentStone.price = currentFlat.toFixed(2);
        } else if (currentWeight > 0 && currentRate > 0) {
          currentStone.price = (currentWeight * currentRate).toFixed(2);
        } else {
          currentStone.price = '0';
        }
      } else if (field === 'weight' || field === 'rate_per_carat') {
        if (currentFlat > 0) {
          currentStone.price = currentFlat.toFixed(2);
        } else if (currentWeight > 0 && currentRate > 0) {
          currentStone.price = (currentWeight * currentRate).toFixed(2);
        } else {
          currentStone.price = '0';
        }
      }

      curStones[stoneIndex] = currentStone;
      updated[compIndex] = { ...updated[compIndex], stones: curStones };
      return updated;
    });
  };

  const removeStoneFromComponent = (compIndex: number, stoneIndex: number) => {
    setComponents(prev => {
      const updated = [...prev];
      const curStones = [...(updated[compIndex].stones || [])];
      curStones.splice(stoneIndex, 1);
      updated[compIndex] = { ...updated[compIndex], stones: curStones };
      return updated;
    });
  };



  // Load existing data or draft
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        let colsData: any[] = [];
        const colRes = await adminFetch(`${API_BASE_URL}/collections/?page=1&page_size=100`, { credentials: 'include' });
        if (colRes.ok) {
          const colData = await colRes.json();
          colsData = colData.data?.results || colData.data || [];
          setCollections(colsData);
        }

        const catRes = await adminFetch(`${API_BASE_URL}/categories/?page=1&page_size=100`, { credentials: 'include' });
        if (catRes.ok) {
          const catData = await catRes.json();
          const catsData = catData.data?.results || catData.data || [];
          setCategories(catsData);
        }

        if (productId) {
          const prodRes = await adminFetch(`${API_BASE_URL}/products/${productId}/`, { credentials: 'include' });
          if (prodRes.ok) {
            const _resData = await prodRes.json();
            const prod = _resData.success !== undefined ? _resData.data : _resData;

            let collectionIds: string[] = [];
            if (prod.collections && Array.isArray(prod.collections)) {
              collectionIds = prod.collections.map((id: any) => (typeof id === 'object' ? id.id.toString() : id.toString()));
            }
            setSelectedCollections(collectionIds);
            
            setTitle(prod.title || '');
            setItem(prod.item || '');
            setVendorCode(prod.vendor_code || '');
            setIsOnWebsite(Boolean(prod.is_on_website));
            setSelectedCategory(prod.category ? (typeof prod.category === 'object' ? prod.category.id.toString() : prod.category.toString()) : '');

            setIsChecked(Boolean(prod.is_checked));
            setCheckedAt(prod.checked_at || null);
            setCheckAgainRequested(false);
            setSku(prod.sku || '');
            
            // Check if any component has an individual tag
            const loadedComps = Array.isArray(prod.components) ? prod.components : [];
            const hasDistinctPieceTags = loadedComps.some((c: any) => c.tag && c.tag.trim());
            
            // Only populate top-level tag if it wasn't just a fallback synthesized from piece #1 tag
            if (hasDistinctPieceTags && loadedComps.length > 0 && prod.tag === loadedComps[0]?.tag) {
              setTag('');
            } else {
              setTag(prod.tag || '');
            }
            setSlug(prod.slug || '');
            setShortDescription(prod.short_description || '');
            setDescription(prod.description || '');
            setAvailability(prod.availability_in_stock?.toString() || '0');
            setAvailabilityStatus(prod.availability_status || 'in_stock');
            setExpectedDeliveryTime(prod.expected_delivery_time || '');
            
            // Extract raw component specs and measurements from additional_info if present
            const addInfo = Array.isArray(prod?.additional_info) ? prod.additional_info : [];
            const measSection = addInfo.find((a: any) => a.type === 'measurements' || a.header === 'Measurements & Specifications');
            const rawComps = (measSection?.raw?.components && Array.isArray(measSection.raw.components))
              ? measSection.raw.components
              : [];
            setAdditionalInfo(addInfo.filter((a: any) => a.type !== 'measurements' && a.header !== 'Measurements & Specifications'));

            setFiles([]); 
            
            const imgs = prod.images || [];
            setExistingImages(imgs);
            setImageStatus(prod.image_status || (imgs.length > 0 ? 'uploaded' : 'not_taken'));
            let meta = prod.image_metadata || [];
            if (typeof meta === 'string') {
              try { meta = JSON.parse(meta); } catch (e) { meta = []; }
            }
            if (!Array.isArray(meta)) meta = [];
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
              primIndex = 0;
            }
            setPrimaryImageIndex(primIndex);

            // Populate components with sizes and custom measurements preserved
            if (prod.components && Array.isArray(prod.components) && prod.components.length > 0) {
              setComponents(prod.components.map((c: any, i: number) => {
                const rawMatch = rawComps[i] || (i === 0 && measSection?.raw && !measSection.raw.components ? measSection.raw : null);

                const loadedSizes = (Array.isArray(c.sizes) && c.sizes.length > 0)
                  ? c.sizes
                  : (Array.isArray(rawMatch?.sizes) && rawMatch.sizes.length > 0 ? rawMatch.sizes : []);

                const loadedCustom = (Array.isArray(c.custom_measurements) && c.custom_measurements.length > 0)
                  ? c.custom_measurements
                  : (Array.isArray(rawMatch?.custom) ? rawMatch.custom : []);

                return {
                  id: c.id,
                  tag: c.tag || '',
                  name: c.name || '',
                  component_type: c.component_type || 'other',
                  metal_type: c.metal_type || prod.metal_type || 'gold',
                  purity: c.purity || prod.purity || '22K',
                  huid: c.huid || '',
                  gross_weight: c.gross_weight !== undefined && c.gross_weight !== null ? c.gross_weight.toString() : '',
                  weight: c.weight !== undefined && c.weight !== null ? c.weight.toString() : '',
                  length: c.length !== undefined && c.length !== null ? c.length.toString() : (rawMatch?.length || (c.height !== undefined && c.height !== null ? c.height.toString() : '')),
                  length_unit: c.length_unit || rawMatch?.length_unit || 'cm',
                  breadth: c.breadth !== undefined && c.breadth !== null ? c.breadth.toString() : (rawMatch?.breadth || (c.width !== undefined && c.width !== null ? c.width.toString() : '')),
                  breadth_unit: c.breadth_unit || rawMatch?.breadth_unit || c.width_unit || 'mm',
                  height: c.height !== undefined && c.height !== null ? c.height.toString() : (rawMatch?.height || ''),
                  height_unit: c.height_unit || rawMatch?.height_unit || 'mm',
                  width: c.width !== undefined && c.width !== null ? c.width.toString() : (rawMatch?.breadth || ''),
                  width_unit: c.width_unit || rawMatch?.breadth_unit || 'mm',
                  thickness: c.thickness !== undefined && c.thickness !== null ? c.thickness.toString() : (rawMatch?.thickness || ''),
                  thickness_unit: c.thickness_unit || rawMatch?.thickness_unit || 'mm',
                  making_charge_type: c.making_charge_type || 'flat',
                  making_charge_percent: c.making_charge_percent !== undefined && c.making_charge_percent !== null ? c.making_charge_percent.toString() : '',
                  addon_price: c.addon_price !== undefined && c.addon_price !== null ? c.addon_price.toString() : '0',
                  sizes: loadedSizes,
                  custom_measurements: loadedCustom,
                  is_billed: Boolean(c.is_billed),
                  bill_number: c.bill_number ? String(c.bill_number) : '',
                  billed_at: c.billed_at || '',
                  stones: Array.isArray(c.stones) ? c.stones.map((s: any) => {
                    const sWeight = s.weight !== undefined && s.weight !== null ? s.weight.toString() : '';
                    const sPrice = s.price !== undefined && s.price !== null ? s.price.toString() : '0';
                    let sRate = s.rate_per_carat !== undefined && s.rate_per_carat !== null ? s.rate_per_carat.toString() : '';
                    if (!sRate && parseFloat(sWeight) > 0 && parseFloat(sPrice) > 0) {
                      sRate = (parseFloat(sPrice) / parseFloat(sWeight)).toFixed(2);
                    }
                    return {
                      id: s.id,
                      stone_name: s.stone_name || '',
                      purity: s.purity || '',
                      quantity: s.quantity !== undefined && s.quantity !== null ? s.quantity.toString() : '1',
                      weight: sWeight,
                      weight_unit: s.weight_unit || 'cts',
                      rate_per_carat: sRate,
                      flat_rate: s.flat_rate !== undefined && s.flat_rate !== null ? s.flat_rate.toString() : '',
                      price: sPrice
                    };
                  }) : []
                };
              }));
            } else {
              // Legacy fallback
              const catName = (prod.category_name || '').toLowerCase();
              let cType = 'necklace';
              if (catName.includes('ring')) cType = 'ring';
              else if (catName.includes('bracelet')) cType = 'bracelet';
              else if (catName.includes('bangle')) cType = 'bangle';
              else if (catName.includes('earring')) cType = 'earring';
              else if (catName.includes('pendant')) cType = 'pendant';

              const loadedSizes = Array.isArray(rawComps[0]?.sizes) && rawComps[0].sizes.length > 0
                ? rawComps[0].sizes
                : (Array.isArray(measSection?.raw?.sizes) ? measSection.raw.sizes : ['Standard']);
              const loadedCustom = Array.isArray(rawComps[0]?.custom)
                ? rawComps[0].custom
                : (Array.isArray(measSection?.raw?.custom) ? measSection.raw.custom : []);

              setComponents([{
                name: prod.title || 'Main Piece',
                component_type: cType,
                metal_type: prod.metal_type || 'gold',
                purity: prod.purity || '22K',
                weight: prod.weight ? prod.weight.toString() : '',
                height: prod.length ? prod.length.toString() : '',
                width: prod.breadth ? prod.breadth.toString() : '',
                thickness: prod.thickness ? prod.thickness.toString() : '',
                addon_price: prod.addon_price ? prod.addon_price.toString() : '0',
                sizes: loadedSizes,
                custom_measurements: loadedCustom,
                stones: Array.isArray(prod.stones) ? prod.stones.map((s: any) => ({
                  id: s.id,
                  stone_name: s.stone_name || '',
                  quantity: s.quantity !== undefined && s.quantity !== null ? s.quantity.toString() : '1',
                  weight: s.weight !== undefined && s.weight !== null ? s.weight.toString() : '',
                  weight_unit: s.weight_unit || 'cts',
                  price: s.price !== undefined && s.price !== null ? s.price.toString() : '0'
                })) : []
              }]);
            }
          }
        } else {
          // When creating a new product from scratch, reset every field to fresh empty state
          setTitle('');
          setItem('');
          setVendorCode('');
          setIsOnWebsite(false);

          setIsChecked(false);
          setCheckedAt(null);
          setCheckAgainRequested(false);
          setSku('');
          setTag('');
          setSlug('');
          setShortDescription('');
          setDescription('');
          setAvailability('0');
          setAvailabilityStatus('in_stock');
          setExpectedDeliveryTime('');
          setSelectedCollections([]);
          setSelectedCategory('');
          setFiles([]);
          setExistingImages([]);
          setImageMetadata([]);
          setPrimaryImageIndex(null);
          setAdditionalInfo([]);
          setComponents([
            {
              name: 'Jewellery Piece',
              component_type: 'necklace',
              metal_type: 'gold',
              purity: '22K',
              huid: '',
              gross_weight: '',
              weight: '',
              height: '',
              height_unit: 'cm',
              width: '',
              width_unit: 'cm',
              thickness: '',
              thickness_unit: 'mm',
              making_charge_type: 'flat',
              making_charge_percent: '',
              addon_price: '0',
              sizes: [],
              stones: []
            }
          ]);
          try {
            if (typeof window !== 'undefined') {
              localStorage.removeItem('bullionkart_product_draft_v3');
              localStorage.removeItem('bullionkart_product_draft');
            }
          } catch (e) {}
        }
      } catch (error) {
        console.error('Failed to load data', error);
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [API_BASE_URL, productId]);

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

  const handleSubmitProduct = async (e?: React.FormEvent, andPushWebsite: boolean = false) => {
    if (e) e.preventDefault();

    if (!canEdit) {
      toast.error('You have View Only access. You cannot modify or save products.');
      return;
    }
    
    const pieceTags = components.map(c => (c.tag || '').trim()).filter(Boolean);
    const setTagClean = tag.trim();

    if (!setTagClean && pieceTags.length === 0) {
      toast.error('Tag code is required');
      return;
    }

    if (tagError) {
      toast.error(tagError);
      return;
    }

    // Validate that Piece Tag Codes are unique across pieces
    const seenPieceTags = new Set<string>();
    for (let cIdx = 0; cIdx < components.length; cIdx++) {
      const pTag = (components[cIdx].tag || '').trim();
      if (pTag) {
        const upper = pTag.toUpperCase();
        if (seenPieceTags.has(upper)) {
          toast.error(`Duplicate piece tag code "${pTag}" detected in piece #${cIdx + 1}. Each piece tag must be unique.`);
          return;
        }
        seenPieceTags.add(upper);
        if (setTagClean && setTagClean.toUpperCase() === upper) {
          toast.error(`Piece #${cIdx + 1} tag code "${pTag}" matches the set tag code. Please use distinct tag codes.`);
          return;
        }
      }
    }

    if (hasBothTags) {
      toast.error('Cannot enter both Product Tag Code and Piece Tag Code. Please enter only one.');
      return;
    }

    if (effectiveTagStatus === 'taken' || effectiveTagError) {
      toast.error(effectiveTagError || 'Tag code is already taken. Please enter a unique tag.');
      return;
    }

    // Validate that piece tags are unique across sibling pieces
    const seenPieceTagsInForm = new Set<string>();
    for (let cIdx = 0; cIdx < components.length; cIdx++) {
      const c = components[cIdx];
      const pTag = (c.tag || '').trim();
      if (!pTag) continue;
      const pTagUpper = pTag.toUpperCase();
      if (seenPieceTagsInForm.has(pTagUpper)) {
        toast.error(`Duplicate Piece Tag '${pTag}' detected across pieces. Each piece tag must be unique.`);
        return;
      }
      seenPieceTagsInForm.add(pTagUpper);
    }

    // Validate that Gross Weight and Net Weight cannot be zero or empty
    for (let cIdx = 0; cIdx < components.length; cIdx++) {
      const c = components[cIdx];
      const gwt = parseFloat(c.gross_weight || c.weight || '0') || 0;
      const nwt = parseFloat(c.weight || '0') || 0;
      const pieceLabel = c.name?.trim() ? `Piece "${c.name}"` : `Piece #${cIdx + 1}`;

      if (gwt <= 0) {
        toast.error(`Gross weight cannot be 0 for ${pieceLabel}. Please enter a valid gross weight.`);
        return;
      }
      if (nwt <= 0) {
        toast.error(`Net weight cannot be 0 for ${pieceLabel}. Please enter a valid net weight.`);
        return;
      }
      if (nwt > gwt) {
        toast.error(`Net weight (${nwt.toFixed(3)}g) cannot exceed gross weight (${gwt.toFixed(3)}g) for ${pieceLabel}.`);
        return;
      }
    }

    // Validate that gemstone names are never blank if stones are added
    for (let cIdx = 0; cIdx < components.length; cIdx++) {
      const c = components[cIdx];
      const stones = c.stones || [];
      for (let sIdx = 0; sIdx < stones.length; sIdx++) {
        const s = stones[sIdx];
        if (!s.stone_name || !s.stone_name.trim()) {
          toast.error(`Gemstone name is required for Stone #${sIdx + 1} in piece "${c.name || `Piece ${cIdx + 1}`}". Please enter or select a gemstone name.`);
          return;
        }
      }
    }

    // Validate that HUIDs are unique across pieces in this product (including multiple HUIDs in a pair)
    const enteredHuids: string[] = [];
    components.forEach(c => {
      const parts = (c.huid || '').replace(/;/g, ',').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
      enteredHuids.push(...parts);
    });
    const duplicateHuids = enteredHuids.filter((h, idx) => enteredHuids.indexOf(h) !== idx);
    if (duplicateHuids.length > 0) {
      toast.error(`Duplicate HUID "${duplicateHuids[0]}" detected across pieces. Each piece must have a unique HUID.`);
      return;
    }
    
    setIsSubmitting(true);
    if (andPushWebsite) {
      setIsPushingWebsite(true);
    }
    if (productId) {
      useAdminDataStore.getState().setUpdatingProduct(true, `Updating Product #${productId}...`);
    } else {
      useAdminDataStore.getState().setSavingProduct(true, 'Publishing New Product...');
    }
        try {
      const formData = new FormData();
      if (selectedCollections.length === 0) {
        formData.append('collections', '');
      } else {
        selectedCollections.forEach(c => formData.append('collections', c));
      }

      const finalTag = setTagClean || pieceTags[0] || '';
      const firstCompName = components[0]?.name?.trim() || '';
      const finalItem = firstCompName;
      const finalTitle = title.trim();
      const finalSku = sku.trim();
      const finalSlug = slug.trim();
      const finalDescription = description.trim();

      formData.append('title', finalTitle);
      formData.append('item', finalItem);
      formData.append('vendor_code', vendorCode.trim());
      formData.append('sku', finalSku);
      formData.append('tag', finalTag);
      formData.append('slug', finalSlug);
      formData.append('short_description', shortDescription.trim());
      formData.append('description', finalDescription);
      const stockQty = parseInt(availability) || 0;
      const computedAvailabilityStatus = stockQty > 0 ? 'in_stock' : 'out_of_stock';
      formData.append('availability_in_stock', stockQty.toString());
      formData.append('quantity', stockQty.toString());
      formData.append('availability_status', computedAvailabilityStatus);
      
      const shouldPushWebsite = andPushWebsite || (Boolean(productId) && isOnWebsite);
      formData.append('is_on_website', shouldPushWebsite ? 'true' : 'false');
      if (andPushWebsite) {
        formData.append('push_website_now', 'true');
      }
      formData.append('is_on_database', 'true');

      formData.append('is_checked', isChecked ? 'true' : 'false');
      if (checkAgainRequested) formData.append('check_again', 'true');
      formData.append('image_status', imageStatus);
      
      // Top-level aggregates for backward compatibility
      formData.append('weight', totalWeight.toFixed(3));
      formData.append('addon_price', totalAddonPrice.toFixed(2));
      if (components.length > 0) {
        formData.append('metal_type', components[0].metal_type || 'gold');
        formData.append('purity', components[0].purity || '22K');
      }

      // Format components with nested stones
      const formattedComponents = components.map((comp, idx) => {
        const p = parseFloat(comp.making_charge_percent || '0') || 0;
        const f = parseFloat(comp.addon_price || '0') || 0;
        const mkgType = (p > 0 && f > 0) ? 'both' : (p > 0 ? 'percent' : 'flat');
        return {
          id: comp.id,
          tag: (comp.tag || '').trim(),
          huid: (comp.huid || '').trim() || null,
          name: comp.name?.trim() || `Piece ${idx + 1}`,
          component_type: comp.component_type || 'other',
          metal_type: comp.metal_type || 'gold',
          purity: (comp.purity || '').trim() || '22K',
          gross_weight: (() => {
            const gw = parseFloat(comp.gross_weight as string);
            const w = parseFloat(comp.weight as string) || 0;
            return (!isNaN(gw) && gw > 0) ? gw : w;
          })(),
          weight: parseFloat(comp.weight as string) || 0,
          height: (comp.height && String(comp.height).trim()) 
            ? parseFloat(comp.height) 
            : (comp.length && String(comp.length).trim() ? parseFloat(comp.length) : null),
          height_unit: comp.height_unit || comp.length_unit || 'mm',
          width: (comp.width && String(comp.width).trim()) 
            ? parseFloat(comp.width) 
            : (comp.breadth && String(comp.breadth).trim() ? parseFloat(comp.breadth) : null),
          width_unit: comp.width_unit || comp.breadth_unit || 'mm',
          thickness: comp.thickness ? parseFloat(comp.thickness) : null,
          thickness_unit: comp.thickness_unit || 'mm',
          making_charge_type: mkgType,
          making_charge_percent: p > 0 ? p : null,
          addon_price: f,
          sizes: comp.sizes || [],
          order: idx,
          stones: (comp.stones || [])
            .filter(s => s.stone_name && s.stone_name.trim() !== '')
            .map(s => {
              const flatRateVal = parseFloat(s.flat_rate as string) || 0;
              const weightVal = parseFloat(s.weight as string) || 0;
              const rateVal = parseFloat(s.rate_per_carat as string) || 0;
              let priceVal = parseFloat(s.price as string) || 0;
              if (flatRateVal > 0) {
                priceVal = flatRateVal;
              } else if (weightVal > 0 && rateVal > 0) {
                priceVal = weightVal * rateVal;
              }

              return {
                id: s.id,
                stone_name: s.stone_name.trim(),
                purity: (s.purity || '').trim(),
                quantity: parseInt(s.quantity as string) || 1,
                weight: weightVal,
                weight_unit: s.weight_unit || 'cts',
                rate_per_carat: rateVal,
                flat_rate: flatRateVal,
                price: priceVal,
              };
            })
        };
      });
      formData.append('components', JSON.stringify(formattedComponents));

      formData.append('additional_info', JSON.stringify(getCompiledAdditionalInfo()));
      formData.append('existing_images', JSON.stringify(existingImages));
      
      const cleanMetadata = imageMetadata.map(meta => {
        let val = parseFloat(meta.zoom as string);
        if (isNaN(val) || val < 0.3) val = 0.3;
        if (val > 5.0) val = 5.0;
        return { zoom: val, x: meta.x || 0, y: meta.y || 0 };
      });
      formData.append('image_metadata', JSON.stringify(cleanMetadata));
      
      let cleanPrimaryIndex = primaryImageIndex;
      if (cleanPrimaryIndex === null && (files.length > 0 || existingImages.length > 0)) {
        cleanPrimaryIndex = 0;
      }
      if (cleanPrimaryIndex !== null) {
        formData.append('primary_image_index', cleanPrimaryIndex.toString());
      }
      
      files.forEach((file) => {
        formData.append('images', file);
      });

      const url = productId ? `${API_BASE_URL}/products/${productId}/` : `${API_BASE_URL}/products/`;
      const method = productId ? 'PUT' : 'POST';

      const res = await adminFetch(url, {
        method,
        credentials: 'include',
        body: formData,
      });

      let _resData: any = {};
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        try {
          _resData = await res.json();
        } catch {
          _resData = {};
        }
      } else {
        const rawText = await res.text();
        const cleanText = rawText.replace(/<style[\s\S]*?<\/style>/gi, '')
                                 .replace(/<script[\s\S]*?<\/script>/gi, '')
                                 .replace(/<[^>]+>/g, ' ')
                                 .replace(/\s+/g, ' ')
                                 .trim();
        if (!res.ok) {
          throw new Error(`Server returned error (${res.status}): ${cleanText.slice(0, 150) || 'Unknown error'}`);
        }
        _resData = { message: cleanText };
      }
      const data = _resData.success !== undefined ? _resData.data : _resData;
      
      if (res.ok) {
        const savedId = productId || data?.id;
        if (andPushWebsite && savedId) {
          try {
            await adminFetch(`${API_BASE_URL}/products/${savedId}/push-website/`, {
              method: 'POST',
            });
            setIsOnWebsite(true);
            useAdminDataStore.getState().updateProductInStore({ id: savedId, is_on_website: true });
          } catch (pushErr) {
            console.error('Failed to sync to website:', pushErr);
          }
        }
        toast.success(andPushWebsite ? (isOnWebsite ? 'Product updated and synced to website!' : 'Product saved and pushed to website!') : (productId ? 'Product updated successfully' : 'Product created successfully'));
        if (!productId) {
          localStorage.removeItem('bullionkart_product_draft_v3');
        }
        if (data && typeof data === 'object') {
          if (productId) {
            useAdminDataStore.getState().updateProductInStore(data);
          } else {
            useAdminDataStore.getState().addProductToStore(data);
          }
        }
        if (batchProductIds && batchProductIds.length > 0) {
          if (onBatchNext && currentBatchPos < batchProductIds.length - 1) {
            toast.success(`Item ${currentBatchPos + 1} pushed to website! Loading next item...`);
            onBatchNext(currentBatchPos + 1);
            return;
          } else {
            toast.success(`All ${batchProductIds.length} batch items pushed to website!`);
            if (onSuccess) onSuccess();
            return;
          }
        }
        if (onSuccess) {
          onSuccess();
        } else {
          router.push('/products');
        }
      } else {
        const errorMsg = data?.message || _resData?.error || _resData?.detail || _resData;
        toast.error(formatCleanErrorMessage(errorMsg));
      }
    } catch (error: any) {
      console.error('Product save error:', error);
      toast.error(error?.message || 'Failed to save product');
    } finally {
      setIsSubmitting(false);
      setIsPushingWebsite(false);
      useAdminDataStore.getState().setSavingProduct(false);
      useAdminDataStore.getState().setUpdatingProduct(false);
    }
  };

  if (isLoading) {
    return (
      <div className="py-24">
        <LoadingScreen
          message={productId ? "Loading Product..." : "Preparing Form..."}
          subMessage="Please wait..."
          fullScreen={false}
          size="lg"
          color="gold"
        />
      </div>
    );
  }

  return (
    <form ref={formRef} onSubmit={(e) => handleSubmitProduct(e, false)} className="text-sm w-full space-y-4 pb-24">
      
      {/* ── MASS UPLOAD BATCH NAVIGATION TOOLBAR ───────────────────────────── */}
      {/* ── BATCH PUSH TO WEBSITE PROGRESS BAR ───────────────────────────── */}
      {batchProductIds && batchProductIds.length > 0 && (
        <div className="bg-slate-900 text-white px-5 py-3 rounded-2xl border border-slate-800 flex flex-wrap items-center justify-between gap-4 shadow-xl animate-in fade-in">
          <div className="flex items-center gap-3">
            <span className="w-2.5 h-5 bg-amber-500 rounded-sm inline-block"></span>
            <span className="text-xs font-mono bg-slate-800 text-amber-400 px-2.5 py-1 rounded-md border border-slate-700 font-bold flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" /> Website Push Batch
            </span>
            <span className="text-xs font-bold text-white">
              Item {currentBatchPos + 1} of {batchProductIds.length}
            </span>
            {tag && (
              <span className="text-xs text-amber-300 font-mono bg-amber-500/10 px-2.5 py-0.5 rounded-md border border-amber-500/30">
                TAG: {tag}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onBatchPrev && onBatchPrev(currentBatchPos - 1)}
              disabled={currentBatchPos <= 0}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-700 active:scale-95"
            >
              <ChevronLeft className="w-4 h-4 text-amber-400" /> Prev
            </button>
            <button
              type="button"
              onClick={() => onBatchNext && onBatchNext(currentBatchPos + 1)}
              disabled={currentBatchPos >= batchProductIds.length - 1}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-700 active:scale-95"
            >
              Skip / Next <ChevronRight className="w-4 h-4 text-amber-400" />
            </button>
          </div>
        </div>
      )}

      {/* ── TOP HEADER BAR: TITLE + SWITCHER BUTTONS + CANCEL IN ONE ROW ───── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight whitespace-nowrap">
              {viewMode ? 'View Product' : productId ? 'Edit Product' : 'Add Product'}
            </h2>
            {viewMode && tag && (
              <span className="text-xs font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-md">
                {tag}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {viewMode && canEdit && (
            <button
              type="button"
              onClick={() => setViewMode(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95"
            >
              <Edit className="w-3.5 h-3.5" />
              <span>Edit Product</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => (onCancel ? onCancel() : router.push('/products'))}
            className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            {viewMode ? 'Back to List' : 'Cancel'}
          </button>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* ── MAIN PRODUCT SECTION ─────────────────────────────────────────── */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      <div className="space-y-4 animate-in fade-in duration-200">
          
          {/* PRODUCT DETAILS (Inventory Data Card) */}
          <div className="bg-white rounded-xl border border-slate-200/90 p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">
                PRODUCT DETAILS
              </h3>
              {(parseInt(availability) || 0) > 0 ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold bg-[#d1fae5] text-[#065f46] border border-[#a7f3d0]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10b981]"></span>
                  In Stock
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold bg-[#fee2e2] text-[#991b1b] border border-[#fecaca]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#ef4444]"></span>
                  Out of Stock
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 items-start">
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
                    type="text"
                    placeholder={hasPieceTags ? "Set Tag (or use piece tags)" : "e.g. ALK-001"}
                    value={tag}
                    onChange={e => {
                      setTag(e.target.value);
                      if (tagError) setTagError('');
                    }}
                    onBlur={e => checkTagUniqueness(e.target.value)}
                    className={`w-full h-10 bg-white border rounded-lg pl-3 pr-8 py-2 text-xs font-bold text-slate-900 focus:ring-2 outline-none transition-colors font-mono ${
                      effectiveTagStatus === 'taken' || effectiveTagError 
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' 
                        : effectiveTagStatus === 'available' && tag.trim()
                        ? 'border-emerald-400 focus:border-emerald-500 focus:ring-emerald-500/20'
                        : 'border-slate-300 hover:border-slate-400 focus:border-amber-500 focus:ring-amber-500/20'
                    }`}
                  />
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
                    {isCheckingTag ? (
                      <span className="w-3.5 h-3.5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                    ) : effectiveTagStatus === 'available' && tag.trim() && !effectiveTagError ? (
                      <span className="text-emerald-600 font-bold text-xs" title="Tag code available">✓</span>
                    ) : effectiveTagStatus === 'taken' || effectiveTagError ? (
                      <span className="text-rose-600 font-bold text-xs" title="Tag code taken">✕</span>
                    ) : null}
                  </div>
                </div>
                {effectiveTagStatus === 'available' && tag.trim() && !effectiveTagError && (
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
                  type="text"
                  placeholder="e.g. 89012345 or VND-402"
                  value={vendorCode}
                  onChange={e => setVendorCode(e.target.value)}
                  className="w-full h-10 bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-colors font-mono"
                />
              </div>

              {/* Stock Quantity */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5 flex items-center justify-between">
                  <span>Quantity <span className="text-red-500 font-bold">*</span></span>
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="1"
                  value={formatNumberForInput(availability)}
                  onFocus={e => e.target.select()}
                  onKeyDown={e => blockNonNumericKeys(e, false)}
                  onChange={e => {
                    const val = cleanNumberInput(e.target.value, { allowDecimal: false });
                    setAvailability(val);
                    setAvailabilityStatus((parseInt(val) || 0) > 0 ? 'in_stock' : 'out_of_stock');
                  }}
                  className="w-full h-10 bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none font-mono"
                />
              </div>

              {/* Collections */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  Collection <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <select
                  value=""
                  onChange={e => {
                    const val = e.target.value;
                    if (val === '__new__') {
                      setIsAddingCollection(true);
                    } else if (val && !selectedCollections.includes(val)) {
                      setSelectedCollections(prev => [...prev, val]);
                    }
                  }}
                  className="w-full h-10 bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:border-amber-500 outline-none transition-colors cursor-pointer"
                >
                  <option value="">+ Assign to Collection... (Optional)</option>
                  <option value="__new__" className="text-amber-700 font-bold bg-amber-50">
                    + Create New Collection...
                  </option>
                  {collections
                    .filter(c => !selectedCollections.includes(c.id.toString()))
                    .map(col => (
                      <option key={col.id} value={col.id}>
                        {col.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {/* Quick-create collection input — shown below grid */}
            {isAddingCollection && (
              <div className="mt-3 p-2 rounded-xl border border-amber-300 bg-amber-50/70 shadow-xs animate-in fade-in duration-200">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Collection Name"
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
                    className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold cursor-pointer transition-all active:scale-95 shadow-xs"
                  >
                    {isCreatingCollection ? '...' : 'Add'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingCollection(false)}
                    className="px-1.5 py-1 text-slate-400 hover:text-slate-700 text-xs font-bold rounded cursor-pointer"
                    title="Cancel"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}

            {/* Selected collection tags — shown below grid */}
            {selectedCollections.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {selectedCollections.map(colId => {
                  const col = collections.find(c => c.id.toString() === colId);
                  return col ? (
                    <span
                      key={colId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-black text-xs font-bold border border-slate-200"
                    >
                      <Layers className="w-3 h-3 text-slate-500" />
                      <span>{col.name}</span>
                      <button
                        type="button"
                        onClick={() => setSelectedCollections(prev => prev.filter(id => id !== colId))}
                        className="text-slate-400 hover:text-red-600 cursor-pointer font-bold ml-0.5"
                      >
                        ✕
                      </button>
                    </span>
                  ) : null;
                })}
              </div>
            )}

            {/* Checked in Stock */}
            <div className="mt-4 pt-3.5 border-t border-slate-100 flex items-center justify-between sm:justify-start gap-3 flex-wrap">
              {!isChecked ? (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={false}
                    disabled={isUpdatingCheckedStatus}
                    onClick={handleMarkChecked}
                    className="relative inline-flex h-5 w-10 items-center rounded-full transition-colors cursor-pointer shrink-0 bg-slate-300 hover:bg-slate-400"
                  >
                    <span className="inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform shadow-xs translate-x-1" />
                  </button>
                  <span className="text-xs font-bold text-slate-800">Checked in Stock</span>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border bg-slate-100 text-slate-500 border-slate-200">
                    Unchecked
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between w-full sm:w-auto gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-800">Checked in Stock</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-emerald-50 text-emerald-700 border-emerald-300 inline-flex items-center gap-1">
                      <span>✓ Checked</span>
                      {checkedAt && (
                        <span className="font-mono text-emerald-600 font-normal">
                          ({formatCheckedTime(checkedAt)})
                        </span>
                      )}
                    </span>
                  </div>
                  {!viewMode && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCheckAgain}
                        disabled={isUpdatingCheckedStatus}
                        className="px-2.5 py-1 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg transition-colors cursor-pointer active:scale-95 shadow-2xs"
                        title="Update checked date and time to now"
                      >
                        Check Again
                      </button>
                      <button
                        type="button"
                        onClick={handleRevertChecked}
                        disabled={isUpdatingCheckedStatus}
                        className="px-2.5 py-1 text-xs font-semibold bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg transition-colors cursor-pointer active:scale-95"
                        title="Remove checked status and date"
                      >
                        Revert Back
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Component Pieces */}
          <div className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-700">
                Component Pieces ({components.length})
              </span>
              {!viewMode && (
                <button
                  type="button"
                  onClick={() => addComponent('necklace', 'Necklace')}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95 flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Piece</span>
                </button>
              )}
            </div>

            <div className="space-y-4">
              {components.map((comp, compIdx) => (
                <React.Fragment key={compIdx}>
                  {components.length > 1 && compIdx > 0 && (
                    <div className="py-2.5 my-1" aria-hidden="true">
                      <div className="w-full h-1 bg-slate-300 rounded-full" />
                    </div>
                  )}
                  <ProductComponentCard
                    component={comp}
                    index={compIdx}
                    totalComponents={components.length}
                    parentTag={tag}
                    hasParentTagConflict={hasBothTags}
                    productId={productId}
                    siblingHuids={components
                      .filter((_, i) => i !== compIdx)
                      .map(c => (c.huid || '').trim().toUpperCase())
                      .filter(Boolean)}
                    siblingTags={components
                      .filter((_, i) => i !== compIdx)
                      .map(c => (c.tag || '').trim())
                      .filter(Boolean)}
                    stoneSuggestions={stoneSuggestions}
                    isReadOnly={viewMode}
                    onUpdate={(field, value) => updateComponent(compIdx, field, value)}
                    onRemove={() => removeComponent(compIdx)}
                    onDuplicate={() => duplicateComponent(compIdx)}
                    onMoveUp={() => moveComponent(compIdx, 'up')}
                    onMoveDown={() => moveComponent(compIdx, 'down')}
                    onAddStone={() => addStoneToComponent(compIdx)}
                    onUpdateStone={(stIdx, field, val) => updateStoneInComponent(compIdx, stIdx, field, val)}
                    onRemoveStone={(stIdx) => removeStoneFromComponent(compIdx, stIdx)}
                  />
                </React.Fragment>
              ))}
            </div>
          </div>

          {/* Images */}
          <div className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-amber-600" />
                Images
              </span>
            </div>
            <FileUploadBox
              key={productId || 'new'}
              initialImages={existingImages}
              onFilesChange={(newFiles) => {
                setFiles(newFiles);
                setImageStatus(newFiles.length > 0 || existingImages.length > 0 ? 'uploaded' : 'not_taken');
              }}
              onExistingImagesChange={(imgs) => {
                setExistingImages(imgs);
                setImageStatus(files.length > 0 || imgs.length > 0 ? 'uploaded' : 'not_taken');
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
              placeholder="Add an optional note about this product..."
              value={shortDescription}
              onChange={e => setShortDescription(e.target.value)}
              className="w-full bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-3 py-2 text-xs text-slate-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-colors resize-y"
            />
          </div>

        </div>

      {/* ── COMMON STONE NAMES DATALIST ───────────────────────────────────── */}
      <datalist id="form-common-stones">
        <option value="Natural Diamond" />
        <option value="Solitaire Diamond" />
        <option value="Emerald" />
        <option value="Colombian Emerald" />
        <option value="Ruby" />
        <option value="Burmese Ruby" />
        <option value="Blue Sapphire" />
        <option value="Yellow Sapphire" />
        <option value="Pearl" />
        <option value="South Sea Pearl" />
        <option value="Kundan" />
        <option value="Polki" />
        <option value="Onyx" />
        <option value="Cubic Zirconia" />
        <option value="Moissanite" />
      </datalist>

      {/* ── STICKY BOTTOM ACTION BAR ──────────────────────────────────────── */}
      <div className="sticky bottom-16 lg:bottom-4 z-20 bg-white/95 backdrop-blur-md px-3 sm:px-6 py-2.5 sm:py-3.5 rounded-2xl border border-slate-200/90 shadow-lg flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-4">
        <div className="flex items-center justify-between sm:justify-start gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-purple-50 border border-purple-200 text-left">
            <Gem className="w-4 h-4 text-purple-600" />
            <span className="text-xs text-slate-700 font-bold">Gemstones:</span>
            <span className="text-xs font-black text-purple-950 font-mono">
              ₹{totalStonesSummary.price.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            {!productId ? <span>Draft auto-saved</span> : <span>Item #{productId}</span>}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => (onCancel ? onCancel() : router.push('/products'))}
            disabled={isSubmitting}
            className="flex-1 sm:flex-initial px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer active:scale-95 shadow-2xs"
          >
            Cancel
          </button>



          {viewMode ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => (onCancel ? onCancel() : router.push('/products'))}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Back to List
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setViewMode(false)}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Edit className="w-3.5 h-3.5" />
                  <span>Edit Product</span>
                </button>
              )}
            </div>
          ) : canEdit ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={(e) => handleSubmitProduct(e, false)}
                disabled={isSubmitting || isRemovingFromWebsite || isPushingWebsite}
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
                    <span>{productId ? 'Save Changes' : 'Save Product'}</span>
                  </span>
                )}
              </button>
            </div>
          ) : (
            <span className="px-4 py-2 bg-slate-100 text-slate-500 rounded-xl text-xs font-semibold border border-slate-200">
              View Only
            </span>
          )}
        </div>
      </div>

      {/* ── SUBMISSION LOADING OVERLAY ────────────────────────────────────── */}
      {isSubmitting && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl p-8 max-w-sm w-full shadow-2xl border border-slate-200 flex flex-col items-center text-center space-y-4">
            <div className="relative">
              <CircularLoader size="xl" color="gold" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {productId ? 'Updating Product...' : 'Saving Product...'}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Please wait a moment...
              </p>
            </div>
            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
              <div className="bg-amber-500 h-full rounded-full animate-pulse w-3/4"></div>
            </div>
            <span className="text-[11px] text-amber-900 font-semibold bg-amber-50 px-3 py-1 rounded-full border border-amber-200">
              Please wait a moment...
            </span>
          </div>
        </div>
      )}


      {/* CONFIRM REMOVE FROM WEBSITE MODAL */}
      <ConfirmModal
        isOpen={isConfirmRemoveOpen}
        onClose={() => setIsConfirmRemoveOpen(false)}
        onConfirm={executeRemoveFromWebsite}
        title="Remove Product from Website?"
        message={`Are you sure you want to remove "${title || item || (tag ? `Tag: ${tag}` : `Product #${productId}`)}" from the website? It will be unpublished and hidden from the customer storefront and mobile app immediately.`}
        confirmText="Remove from Website"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isRemovingFromWebsite}
      />

      {/* CONFIRM UPDATE ON WEBSITE MODAL */}
      <ConfirmModal
        isOpen={isConfirmUpdateOpen}
        onClose={() => setIsConfirmUpdateOpen(false)}
        onConfirm={executeDirectSyncWebsite}
        title="Update Product on Website?"
        message={`Are you sure you want to update "${title || item || (tag ? `Tag: ${tag}` : `Product #${productId}`)}" on the website? All specifications, purities, weights, and photos will be refreshed immediately on the live storefront.`}
        confirmText="Update Website"
        cancelText="Cancel"
        isDestructive={false}
        isLoading={isPushingWebsite}
      />

    </form>
  );
}
