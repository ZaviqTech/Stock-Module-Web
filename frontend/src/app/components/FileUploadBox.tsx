import React, { useCallback, useState, useRef, useEffect, memo } from 'react';
import imageCompression from 'browser-image-compression';
import { toast } from 'react-hot-toast';
import { Camera, RefreshCw, X, AlertCircle, Sun } from 'lucide-react';
import { resolveImageUrl } from '../utils/imageUtils';

interface FileUploadBoxProps {
  onFilesChange: (files: File[]) => void;
  initialImages?: string[]; // URLs from Supabase if editing
  primaryIndex?: number | null;
  onPrimaryChange?: (index: number | null) => void;
  onExistingImagesChange?: (images: string[]) => void;
  imageMetadata?: { zoom: number | string; x: number; y: number; }[];
  setImageMetadata?: React.Dispatch<React.SetStateAction<{ zoom: number | string; x: number; y: number; }[]>>;
}

function FileUploadBox({ 
  onFilesChange, 
  initialImages = [],
  primaryIndex = null,
  onPrimaryChange,
  onExistingImagesChange,
  imageMetadata = [],
  setImageMetadata
}: FileUploadBoxProps) {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [currentInitialImages, setCurrentInitialImages] = useState<string[]>(initialImages);
  const [previews, setPreviews] = useState<string[]>(initialImages);
  const [compressionSize, setCompressionSize] = useState<number>(0.5);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [processingStatus, setProcessingStatus] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Laptop Camera State & Refs
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);
  const [isCameraStarting, setIsCameraStarting] = useState<boolean>(false);
  const [brightness, setBrightness] = useState<number>(100);
  const [cameraLogs, setCameraLogs] = useState<string[]>([]);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const addCameraLog = useCallback((msg: string) => {
    const time = new Date().toLocaleTimeString();
    console.log(`[CameraLog] ${msg}`);
    setCameraLogs((prev) => [...prev.slice(-14), `[${time}] ${msg}`]);
  }, []);

  // Stop camera and release all hardware resources
  const stopCamera = useCallback(() => {
    if (cameraStreamRef.current) {
      try {
        cameraStreamRef.current.getTracks().forEach((track) => {
          track.stop();
          track.enabled = false;
        });
      } catch (err) {
        console.error('Error stopping camera track:', err);
      }
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
    setIsCameraStarting(false);
  }, []);

  // Cleanup camera stream on unmount
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // Attach stream to video element callback
  const setCameraVideoRef = useCallback((node: HTMLVideoElement | null) => {
    cameraVideoRef.current = node;
    if (node && cameraStreamRef.current) {
      addCameraLog('Attaching stream in video ref callback...');
      node.srcObject = cameraStreamRef.current;
      node.play().then(() => {
        addCameraLog('Playback started via ref callback');
      }).catch((err) => {
        addCameraLog(`Playback notice: ${err?.message || err}`);
      });
    }
  }, [addCameraLog]);

  // Start laptop camera with diagnostics and multi-tier fallback
  const startCamera = async () => {
    stopCamera();
    setCameraLogs([]);
    setCameraError(null);
    setIsCameraOpen(true);
    setIsCameraStarting(true);
    addCameraLog('Initializing camera request...');

    try {
      if (!navigator?.mediaDevices?.getUserMedia) {
        throw new Error('WebRTC mediaDevices API is not supported in this window environment');
      }

      // Check available media devices
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter((d) => d.kind === 'videoinput');
        addCameraLog(`Devices detected: ${videoInputs.length} camera(s) found`);
        videoInputs.forEach((dev, idx) => {
          addCameraLog(`Dev #${idx + 1}: ${dev.label || 'Default Camera'} (id: ${dev.deviceId ? dev.deviceId.slice(0, 8) + '...' : 'default'})`);
        });
      } catch (enumErr: any) {
        addCameraLog(`Enumerate notice: ${enumErr?.message || enumErr}`);
      }

      const highResConstraints: MediaStreamConstraints = {
        video: {
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
          frameRate: { ideal: 30, max: 30 }
        },
        audio: false
      };

      let stream: MediaStream | null = null;
      addCameraLog('Requesting camera stream (720p/30fps)...');

      try {
        stream = await navigator.mediaDevices.getUserMedia(highResConstraints);
        addCameraLog('HD stream granted successfully');
      } catch (err1: any) {
        addCameraLog(`HD profile notice: ${err1?.name || 'Error'} - ${err1?.message || err1}`);
        addCameraLog('Attempting fallback with standard constraints...');
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          addCameraLog('Standard video stream granted');
        } catch (err2: any) {
          throw err2;
        }
      }

      if (!stream) {
        throw new Error('Received empty stream from camera provider');
      }

      const tracks = stream.getVideoTracks();
      addCameraLog(`Tracks received: ${tracks.length}. Active: ${stream.active}`);
      if (tracks.length > 0) {
        const t = tracks[0];
        addCameraLog(`Track #1: "${t.label}" | state: ${t.readyState} | muted: ${t.muted} | enabled: ${t.enabled}`);
        t.onmute = () => addCameraLog(`[Event] Track muted (${t.label})`);
        t.onunmute = () => addCameraLog(`[Event] Track unmuted (${t.label})`);
        t.onended = () => addCameraLog(`[Event] Track ended`);
      }

      cameraStreamRef.current = stream;
      if (cameraVideoRef.current) {
        cameraVideoRef.current.srcObject = stream;
        addCameraLog('Assigned stream to video.srcObject');
        cameraVideoRef.current.play().then(() => {
          addCameraLog('Direct video.play() resolved');
        }).catch((pErr) => {
          addCameraLog(`Direct play notice: ${pErr?.message || pErr}`);
        });
      }

      setIsCameraStarting(false);
    } catch (err: any) {
      const errString = `${err?.name || 'CameraError'}: ${err?.message || err}`;
      console.error('Camera access failure:', err);
      addCameraLog(`ERROR: ${errString}`);
      setCameraError(errString);
      setIsCameraStarting(false);
    }
  };

  useEffect(() => {
    if (previews.length === 1 && primaryIndex !== 0 && onPrimaryChange) {
      onPrimaryChange(0);
    } else if (previews.length === 0 && primaryIndex !== null && onPrimaryChange) {
      onPrimaryChange(null);
    }
  }, [previews.length, primaryIndex, onPrimaryChange]);

  // Capture photo from video stream
  const captureCameraPhoto = () => {
    if (!cameraVideoRef.current) return;
    const video = cameraVideoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (brightness !== 100) {
      ctx.filter = `brightness(${brightness}%) contrast(105%)`;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob((blob) => {
      if (blob) {
        const file = new File([blob], `laptop-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
        stopCamera();
        handleFiles([file]);
      }
    }, 'image/jpeg', 0.95);
  };

  const handleFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    
    let newFiles = Array.from(files as File[]);
    const nonImageFiles = newFiles.filter(f => !f.type.startsWith('image/'));
    
    if (nonImageFiles.length > 0) {
      toast.error('Only image files are allowed. Other formats were ignored.');
      newFiles = newFiles.filter(f => f.type.startsWith('image/'));
      if (newFiles.length === 0) return;
    }

    setIsProcessing(true);
    setProcessingStatus(`Optimizing ${newFiles.length} photo${newFiles.length > 1 ? 's' : ''}...`);

    try {
      // Compress all files with instant user feedback
      const compressedFiles = await Promise.all(
        newFiles.map(async (file) => {
          if (file.type.startsWith('image/')) {
            try {
              const options = {
                maxSizeMB: compressionSize,
                maxWidthOrHeight: 1920,
                useWebWorker: true,
                initialQuality: 0.9,
                fileType: 'image/webp'
              };
              const compressed = await imageCompression(file, options);
              const fileName = file.name.replace(/\.[^/.]+$/, "") + ".webp";
              return new File([compressed], fileName, { type: 'image/webp' });
            } catch (error) {
              console.error('Error compressing image:', error);
              return file;
            }
          }
          return file;
        })
      );

      setSelectedFiles(prev => {
        const next = [...prev, ...compressedFiles];
        const totalImages = currentInitialImages.length + next.length;
        if (totalImages > 0 && primaryIndex === null && onPrimaryChange) {
          setTimeout(() => onPrimaryChange(0), 0);
        }
        setTimeout(() => onFilesChange(next), 0);
        return next;
      });

      // Generate previews
      const newPreviews = compressedFiles.map(file => URL.createObjectURL(file));
      setPreviews(prev => [...prev, ...newPreviews]);
      if (setImageMetadata) {
        setImageMetadata((prev: { zoom: number | string; x: number; y: number; }[] = []) => {
          const next = Array.isArray(prev) ? [...prev] : [];
          compressedFiles.forEach(() => next.push({ zoom: 1.0, x: 0, y: 0 }));
          return next;
        });
      }
      toast.success(`Added ${compressedFiles.length} photo${compressedFiles.length > 1 ? 's' : ''}!`);
    } catch (err) {
      toast.error('Failed to process image');
    } finally {
      setIsProcessing(false);
      setProcessingStatus('');
    }
  };

  const onDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    handleFiles(e.dataTransfer.files);
  }, [compressionSize]); // handleFiles relies on compressionSize

  const onDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const removeImage = (index: number) => {
    const newPreviews = [...previews];
    newPreviews.splice(index, 1);
    setPreviews(newPreviews);
    
    if (setImageMetadata) {
      setImageMetadata((prev: { zoom: number | string; x: number; y: number; }[] = []) => {
        const next = Array.isArray(prev) ? [...prev] : [];
        next.splice(index, 1);
        return next;
      });
    }

    // If it's a new file (not an initial URL), remove it from selectedFiles
    const initialImagesCount = currentInitialImages.length;
    if (index >= initialImagesCount) {
      const fileIndex = index - initialImagesCount;
      const newFiles = [...selectedFiles];
      newFiles.splice(fileIndex, 1);
      setSelectedFiles(newFiles);
      onFilesChange(newFiles);
    } else {
      const newInitialImages = [...currentInitialImages];
      newInitialImages.splice(index, 1);
      setCurrentInitialImages(newInitialImages);
      if (onExistingImagesChange) {
        onExistingImagesChange(newInitialImages);
      }
    }
    
    // Adjust primary index if needed
    if (onPrimaryChange && primaryIndex !== null) {
      if (index === primaryIndex) {
        onPrimaryChange(null); // unset if removed
      } else if (index < primaryIndex) {
        onPrimaryChange(primaryIndex - 1); // shift down
      }
    }
  };

  return (
    <div className="w-full">
      {/* Top Header Bar with Add Photos and Laptop Camera buttons */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 text-xs font-bold shadow-xs hover:shadow transition-all cursor-pointer"
            title="Upload new product images"
          >
            <span className="w-4 h-4 rounded-full bg-slate-950 text-amber-400 flex items-center justify-center text-xs font-black leading-none">
              +
            </span>
            <span>Add Photos</span>
          </button>

          <button
            type="button"
            onClick={startCamera}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 active:scale-95 text-slate-700 text-xs font-semibold border border-slate-300 shadow-2xs transition-all cursor-pointer"
            title="Take photo with camera"
          >
            <Camera className="w-3.5 h-3.5 text-slate-600" />
            <span>Camera</span>
          </button>
        </div>
        
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-600">
            Target Size:
          </label>
          <select 
            value={compressionSize}
            onChange={(e) => setCompressionSize(Number(e.target.value))}
            className="bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none cursor-pointer transition-colors shadow-2xs"
          >
            <option value={0.3}>300 KB</option>
            <option value={0.5}>500 KB (Recommended)</option>
            <option value={1}>1 MB</option>
            <option value={2}>2 MB</option>
          </select>
        </div>
      </div>

      {/* Enlarged 1:1 Ratio Grid (max 3-4 cols so cards are significantly larger) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-6">
        {/* 1:1 Aspect Ratio Upload Button Box (Enlarged) */}
        <div 
          className={`aspect-square border-2 border-dashed transition-all rounded-2xl p-6 text-center flex flex-col items-center justify-center group shadow-xs select-none relative overflow-hidden ${
            isProcessing
              ? 'border-amber-500 bg-amber-50/70 cursor-wait'
              : 'border-amber-300/80 hover:border-amber-500 bg-amber-50/20 hover:bg-amber-50/50 cursor-pointer'
          }`}
          onDragOver={onDragOver}
          onDrop={onDrop}
          onClick={() => !isProcessing && fileInputRef.current?.click()}
        >
          {isProcessing ? (
            <div className="flex flex-col items-center justify-center text-center p-3 animate-pulse">
              <div className="w-10 h-10 border-3 border-amber-600 border-t-transparent rounded-full animate-spin mb-3"></div>
              <p className="text-amber-950 font-bold text-xs">
                {processingStatus || 'Optimizing Photos...'}
              </p>
              <p className="text-[11px] text-amber-700 mt-1">Generating preview</p>
            </div>
          ) : (
            <>
              {/* Small + Icon on top of upload box */}
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mb-3 group-hover:scale-110 group-hover:bg-amber-500 group-hover:text-slate-950 transition-all shadow-xs">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              </div>
              <p className="text-slate-900 group-hover:text-amber-800 font-bold text-sm leading-tight">
                Add Photos
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Click to browse or drag &amp; drop
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  startCamera();
                }}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/90 hover:bg-white text-slate-800 border border-slate-200 hover:border-amber-400 text-[11px] font-bold shadow-2xs transition-all cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-amber-500" />
                <span>Use Laptop Camera</span>
              </button>
            </>
          )}
          <input 
            type="file" 
            multiple 
            accept="image/*"
            disabled={isProcessing}
            className="hidden" 
            ref={fileInputRef}
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>

        {/* Existing Images (Enlarged 1:1 Aspect Ratio Preview Cards) */}
        {previews.map((src, index) => (
            <div 
              key={index} 
              className="relative aspect-square rounded-2xl bg-slate-100 shadow-sm border border-slate-200/90 overflow-hidden group select-none hover:shadow-md transition-shadow"
            >
              <div className="w-full h-full relative overflow-hidden bg-slate-900/5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img 
                  src={resolveImageUrl(src)} 
                  alt="Preview" 
                  className="object-contain w-full h-full pointer-events-none select-none p-1" 
                />
              </div>

              {/* Remove Button (Top-Right) */}
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); removeImage(index); }}
                className="absolute top-2 right-2 z-20 w-6 h-6 rounded-full bg-slate-900/80 hover:bg-rose-600 text-white flex items-center justify-center text-xs font-bold shadow-md transition-all opacity-0 group-hover:opacity-100 border border-white/20 cursor-pointer"
                title="Remove image"
              >
                ✕
              </button>
            </div>
          ))}
      </div>

      {/* Laptop Camera Capture Modal (Clean, Plain Minimal Theme, Full Size) */}
      {isCameraOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-[96vw] max-w-5xl h-[90vh] max-h-[840px] overflow-hidden flex flex-col p-4 text-slate-900">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-slate-700" />
                <h3 className="text-sm font-semibold text-slate-900">Camera</h3>
              </div>
              <button
                type="button"
                onClick={stopCamera}
                className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <X className="w-3.5 h-3.5 text-slate-500" />
                <span>Close</span>
              </button>
            </div>

            {/* Video Viewfinder (Full Width & Height Frame) */}
            <div className="relative flex-1 min-h-0 my-3 rounded-xl overflow-hidden bg-slate-950 border border-slate-200 flex items-center justify-center shadow-inner">
              <video
                ref={setCameraVideoRef}
                autoPlay
                playsInline
                muted
                style={{ filter: brightness !== 100 ? `brightness(${brightness}%) contrast(105%)` : undefined }}
                className="w-full h-full object-contain"
              />
              {isCameraStarting && (
                <div className="absolute inset-0 bg-white/95 flex flex-col items-center justify-center text-center p-4 space-y-2">
                  <RefreshCw className="w-5 h-5 text-slate-700 animate-spin" />
                  <p className="text-xs text-slate-700 font-medium">Starting camera...</p>
                </div>
              )}
            </div>

            {/* Error Message & Troubleshooting */}
            {cameraError && (
              <div className="mb-2 border border-red-200 bg-red-50 p-2.5 rounded-lg text-slate-900 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-red-600">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Camera Error: {cameraError}</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-normal">
                  If blocked, verify Windows <strong>Settings &gt; Privacy &amp; security &gt; Camera</strong>: ensure <em>Camera access</em> and <em>Let desktop apps access your camera</em> are enabled.
                </p>
              </div>
            )}

            {/* Footer with Brightness Controller & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-200">
              {/* Brightness Controller */}
              <div className="flex items-center gap-2.5 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200">
                <Sun className="w-4 h-4 text-slate-700 shrink-0" />
                <span className="text-xs font-medium text-slate-700">Brightness:</span>
                <input
                  type="range"
                  min="50"
                  max="250"
                  step="5"
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-24 sm:w-36 accent-slate-800 cursor-pointer"
                  title="Adjust camera brightness"
                />
                <span className="font-mono text-xs font-semibold text-slate-800 min-w-9">{brightness}%</span>
                {brightness !== 100 && (
                  <button
                    type="button"
                    onClick={() => setBrightness(100)}
                    className="text-[10px] text-slate-500 hover:text-slate-800 font-medium underline ml-1 cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>

              {/* Action Controls */}
              <div className="flex items-center gap-2 ml-auto">
                {cameraError && (
                  <button
                    type="button"
                    onClick={startCamera}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-medium text-xs transition-colors cursor-pointer"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-medium text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={captureCameraPhoto}
                  disabled={isCameraStarting}
                  className="px-5 py-2 bg-slate-900 hover:bg-black disabled:opacity-40 text-white font-medium text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Camera className="w-4 h-4" />
                  <span>Capture Photo</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const MemoFileUploadBox = memo(FileUploadBox);
MemoFileUploadBox.displayName = 'FileUploadBox';
export default MemoFileUploadBox;

