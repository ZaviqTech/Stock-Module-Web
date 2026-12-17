'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { 
  Camera, Upload, Sparkles, X, RefreshCw, ArrowRight, 
  AlertCircle, Image as ImageIcon, Search, Tag, Scale, Sun, Crop, RotateCcw
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfigStore } from '@/store/configStore';
import { resolveImageUrl } from '@/app/utils/imageUtils';

interface VisualMatch {
  product_id: number;
  title: string;
  sku: string;
  tag?: string;
  category?: string;
  metal_type?: string;
  purity?: string;
  gross_weight: number;
  weight: number;
  addon_price: number;
  primary_image_url?: string;
  matched_image?: string;
  similarity_pct: number;
  similarity_score: number;
}

interface VisualSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectProduct?: (productId: number) => void;
}

type Step = 'upload' | 'crop' | 'results';

export default function VisualSearchModal({ isOpen, onClose, onSelectProduct }: VisualSearchModalProps) {
  const [step, setStep] = useState<Step>('upload');
  const [rawImageUrl, setRawImageUrl] = useState<string | null>(null);
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState<string | null>(null);
  const [crop, setCrop] = useState<{ x: number; y: number; w: number; h: number }>({ x: 0, y: 0, w: 100, h: 100 });
  
  // Camera state
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isCameraLoading, setIsCameraLoading] = useState(false);
  const [cameraBrightness, setCameraBrightness] = useState<number>(100);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Search state
  const [isSearching, setIsSearching] = useState(false);
  const [results, setResults] = useState<VisualMatch[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);

  // Refs
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const imageElementRef = useRef<HTMLImageElement | null>(null);
  const cropContainerRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState<string | null>(null);
  const dragStartRef = useRef<{ clientX: number; clientY: number; crop: { x: number; y: number; w: number; h: number } }>({
    clientX: 0,
    clientY: 0,
    crop: { x: 0, y: 0, w: 100, h: 100 }
  });

  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);

  const resetAll = () => {
    stopCamera();
    setStep('upload');
    setRawImageUrl(null);
    setCroppedPreviewUrl(null);
    setResults([]);
    setCrop({ x: 0, y: 0, w: 100, h: 100 });
    setCameraBrightness(100);
  };

  // Stop camera stream
  const stopCamera = () => {
    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach((track) => {
          track.stop();
          track.enabled = false;
        });
      } catch (e) {
        console.error('Error stopping track:', e);
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    setIsCameraLoading(false);
  };

  // Clipboard paste support (Ctrl+V)
  useEffect(() => {
    if (!isOpen) return;

    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (file) {
            handleImageSelected(file);
            toast.success('Image loaded from clipboard');
            break;
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen]);

  // Clean up camera stream on close or unmount
  useEffect(() => {
    if (!isOpen) {
      resetAll();
    }
    return () => {
      stopCamera();
    };
  }, [isOpen]);

  // Attach stream to video element callback
  const setVideoRef = useCallback((node: HTMLVideoElement | null) => {
    videoRef.current = node;
    if (node && streamRef.current) {
      node.srcObject = streamRef.current;
      node.play().catch(console.error);
    }
  }, []);

  const startCamera = async () => {
    stopCamera();
    setCameraError(null);
    setIsCameraLoading(true);
    setIsCameraActive(true);

    try {
      if (!navigator?.mediaDevices?.getUserMedia) {
        throw new Error('Camera is not supported in this environment');
      }

      const highResConstraints = {
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 30, max: 30 }
      };

      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ 
          video: { ...highResConstraints, facingMode: { ideal: 'environment' } },
          audio: false
        });
      } catch (err1) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ 
            video: { ...highResConstraints, facingMode: 'user' },
            audio: false
          });
        } catch (err2) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
      }

      if (!stream) {
        throw new Error('Could not access camera stream');
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(console.error);
      }
      setIsCameraLoading(false);
    } catch (err: any) {
      const errString = `${err?.name || 'Error'}: ${err?.message || err}`;
      setCameraError(errString);
      setIsCameraLoading(false);
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    if (cameraBrightness !== 100) {
      ctx.filter = `brightness(${cameraBrightness}%) contrast(105%)`;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    
    canvas.toBlob((blob) => {
      if (blob) {
        stopCamera();
        const url = URL.createObjectURL(blob);
        setRawImageUrl(url);
        setCrop({ x: 0, y: 0, w: 100, h: 100 });
        setStep('crop');
      }
    }, 'image/jpeg', 0.95);
  };

  const handleImageSelected = (file: File) => {
    stopCamera();
    const objectUrl = URL.createObjectURL(file);
    setRawImageUrl(objectUrl);
    setCrop({ x: 0, y: 0, w: 100, h: 100 });
    setStep('crop');
  };

  // Crop Interactive Handlers
  const handlePointerDown = (mode: string, e: React.PointerEvent) => {
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setIsDragging(mode);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      crop: { ...crop }
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !cropContainerRef.current) return;
    const rect = cropContainerRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dx = ((e.clientX - dragStartRef.current.clientX) / rect.width) * 100;
    const dy = ((e.clientY - dragStartRef.current.clientY) / rect.height) * 100;
    const initial = dragStartRef.current.crop;

    if (isDragging === 'move') {
      const newX = Math.max(0, Math.min(100 - initial.w, initial.x + dx));
      const newY = Math.max(0, Math.min(100 - initial.h, initial.y + dy));
      setCrop({ ...initial, x: newX, y: newY });
    } else if (isDragging === 'se') {
      const newW = Math.max(8, Math.min(100 - initial.x, initial.w + dx));
      const newH = Math.max(8, Math.min(100 - initial.y, initial.h + dy));
      setCrop({ ...initial, w: newW, h: newH });
    } else if (isDragging === 'sw') {
      const maxLeft = initial.x + initial.w - 8;
      const newX = Math.max(0, Math.min(maxLeft, initial.x + dx));
      const newW = initial.x + initial.w - newX;
      const newH = Math.max(8, Math.min(100 - initial.y, initial.h + dy));
      setCrop({ ...initial, x: newX, w: newW, h: newH });
    } else if (isDragging === 'ne') {
      const newW = Math.max(8, Math.min(100 - initial.x, initial.w + dx));
      const maxTop = initial.y + initial.h - 8;
      const newY = Math.max(0, Math.min(maxTop, initial.y + dy));
      const newH = initial.y + initial.h - newY;
      setCrop({ ...initial, y: newY, w: newW, h: newH });
    } else if (isDragging === 'nw') {
      const maxLeft = initial.x + initial.w - 8;
      const newX = Math.max(0, Math.min(maxLeft, initial.x + dx));
      const newW = initial.x + initial.w - newX;
      const maxTop = initial.y + initial.h - 8;
      const newY = Math.max(0, Math.min(maxTop, initial.y + dy));
      const newH = initial.y + initial.h - newY;
      setCrop({ x: newX, y: newY, w: newW, h: newH });
    } else if (isDragging === 'new') {
      const startX = ((dragStartRef.current.clientX - rect.left) / rect.width) * 100;
      const startY = ((dragStartRef.current.clientY - rect.top) / rect.height) * 100;
      const currentX = ((e.clientX - rect.left) / rect.width) * 100;
      const currentY = ((e.clientY - rect.top) / rect.height) * 100;

      const x = Math.max(0, Math.min(startX, currentX));
      const y = Math.max(0, Math.min(startY, currentY));
      const w = Math.max(8, Math.min(100 - x, Math.abs(currentX - startX)));
      const h = Math.max(8, Math.min(100 - y, Math.abs(currentY - startY)));
      setCrop({ x, y, w, h });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
      setIsDragging(null);
    }
  };

  // Perform crop & trigger search
  const handleConfirmAndSearch = () => {
    if (!imageElementRef.current) return;
    const img = imageElementRef.current;
    const naturalW = img.naturalWidth;
    const naturalH = img.naturalHeight;

    const sourceX = Math.round((crop.x / 100) * naturalW);
    const sourceY = Math.round((crop.y / 100) * naturalH);
    const sourceW = Math.max(1, Math.round((crop.w / 100) * naturalW));
    const sourceH = Math.max(1, Math.round((crop.h / 100) * naturalH));

    const canvas = document.createElement('canvas');
    canvas.width = sourceW;
    canvas.height = sourceH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, sourceX, sourceY, sourceW, sourceH, 0, 0, sourceW, sourceH);

    canvas.toBlob((blob) => {
      if (blob) {
        const croppedFile = new File([blob], `cropped-${Date.now()}.jpg`, { type: 'image/jpeg' });
        const croppedUrl = URL.createObjectURL(blob);
        setCroppedPreviewUrl(croppedUrl);
        setStep('results');
        performSearch(croppedFile);
      }
    }, 'image/jpeg', 0.95);
  };

  const performSearch = async (file: File) => {
    setIsSearching(true);
    setResults([]);

    try {
      const formData = new FormData();
      formData.append('image', file);
      formData.append('min_similarity', '0.55');

      const endpoint = `${apiBaseUrl.replace(/\/+$/, '')}/products/visual-search/`;
      const res = await fetch(endpoint, {
        method: 'POST',
        body: formData,
      });

      const raw = await res.json();
      const payload = (raw && raw.data !== undefined) ? raw.data : raw;
      const resultsList: VisualMatch[] = Array.isArray(payload?.results)
        ? payload.results
        : Array.isArray(raw?.results)
        ? raw.results
        : [];

      if (res.ok && (raw?.success || payload?.success)) {
        setResults(resultsList);
        if (resultsList.length === 0) {
          toast('No matches found for this area', { icon: '🔍' });
        } else {
          toast.success(`Found ${resultsList.length} matching items`);
        }
      } else {
        toast.error(raw?.error || raw?.message || payload?.error || 'Search failed');
      }
    } catch (err: any) {
      toast.error('Search failed: ' + (err.message || 'Network error'));
    } finally {
      setIsSearching(false);
    }
  };

  const handleSyncIndex = async () => {
    setIsSyncing(true);
    try {
      const endpoint = `${apiBaseUrl.replace(/\/+$/, '')}/products/visual-search/sync/`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: false }),
      });
      const raw = await res.json();
      const payload = (raw && raw.data !== undefined) ? raw.data : raw;
      if (res.ok && (raw?.success || payload?.success)) {
        const indexedBatch = payload?.indexed_this_batch ?? raw?.indexed_this_batch ?? 0;
        toast.success(`Catalog updated (+${indexedBatch} items)`);
      } else {
        toast.error(raw?.error || payload?.error || 'Sync failed');
      }
    } catch (e: any) {
      toast.error('Sync failed: ' + e.message);
    } finally {
      setIsSyncing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-[96vw] max-w-5xl h-[92vh] max-h-[850px] flex flex-col overflow-hidden text-slate-900">
        
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Visual Search</h2>
            
            {/* Step Indicator */}
            <div className="flex items-center gap-1 text-xs text-slate-500">
              <span className={`px-2 py-0.5 rounded-md ${step === 'upload' ? 'bg-slate-100 text-slate-900 font-semibold' : ''}`}>
                1. Upload
              </span>
              <span>/</span>
              <span className={`px-2 py-0.5 rounded-md ${step === 'crop' ? 'bg-slate-100 text-slate-900 font-semibold' : ''}`}>
                2. Select Area
              </span>
              <span>/</span>
              <span className={`px-2 py-0.5 rounded-md ${step === 'results' ? 'bg-slate-100 text-slate-900 font-semibold' : ''}`}>
                3. Results
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSyncIndex}
              disabled={isSyncing}
              title="Sync catalog image index"
              className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync</span>
            </button>

            {/* Clearly Visible Plain Text Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <X className="w-4 h-4 text-slate-500" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col">

          {/* STEP 1: SELECT OR UPLOAD */}
          {step === 'upload' && (
            <div className="flex-1 flex flex-col justify-center">
              {!isCameraActive ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl mx-auto w-full my-auto">
                  {/* Upload Card */}
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border border-dashed border-slate-300 hover:border-slate-400 hover:bg-slate-50/70 rounded-xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleImageSelected(f);
                      }}
                      className="hidden"
                    />
                    <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mb-3">
                      <Upload className="w-6 h-6" />
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 mb-1">Upload Photo</h3>
                    <p className="text-xs text-slate-500">Click to browse or paste (Ctrl+V)</p>
                  </div>

                  {/* Camera Card */}
                  <div
                    onClick={startCamera}
                    className="border border-dashed border-slate-300 hover:border-slate-400 hover:bg-slate-50/70 rounded-xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all"
                  >
                    <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mb-3">
                      <Camera className="w-6 h-6" />
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 mb-1">Camera</h3>
                    <p className="text-xs text-slate-500">Take a photo using camera</p>
                  </div>
                </div>
              ) : (
                /* Full-Size Camera View */
                <div className="flex-1 flex flex-col min-h-0">
                  <div className="relative flex-1 min-h-0 rounded-xl overflow-hidden bg-slate-950 border border-slate-200 flex items-center justify-center shadow-inner">
                    <video 
                      ref={setVideoRef} 
                      autoPlay 
                      playsInline 
                      muted 
                      style={{ filter: cameraBrightness !== 100 ? `brightness(${cameraBrightness}%) contrast(105%)` : undefined }}
                      className="w-full h-full object-contain" 
                    />
                    {isCameraLoading && (
                      <div className="absolute inset-0 bg-white/95 flex flex-col items-center justify-center text-center p-4 space-y-2">
                        <RefreshCw className="w-5 h-5 text-slate-700 animate-spin" />
                        <p className="text-xs text-slate-700 font-medium">Starting camera...</p>
                      </div>
                    )}
                  </div>

                  {/* Error if any */}
                  {cameraError && (
                    <div className="mt-2 border border-red-200 bg-red-50 p-2.5 rounded-lg text-slate-900 text-xs">
                      <span className="font-semibold text-red-600">Error: {cameraError}</span>
                    </div>
                  )}

                  {/* Camera Bottom Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 mt-2 border-t border-slate-200">
                    {/* Brightness Slider */}
                    <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200">
                      <Sun className="w-4 h-4 text-slate-700 shrink-0" />
                      <span className="text-xs font-medium text-slate-700">Brightness:</span>
                      <input
                        type="range"
                        min="50"
                        max="250"
                        step="5"
                        value={cameraBrightness}
                        onChange={(e) => setCameraBrightness(Number(e.target.value))}
                        className="w-24 sm:w-32 accent-slate-800 cursor-pointer"
                        title="Adjust brightness"
                      />
                      <span className="font-mono text-xs font-semibold text-slate-800 min-w-9">{cameraBrightness}%</span>
                      {cameraBrightness !== 100 && (
                        <button
                          type="button"
                          onClick={() => setCameraBrightness(100)}
                          className="text-[10px] text-slate-500 hover:text-slate-800 font-medium underline ml-1 cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2 ml-auto">
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 font-medium text-xs rounded-lg border border-slate-300 transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={capturePhoto}
                        disabled={isCameraLoading}
                        className="px-5 py-2 bg-slate-900 hover:bg-black disabled:opacity-40 text-white font-medium text-xs rounded-lg shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Capture Photo</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: CONFIRM CROP / SELECT AREA */}
          {step === 'crop' && rawImageUrl && (
            <div className="flex-1 flex flex-col min-h-0 items-center justify-between space-y-3">
              {/* Interactive Cropper Viewport */}
              <div className="flex-1 min-h-0 w-full flex items-center justify-center p-1">
                <div
                  ref={cropContainerRef}
                  onPointerDown={(e) => handlePointerDown('new', e)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="relative select-none inline-block max-w-full max-h-[58vh] overflow-hidden cursor-crosshair rounded-xl border border-slate-300 bg-slate-950 shadow-sm"
                >
                  <img
                    ref={imageElementRef}
                    src={rawImageUrl}
                    alt="To crop"
                    draggable={false}
                    className="max-w-full max-h-[58vh] object-contain block select-none pointer-events-none"
                  />

                  {/* Mask Overlays (darkened areas outside crop) */}
                  <div
                    className="absolute left-0 right-0 top-0 bg-black/60 pointer-events-none"
                    style={{ height: `${crop.y}%` }}
                  />
                  <div
                    className="absolute left-0 right-0 bottom-0 bg-black/60 pointer-events-none"
                    style={{ height: `${100 - (crop.y + crop.h)}%` }}
                  />
                  <div
                    className="absolute left-0 bg-black/60 pointer-events-none"
                    style={{ top: `${crop.y}%`, height: `${crop.h}%`, width: `${crop.x}%` }}
                  />
                  <div
                    className="absolute right-0 bg-black/60 pointer-events-none"
                    style={{ top: `${crop.y}%`, height: `${crop.h}%`, width: `${100 - (crop.x + crop.w)}%` }}
                  />

                  {/* Active Crop Selection Box */}
                  <div
                    onPointerDown={(e) => handlePointerDown('move', e)}
                    className="absolute border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)] cursor-move flex items-center justify-center"
                    style={{
                      left: `${crop.x}%`,
                      top: `${crop.y}%`,
                      width: `${crop.w}%`,
                      height: `${crop.h}%`
                    }}
                  >
                    {/* Subtle grid lines */}
                    <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none opacity-25">
                      <div className="border-r border-b border-white" />
                      <div className="border-r border-b border-white" />
                      <div className="border-b border-white" />
                      <div className="border-r border-b border-white" />
                      <div className="border-r border-b border-white" />
                      <div className="border-b border-white" />
                      <div className="border-r border-white" />
                      <div className="border-r border-white" />
                      <div />
                    </div>

                    {/* Corner Resize Handles */}
                    <div
                      onPointerDown={(e) => handlePointerDown('nw', e)}
                      className="absolute -top-1.5 -left-1.5 w-3.5 h-3.5 bg-white border border-slate-900 rounded-xs cursor-nwse-resize shadow-xs"
                    />
                    <div
                      onPointerDown={(e) => handlePointerDown('ne', e)}
                      className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 bg-white border border-slate-900 rounded-xs cursor-nesw-resize shadow-xs"
                    />
                    <div
                      onPointerDown={(e) => handlePointerDown('sw', e)}
                      className="absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 bg-white border border-slate-900 rounded-xs cursor-nesw-resize shadow-xs"
                    />
                    <div
                      onPointerDown={(e) => handlePointerDown('se', e)}
                      className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-white border border-slate-900 rounded-xs cursor-nwse-resize shadow-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Crop Controls Bar */}
              <div className="w-full flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStep('upload')}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-medium text-xs transition-colors cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrop({ x: 0, y: 0, w: 100, h: 100 })}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-medium text-xs transition-colors cursor-pointer"
                  >
                    Select Full
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleConfirmAndSearch}
                  className="px-5 py-2 bg-slate-900 hover:bg-black text-white font-medium text-xs rounded-lg shadow-xs transition-colors flex items-center gap-2 cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  <span>Search Selected Area</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: RESULTS */}
          {step === 'results' && (
            <div className="flex-1 flex flex-col min-h-0 space-y-4">
              {/* Searched Area Bar */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {croppedPreviewUrl && (
                    <img
                      src={croppedPreviewUrl}
                      alt="Searched Area"
                      className="w-12 h-12 rounded-lg object-cover border border-slate-300"
                    />
                  )}
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">Searched Area</h4>
                    <p className="text-xs text-slate-500">
                      {isSearching ? 'Searching catalog...' : `${results.length} item(s) found`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStep('crop')}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 font-medium text-xs transition-colors cursor-pointer"
                  >
                    Re-crop Area
                  </button>
                  <button
                    type="button"
                    onClick={resetAll}
                    className="px-3.5 py-1.5 bg-slate-900 text-white hover:bg-black rounded-lg font-medium text-xs transition-colors cursor-pointer"
                  >
                    New Search
                  </button>
                </div>
              </div>

              {/* Results Grid / Status */}
              <div className="flex-1 min-h-0 overflow-y-auto">
                {isSearching ? (
                  <div className="py-20 text-center space-y-2">
                    <RefreshCw className="w-6 h-6 mx-auto text-slate-700 animate-spin" />
                    <p className="text-xs font-medium text-slate-700">Searching catalog for matching jewelry...</p>
                  </div>
                ) : results.length === 0 ? (
                  <div className="py-16 text-center space-y-3">
                    <AlertCircle className="w-8 h-8 mx-auto text-slate-400" />
                    <p className="text-xs font-medium text-slate-700">No matching items found</p>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setStep('crop')}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-medium text-xs cursor-pointer"
                      >
                        Adjust Crop Area
                      </button>
                      <button
                        type="button"
                        onClick={resetAll}
                        className="px-3 py-1.5 bg-slate-900 text-white hover:bg-black rounded-lg font-medium text-xs cursor-pointer"
                      >
                        Try Another Photo
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5 pb-2">
                    {results.map((match) => {
                      const imgUrl = resolveImageUrl(match.matched_image || match.primary_image_url);

                      return (
                        <div
                          key={match.product_id}
                          onClick={() => {
                            if (onSelectProduct) {
                              onSelectProduct(match.product_id);
                              onClose();
                            }
                          }}
                          className="group p-3 rounded-xl border border-slate-200 bg-white hover:border-slate-400 hover:shadow-xs transition-all cursor-pointer flex flex-col justify-between"
                        >
                          <div className="space-y-2">
                            {/* Product Image */}
                            <div className="relative aspect-square w-full rounded-lg overflow-hidden bg-slate-50 border border-slate-200">
                              {imgUrl ? (
                                <img
                                  src={imgUrl}
                                  alt={match.title}
                                  className="w-full h-full object-contain p-1 group-hover:scale-102 transition-transform"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-slate-400">
                                  <ImageIcon className="w-8 h-8" />
                                </div>
                              )}

                              {/* Similarity Badge */}
                              <div className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono text-[10px] font-semibold tracking-wider shadow-xs">
                                {match.similarity_pct}%
                              </div>
                            </div>

                            {/* Info */}
                            <div>
                              <h4 className="text-xs font-semibold text-slate-900 line-clamp-1">
                                {match.title}
                              </h4>
                              <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-500 font-mono">
                                <span>SKU: {match.sku}</span>
                                {match.tag && <span>• Tag: {match.tag}</span>}
                              </div>
                            </div>

                            {/* Weight & Purity */}
                            <div className="grid grid-cols-2 gap-1 pt-1.5 border-t border-slate-100 text-[10px] text-slate-700">
                              <div>
                                <span className="text-slate-400 block">Gross:</span>
                                <span className="font-semibold">{match.gross_weight}g</span>
                              </div>
                              <div>
                                <span className="text-slate-400 block">Net:</span>
                                <span className="font-semibold">{match.weight}g</span>
                              </div>
                            </div>
                          </div>

                          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-medium text-slate-800">
                            <span>Select Product</span>
                            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
