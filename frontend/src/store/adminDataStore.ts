import { create } from 'zustand';

export interface AdminOperationState {
  type: 'idle' | 'fetching' | 'saving' | 'updating' | 'deleting';
  message?: string;
}

interface AdminDataState {
  // Global Operation & Loading States
  operation: AdminOperationState;
  setOperation: (op: AdminOperationState) => void;
  clearOperation: () => void;

  // Products & Stock Data
  products: any[];
  categories: any[];
  collections: any[];
  brands: any[];
  productsTotalPages: number;
  productsCurrentPage: number;
  productsTotalCount: number;

  // Specific Loading States for Products
  isProductsLoading: boolean;
  isProductsRefreshing: boolean;
  isSavingProduct: boolean;
  isUpdatingProduct: boolean;
  isDeletingProduct: boolean;

  // Products Actions
  setProducts: (products: any[], totalPages?: number, currentPage?: number, totalCount?: number) => void;
  appendProducts: (newProducts: any[], totalPages?: number, currentPage?: number, totalCount?: number) => void;
  setProductsLoading: (loading: boolean) => void;
  setProductsRefreshing: (refreshing: boolean) => void;
  setSavingProduct: (saving: boolean, message?: string) => void;
  setUpdatingProduct: (updating: boolean, message?: string) => void;
  setDeletingProduct: (deleting: boolean) => void;

  // Store Mutators
  updateProductInStore: (updatedProduct: any) => void;
  addProductToStore: (newProduct: any) => void;
  removeProductFromStore: (productId: number | string) => void;

  // Categories & Collections & Brands
  setCategories: (categories: any[]) => void;
  setCollections: (collections: any[]) => void;
  setBrands: (brands: any[]) => void;

  isProductsLoaded: boolean;
  isCategoriesLoaded: boolean;
  isCollectionsLoaded: boolean;
  isBrandsLoaded: boolean;
  setProductsLoaded: (loaded: boolean) => void;
  setCategoriesLoaded: (loaded: boolean) => void;
  setCollectionsLoaded: (loaded: boolean) => void;
  setBrandsLoaded: (loaded: boolean) => void;

  // Diamond Products & Filter Cache
  diamondProducts: any[];
  diamondTotalPages: number;
  diamondCurrentPage: number;
  diamondTotalCount: number;
  isDiamondsLoaded: boolean;
  diamondFilterOptions: {
    items: string[];
    shapes: string[];
    certificates: string[];
    purities: string[];
    collections: any[];
  };
  isDiamondFilterOptionsLoaded: boolean;
  setDiamondProducts: (products: any[], totalPages?: number, currentPage?: number, totalCount?: number) => void;
  appendDiamondProducts: (newProducts: any[], totalPages?: number, currentPage?: number, totalCount?: number) => void;
  setDiamondsLoaded: (loaded: boolean) => void;
  setDiamondFilterOptions: (opts: {
    items: string[];
    shapes: string[];
    certificates: string[];
    purities: string[];
    collections: any[];
  }) => void;

  // Product Filter & Purity Counts Cache
  productFilterOptions: any | null;
  productPurityCounts: any | null;
  isProductFilterOptionsLoaded: boolean;
  setProductFilterOptions: (data: any) => void;
  setProductPurityCounts: (data: any) => void;
  setProductFilterOptionsLoaded: (loaded: boolean) => void;
  resetAllDataCache: () => void;

  // Live Price Calculation Config
  isVaultLoaded: boolean;
  salesActive: boolean;
  goldCustomDutyPct: string;
  silverCustomDutyPct: string;
  goldBufferPct: string;
  silverBufferPct: string;
  gstPct: string;
  gold22kPct: string;
  gold18kPct: string;
  setVaultData: (data: { 
    salesActive?: boolean; 
    goldCustomDutyPct?: string; 
    silverCustomDutyPct?: string; 
    goldBufferPct?: string; 
    silverBufferPct?: string; 
    gstPct?: string;
    gold22kPct?: string;
    gold18kPct?: string;
  }) => void;
  setVaultLoaded: (loaded: boolean) => void;

  // Server connection status
  isServerConnected: boolean;
  serverErrorMessage: string;
  setServerConnected: (connected: boolean, message?: string) => void;

  // Device access status
  isAccessDenied: boolean;
  deviceUuid: string;
  setIsAccessDenied: (denied: boolean, uuid?: string) => void;

  // Version status & mismatch
  isVersionMismatch: boolean;
  serverVersion: string;
  minAppVersion: string;
  setVersionMismatch: (mismatch: boolean, serverVer?: string, minVer?: string) => void;
}

const sortByTagAscending = (items: any[]) => {
  return [...items].sort((a: any, b: any) => {
    const tagA = String(a?.tag || '').trim();
    const tagB = String(b?.tag || '').trim();
    if (!tagA && !tagB) return (a.id || 0) - (b.id || 0);
    if (!tagA) return 1;
    if (!tagB) return -1;
    return tagA.localeCompare(tagB, undefined, { numeric: true, sensitivity: 'base' });
  });
};

export const useAdminDataStore = create<AdminDataState>((set) => ({
  // Server connection status
  isServerConnected: true,
  serverErrorMessage: '',
  setServerConnected: (connected, message = '') => set({ isServerConnected: connected, serverErrorMessage: message }),

  // Device access status
  isAccessDenied: false,
  deviceUuid: '',
  setIsAccessDenied: (denied, uuid = '') => set((state) => ({
    isAccessDenied: denied,
    ...(uuid ? { deviceUuid: uuid } : {})
  })),

  // Version status & mismatch
  isVersionMismatch: false,
  serverVersion: '',
  minAppVersion: '',
  setVersionMismatch: (mismatch, serverVer = '', minVer = '') => set((state) => ({
    isVersionMismatch: mismatch,
    ...(serverVer ? { serverVersion: serverVer } : {}),
    ...(minVer ? { minAppVersion: minVer } : {})
  })),

  // Global Operation State
  operation: { type: 'idle' },
  setOperation: (op) => set({ operation: op }),
  clearOperation: () => set({ operation: { type: 'idle' } }),

  // Products
  products: [],
  categories: [],
  collections: [],
  brands: [],
  productsTotalPages: 1,
  productsCurrentPage: 1,
  productsTotalCount: 0,

  isProductsLoading: false,
  isProductsRefreshing: false,
  isSavingProduct: false,
  isUpdatingProduct: false,
  isDeletingProduct: false,

  setProducts: (products, totalPages = 1, currentPage = 1, totalCount = 0) =>
    set({
      products: sortByTagAscending(products),
      productsTotalPages: totalPages,
      productsCurrentPage: currentPage,
      productsTotalCount: totalCount || (totalPages > 1 ? totalPages * 50 : products.length),
      isProductsLoaded: true,
      isProductsLoading: false,
      isProductsRefreshing: false,
    }),
  appendProducts: (newProducts, totalPages = 1, currentPage = 1, totalCount = 0) =>
    set((state) => {
      const existingIds = new Set(state.products.map((p: any) => p.id));
      const filteredNew = newProducts.filter((p: any) => !existingIds.has(p.id));
      return {
        products: sortByTagAscending([...state.products, ...filteredNew]),
        productsTotalPages: totalPages,
        productsCurrentPage: currentPage,
        productsTotalCount: totalCount || state.productsTotalCount,
        isProductsLoaded: true,
        isProductsLoading: false,
        isProductsRefreshing: false,
      };
    }),
  setProductsLoading: (loading) =>
    set({
      isProductsLoading: loading,
      operation: loading ? { type: 'fetching', message: 'Fetching product catalogue...' } : { type: 'idle' },
    }),
  setProductsRefreshing: (refreshing) =>
    set({
      isProductsRefreshing: refreshing,
      operation: refreshing ? { type: 'fetching', message: 'Refreshing product data...' } : { type: 'idle' },
    }),
  setSavingProduct: (saving, message) =>
    set({
      isSavingProduct: saving,
      operation: saving ? { type: 'saving', message: message || 'Saving product...' } : { type: 'idle' },
    }),
  setUpdatingProduct: (updating, message) =>
    set({
      isUpdatingProduct: updating,
      operation: updating ? { type: 'updating', message: message || 'Updating product...' } : { type: 'idle' },
    }),
  setDeletingProduct: (deleting) =>
    set({
      isDeletingProduct: deleting,
      operation: deleting ? { type: 'deleting', message: 'Deleting product...' } : { type: 'idle' },
    }),

  updateProductInStore: (updatedProduct) =>
    set((state) => {
      const index = state.products.findIndex((p) => p.id === updatedProduct.id);
      if (index === -1) return state;
      const newProducts = [...state.products];
      newProducts[index] = { ...newProducts[index], ...updatedProduct };
      return { products: sortByTagAscending(newProducts) };
    }),

  addProductToStore: (newProduct) =>
    set((state) => ({
      products: sortByTagAscending([newProduct, ...state.products]),
    })),

  removeProductFromStore: (productId) =>
    set((state) => ({
      products: state.products.filter((p) => p.id !== productId),
    })),



  // Categories & Collections & Brands
  setCategories: (categories) => set({ categories, isCategoriesLoaded: true }),
  setCollections: (collections) => set({ collections, isCollectionsLoaded: true }),
  setBrands: (brands) => set({ brands, isBrandsLoaded: true }),

  isProductsLoaded: false,
  isCategoriesLoaded: false,
  isCollectionsLoaded: false,
  isBrandsLoaded: false,

  setProductsLoaded: (loaded) => set({ isProductsLoaded: loaded }),
  setCategoriesLoaded: (loaded) => set({ isCategoriesLoaded: loaded }),
  setCollectionsLoaded: (loaded) => set({ isCollectionsLoaded: loaded }),
  setBrandsLoaded: (loaded) => set({ isBrandsLoaded: loaded }),

  // Diamond Products & Filter Cache
  diamondProducts: [],
  diamondTotalPages: 1,
  diamondCurrentPage: 1,
  diamondTotalCount: 0,
  isDiamondsLoaded: false,
  diamondFilterOptions: { items: [], shapes: [], certificates: [], purities: [], collections: [] },
  isDiamondFilterOptionsLoaded: false,
  setDiamondProducts: (diamondProducts, totalPages = 1, currentPage = 1, totalCount = 0) =>
    set({
      diamondProducts,
      diamondTotalPages: totalPages,
      diamondCurrentPage: currentPage,
      diamondTotalCount: totalCount || diamondProducts.length,
      isDiamondsLoaded: true,
    }),
  appendDiamondProducts: (newProducts, totalPages = 1, currentPage = 1, totalCount = 0) =>
    set((state) => {
      const existingIds = new Set(state.diamondProducts.map((p: any) => p.id));
      const filteredNew = newProducts.filter((p: any) => !existingIds.has(p.id));
      return {
        diamondProducts: [...state.diamondProducts, ...filteredNew],
        diamondTotalPages: totalPages,
        diamondCurrentPage: currentPage,
        diamondTotalCount: totalCount || state.diamondTotalCount,
        isDiamondsLoaded: true,
      };
    }),
  setDiamondsLoaded: (loaded) => set({ isDiamondsLoaded: loaded }),
  setDiamondFilterOptions: (opts) => set({ diamondFilterOptions: opts, isDiamondFilterOptionsLoaded: true }),

  // Product Filter & Purity Counts Cache
  productFilterOptions: null,
  productPurityCounts: null,
  isProductFilterOptionsLoaded: false,
  setProductFilterOptions: (data) => set({ productFilterOptions: data, isProductFilterOptionsLoaded: true }),
  setProductPurityCounts: (data) => set({ productPurityCounts: data }),
  setProductFilterOptionsLoaded: (loaded) => set({ isProductFilterOptionsLoaded: loaded }),
  resetAllDataCache: () =>
    set({
      products: [],
      categories: [],
      collections: [],
      brands: [],
      isProductsLoaded: false,
      isCategoriesLoaded: false,
      isCollectionsLoaded: false,
      isBrandsLoaded: false,
      diamondProducts: [],
      isDiamondsLoaded: false,
      isDiamondFilterOptionsLoaded: false,
      productFilterOptions: null,
      productPurityCounts: null,
      isProductFilterOptionsLoaded: false,
    }),

  // Pricing config
  isVaultLoaded: false,
  salesActive: true,
  goldCustomDutyPct: '15.00',
  silverCustomDutyPct: '15.00',
  goldBufferPct: '1.00',
  silverBufferPct: '1.00',
  gstPct: '3.00',
  gold22kPct: '91.67',
  gold18kPct: '75.00',
  setVaultData: (data) => set((state) => ({ ...state, ...data })),
  setVaultLoaded: (loaded) => set({ isVaultLoaded: loaded }),
}));
