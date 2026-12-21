'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  RefreshCw,
  Plus,
  Table,
  LineChart,
  Calendar,
  Layers,
  ArrowUpRight,
  ArrowDownRight
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfigStore } from '@/store/configStore';
import { useAuthStore } from '@/store/authStore';
import { adminFetch } from '@/app/utils/api';
import RateModal from '@/modals/RateModal';

type Timeframe = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';
type PuritySelection = '24k' | '22k' | '18k' | 'all';

interface RateDataPoint {
  id: number;
  date: string;
  rate_24k: number;
  rate_22k: number;
  rate_18k: number;
  notes?: string;
}

interface PurityStats {
  current: number;
  previous: number;
  change: number;
  change_percent: number;
  period_change: number;
  period_change_percent: number;
  high: number;
  high_date: string | null;
  low: number;
  low_date: string | null;
  avg: number;
}

export default function RatesChartPage() {
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);
  const adminUser = useAuthStore((state) => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';

  const [timeframe, setTimeframe] = useState<Timeframe>('1M');
  const [selectedPurity, setSelectedPurity] = useState<PuritySelection>('24k');
  const [dataPoints, setDataPoints] = useState<RateDataPoint[]>([]);
  const [stats, setStats] = useState<Record<string, PurityStats> | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  // Crosshair & Hover Tooltip State
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [svgDimensions, setSvgDimensions] = useState<{ width: number; height: number }>({ width: 1000, height: 480 });

  const fetchChartData = useCallback(async (tf: Timeframe = timeframe, isSilent = false) => {
    if (!isSilent) setIsRefreshing(true);
    try {
      const res = await adminFetch(`${apiBaseUrl}/rates/chart/?timeframe=${tf}`);
      const text = await res.text();
      let json: any = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch (e) {}

      if (res.ok && json && json.success) {
        setDataPoints(json.data || []);
        setStats(json.stats || null);
      } else {
        // Fallback: fetch raw rates list
        const listRes = await adminFetch(`${apiBaseUrl}/rates/`);
        const listData = await listRes.json().catch(() => []);
        const rawList: any[] = Array.isArray(listData) ? listData : (listData.results || listData.data || []);
        const sorted = rawList
          .map((r: any) => ({
            id: r.id,
            date: r.rate_date,
            rate_24k: parseFloat(r.rate_24k || 0),
            rate_22k: parseFloat(r.rate_22k || 0),
            rate_18k: parseFloat(r.rate_18k || 0),
            notes: r.notes || ''
          }))
          .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        setDataPoints(sorted);
      }
    } catch (err: any) {
      console.error('Error fetching chart data:', err);
      if (!isSilent) toast.error('Error loading chart data');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [apiBaseUrl, timeframe]);

  useEffect(() => {
    fetchChartData(timeframe);
  }, [fetchChartData, timeframe]);

  // Responsive dynamic resize
  useEffect(() => {
    const handleResize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const availableW = Math.max(rect.width, 320);
        // Generous vertical room for analytics
        const targetH = Math.max(Math.min(window.innerHeight - 280, 560), 380);
        setSvgDimensions({ width: availableW, height: targetH });
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const activeStats: PurityStats | null = useMemo(() => {
    if (!stats) return null;
    if (selectedPurity === '24k') return stats.rate_24k;
    if (selectedPurity === '22k') return stats.rate_22k;
    if (selectedPurity === '18k') return stats.rate_18k;
    return stats.rate_24k;
  }, [stats, selectedPurity]);

  const formatCurrency = (val: number | string | undefined | null) => {
    const num = typeof val === 'number' ? val : parseFloat(String(val || 0));
    if (isNaN(num) || num === 0) return '—';
    return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  const formatShortDate = (dateStr: string) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    } catch {
      return dateStr;
    }
  };

  // Compute Scales and SVG Geometry
  const chartMath = useMemo(() => {
    const { width, height } = svgDimensions;
    const padding = { top: 25, right: 80, bottom: 40, left: 16 };
    const chartW = width - padding.left - padding.right;
    const chartH = height - padding.top - padding.bottom;

    if (!dataPoints || dataPoints.length === 0) {
      return {
        points24k: [],
        points22k: [],
        points18k: [],
        path24k: '',
        area24k: '',
        path22k: '',
        area22k: '',
        path18k: '',
        area18k: '',
        minPrice: 0,
        maxPrice: 10000,
        yTicks: [],
        xTicks: [],
        padding,
        chartW,
        chartH
      };
    }

    let allPrices: number[] = [];
    if (selectedPurity === 'all') {
      dataPoints.forEach((dp) => {
        if (dp.rate_24k > 0) allPrices.push(dp.rate_24k);
        if (dp.rate_22k > 0) allPrices.push(dp.rate_22k);
        if (dp.rate_18k > 0) allPrices.push(dp.rate_18k);
      });
    } else {
      const key = `rate_${selectedPurity}` as keyof RateDataPoint;
      allPrices = dataPoints.map((dp) => Number(dp[key]) || 0).filter((v) => v > 0);
    }

    if (allPrices.length === 0) allPrices = [1000, 10000];

    const rawMin = Math.min(...allPrices);
    const rawMax = Math.max(...allPrices);
    const diff = rawMax - rawMin || rawMin * 0.05 || 100;
    const minPrice = Math.max(0, Math.floor(rawMin - diff * 0.06));
    const maxPrice = Math.ceil(rawMax + diff * 0.06);
    const effectiveRange = maxPrice - minPrice || 1;

    const getX = (idx: number) => {
      if (dataPoints.length === 1) return padding.left + chartW / 2;
      return padding.left + (idx / (dataPoints.length - 1)) * chartW;
    };

    const getY = (val: number) => {
      const clamped = Math.max(minPrice, Math.min(maxPrice, val));
      const ratio = (clamped - minPrice) / effectiveRange;
      return padding.top + chartH - ratio * chartH;
    };

    const points24k = dataPoints.map((dp, i) => ({ x: getX(i), y: getY(dp.rate_24k), val: dp.rate_24k, date: dp.date }));
    const points22k = dataPoints.map((dp, i) => ({ x: getX(i), y: getY(dp.rate_22k), val: dp.rate_22k, date: dp.date }));
    const points18k = dataPoints.map((dp, i) => ({ x: getX(i), y: getY(dp.rate_18k), val: dp.rate_18k, date: dp.date }));

    const makeSmoothPath = (pts: { x: number; y: number }[]) => {
      if (pts.length === 0) return '';
      if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
      let d = `M ${pts[0].x} ${pts[0].y}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i === 0 ? 0 : i - 1];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;
        d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
      }
      return d;
    };

    const makeAreaPath = (linePath: string, pts: { x: number; y: number }[]) => {
      if (!linePath || pts.length === 0) return '';
      const bottomY = padding.top + chartH;
      const firstX = pts[0].x;
      const lastX = pts[pts.length - 1].x;
      return `${linePath} L ${lastX} ${bottomY} L ${firstX} ${bottomY} Z`;
    };

    const path24k = makeSmoothPath(points24k);
    const area24k = makeAreaPath(path24k, points24k);

    const path22k = makeSmoothPath(points22k);
    const area22k = makeAreaPath(path22k, points22k);

    const path18k = makeSmoothPath(points18k);
    const area18k = makeAreaPath(path18k, points18k);

    // 6 Clean Horizontal Reference Levels
    const yTickCount = 6;
    const yTicks = Array.from({ length: yTickCount }, (_, idx) => {
      const val = minPrice + (effectiveRange / (yTickCount - 1)) * idx;
      return { val, y: getY(val) };
    });

    // Clean Date Ticks along X-axis
    const maxDateLabels = Math.min(Math.max(Math.floor(chartW / 110), 3), dataPoints.length);
    const step = Math.max(1, Math.floor(dataPoints.length / maxDateLabels));
    const xTicks = dataPoints
      .map((dp, idx) => ({ date: dp.date, x: getX(idx), idx }))
      .filter((_, idx) => idx % step === 0 || idx === dataPoints.length - 1);

    return {
      points24k,
      points22k,
      points18k,
      path24k,
      area24k,
      path22k,
      area22k,
      path18k,
      area18k,
      minPrice,
      maxPrice,
      yTicks,
      xTicks,
      padding,
      chartW,
      chartH
    };
  }, [svgDimensions, dataPoints, selectedPurity]);

  // Mouse hover tracking
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!containerRef.current || !dataPoints || dataPoints.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const { padding, chartW } = chartMath;

    const relativeX = Math.max(0, Math.min(chartW, mouseX - padding.left));
    const index = Math.round((relativeX / chartW) * (dataPoints.length - 1));
    const clamped = Math.max(0, Math.min(dataPoints.length - 1, index));
    setHoverIndex(clamped);
  };

  const handleMouseLeave = () => {
    setHoverIndex(null);
  };

  const hoveredPoint = hoverIndex !== null && dataPoints[hoverIndex] ? dataPoints[hoverIndex] : null;

  // Colors per Purity for crisp visibility on pure white background
  const colors = {
    '24k': {
      stroke: '#d97706', // amber-600 (rich, sharp contrast on white)
      fillGrad: 'url(#gradWhite24k)',
      point: '#b45309',
      label: '24K Gold'
    },
    '22k': {
      stroke: '#059669', // emerald-600
      fillGrad: 'url(#gradWhite22k)',
      point: '#047857',
      label: '22K Gold'
    },
    '18k': {
      stroke: '#4f46e5', // indigo-600
      fillGrad: 'url(#gradWhite18k)',
      point: '#4338ca',
      label: '18K Gold'
    }
  };

  const activeColor = selectedPurity !== 'all' ? colors[selectedPurity] : colors['24k'];
  const isUp = (activeStats?.period_change || 0) >= 0;

  // Current display point (hovered or latest)
  const displayPoint = hoveredPoint || (dataPoints.length > 0 ? dataPoints[dataPoints.length - 1] : null);
  const displayPrice = displayPoint
    ? selectedPurity === '22k'
      ? displayPoint.rate_22k
      : selectedPurity === '18k'
      ? displayPoint.rate_18k
      : displayPoint.rate_24k
    : activeStats?.current;

  return (
    <div className="px-4 sm:px-6 pt-2 pb-6 max-w-7xl mx-auto w-full space-y-3">
      {/* ── TOP HEADER & VIEW TOGGLE ─────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Rates Analytics
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {/* View Toggle */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200 shadow-2xs">
            <Link
              href="/rates"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-white transition-all cursor-pointer"
            >
              <Table className="w-3.5 h-3.5" />
              <span>Table</span>
            </Link>
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-white text-slate-900 shadow-xs border border-slate-200">
              <LineChart className="w-3.5 h-3.5 text-amber-600" />
              <span>Chart</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchChartData(timeframe)}
            disabled={isRefreshing}
            className="p-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl transition-all shadow-xs active:scale-95 cursor-pointer disabled:opacity-50"
            title="Refresh Rates Data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-black rounded-xl shadow-xs transition-transform active:scale-95 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Enter Rate</span>
            </button>
          )}
        </div>
      </div>

      {/* ── CLEAN WHITE ANALYTICS CHART CONTAINER ───────────────────── */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
        {/* Top Analytics Bar: Price + Filters in One Clean Row */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          {/* Price & Change Indicator */}
          <div className="flex items-baseline gap-3 flex-wrap">
            <div className="text-3xl font-black font-mono text-slate-950 tracking-tight">
              {formatCurrency(displayPrice)}
            </div>

            {activeStats && (
              <div className="flex items-center gap-1.5 text-xs font-bold">
                {isUp ? (
                  <span className="inline-flex items-center text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200">
                    <ArrowUpRight className="w-3.5 h-3.5 mr-0.5" />
                    +{formatCurrency(activeStats.period_change)} (+{activeStats.period_change_percent}%)
                  </span>
                ) : (
                  <span className="inline-flex items-center text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-md border border-rose-200">
                    <ArrowDownRight className="w-3.5 h-3.5 mr-0.5" />
                    {formatCurrency(activeStats.period_change)} ({activeStats.period_change_percent}%)
                  </span>
                )}
                <span className="text-xs font-normal text-slate-400">
                  {hoveredPoint ? formatDate(hoveredPoint.date) : timeframe}
                </span>
              </div>
            )}
          </div>

          {/* Controls: Purity Tabs & Timeframe Buttons */}
          <div className="flex items-center gap-3 flex-wrap">
            {/* Purity Pills */}
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-xs font-bold">
              <button
                type="button"
                onClick={() => setSelectedPurity('24k')}
                className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                  selectedPurity === '24k'
                    ? 'bg-white text-amber-700 shadow-2xs font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                24K
              </button>
              <button
                type="button"
                onClick={() => setSelectedPurity('22k')}
                className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                  selectedPurity === '22k'
                    ? 'bg-white text-emerald-700 shadow-2xs font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                22K
              </button>
              <button
                type="button"
                onClick={() => setSelectedPurity('18k')}
                className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                  selectedPurity === '18k'
                    ? 'bg-white text-indigo-700 shadow-2xs font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                18K
              </button>
              <button
                type="button"
                onClick={() => setSelectedPurity('all')}
                className={`px-3 py-1 rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                  selectedPurity === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>All</span>
              </button>
            </div>

            {/* Timeframe Buttons */}
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-xs font-bold">
              {(['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL'] as Timeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                    timeframe === tf
                      ? 'bg-white text-slate-900 shadow-2xs font-black'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Legend for Compare All Mode */}
        {selectedPurity === 'all' && (
          <div className="flex items-center gap-5 text-xs font-semibold px-1 text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-1 bg-amber-500 rounded-full inline-block" /> 24K Pure Gold
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-1 bg-emerald-600 rounded-full inline-block" /> 22K Standard Gold
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-1 bg-indigo-600 rounded-full inline-block" /> 18K Diamond Gold
            </span>
          </div>
        )}

        {/* ── CRISP WHITE SVG CHART CANVAS ───────────────────────────── */}
        <div
          ref={containerRef}
          className="relative w-full select-none overflow-hidden rounded-xl bg-white"
          style={{ minHeight: `${svgDimensions.height}px` }}
        >
          {isLoading ? (
            <div className="h-96 flex flex-col items-center justify-center space-y-2">
              <div className="w-7 h-7 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-slate-400 font-mono">Loading rates...</p>
            </div>
          ) : dataPoints.length === 0 ? (
            <div className="h-96 flex flex-col items-center justify-center space-y-3 text-center p-6 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No Rate Data Found in this Timeframe</p>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setIsModalOpen(true)}
                  className="px-3.5 py-1.5 bg-slate-900 text-white font-semibold text-xs rounded-lg shadow-xs hover:bg-black cursor-pointer"
                >
                  + Enter Rate
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Floating Tooltip Near Cursor */}
              {hoveredPoint && hoverIndex !== null && (
                <div
                  className="absolute z-20 pointer-events-none bg-white border border-slate-200 rounded-xl p-3 shadow-xl text-xs space-y-1.5 text-slate-900 animate-in fade-in duration-75"
                  style={{
                    left: `${Math.min(Math.max(chartMath.points24k[hoverIndex]?.x || 50, 130), svgDimensions.width - 150)}px`,
                    top: '15px',
                    transform: 'translateX(-50%)'
                  }}
                >
                  <div className="font-semibold text-slate-500 border-b border-slate-100 pb-1 text-[11px]">
                    {formatDate(hoveredPoint.date)}
                  </div>
                  <div className="space-y-1 font-mono text-[11px]">
                    {(selectedPurity === '24k' || selectedPurity === 'all') && (
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-amber-700 font-bold">24K:</span>
                        <span className="font-black text-slate-900">{formatCurrency(hoveredPoint.rate_24k)}</span>
                      </div>
                    )}
                    {(selectedPurity === '22k' || selectedPurity === 'all') && (
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-emerald-700 font-bold">22K:</span>
                        <span className="font-black text-slate-900">{formatCurrency(hoveredPoint.rate_22k)}</span>
                      </div>
                    )}
                    {(selectedPurity === '18k' || selectedPurity === 'all') && (
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-indigo-700 font-bold">18K:</span>
                        <span className="font-black text-slate-900">{formatCurrency(hoveredPoint.rate_18k)}</span>
                      </div>
                    )}
                  </div>
                  {hoveredPoint.notes && (
                    <div className="pt-1 border-t border-slate-100 text-[10px] text-slate-400 italic">
                      "{hoveredPoint.notes}"
                    </div>
                  )}
                </div>
              )}

              {/* Pure SVG Line Graph */}
              <svg
                width={svgDimensions.width}
                height={svgDimensions.height}
                className="overflow-visible cursor-crosshair"
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
              >
                <defs>
                  {/* Subtle, soft gradients on pure white background */}
                  <linearGradient id="gradWhite24k" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#d97706" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="#d97706" stopOpacity="0.0" />
                  </linearGradient>

                  <linearGradient id="gradWhite22k" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#059669" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="#059669" stopOpacity="0.0" />
                  </linearGradient>

                  <linearGradient id="gradWhite18k" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid Lines & Y-Axis Reference Prices */}
                {chartMath.yTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={chartMath.padding.left}
                      y1={tick.y}
                      x2={chartMath.padding.left + chartMath.chartW}
                      y2={tick.y}
                      stroke="#f1f5f9"
                      strokeWidth="1"
                    />
                    <text
                      x={chartMath.padding.left + chartMath.chartW + 10}
                      y={tick.y + 3.5}
                      fill="#94a3b8"
                      fontSize="10"
                      fontFamily="monospace"
                      textAnchor="start"
                      fontWeight="600"
                    >
                      ₹{Math.round(tick.val).toLocaleString('en-IN')}
                    </text>
                  </g>
                ))}

                {/* Vertical Date Grid Lines & X-Axis Labels */}
                {chartMath.xTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={tick.x}
                      y1={chartMath.padding.top}
                      x2={tick.x}
                      y2={chartMath.padding.top + chartMath.chartH}
                      stroke="#f8fafc"
                      strokeWidth="1"
                    />
                    <text
                      x={tick.x}
                      y={chartMath.padding.top + chartMath.chartH + 22}
                      fill="#94a3b8"
                      fontSize="10"
                      fontFamily="monospace"
                      textAnchor="middle"
                      fontWeight="600"
                    >
                      {formatShortDate(tick.date)}
                    </text>
                  </g>
                ))}

                {/* ── CHART PATHS ── */}

                {/* 18K Curve */}
                {(selectedPurity === '18k' || selectedPurity === 'all') && (
                  <>
                    {selectedPurity === '18k' && (
                      <path d={chartMath.area18k} fill="url(#gradWhite18k)" />
                    )}
                    <path
                      d={chartMath.path18k}
                      fill="none"
                      stroke="#4f46e5"
                      strokeWidth={selectedPurity === '18k' ? '2.5' : '1.8'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </>
                )}

                {/* 22K Curve */}
                {(selectedPurity === '22k' || selectedPurity === 'all') && (
                  <>
                    {selectedPurity === '22k' && (
                      <path d={chartMath.area22k} fill="url(#gradWhite22k)" />
                    )}
                    <path
                      d={chartMath.path22k}
                      fill="none"
                      stroke="#059669"
                      strokeWidth={selectedPurity === '22k' ? '2.5' : '1.8'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </>
                )}

                {/* 24K Curve */}
                {(selectedPurity === '24k' || selectedPurity === 'all') && (
                  <>
                    {selectedPurity === '24k' && (
                      <path d={chartMath.area24k} fill="url(#gradWhite24k)" />
                    )}
                    <path
                      d={chartMath.path24k}
                      fill="none"
                      stroke="#d97706"
                      strokeWidth={selectedPurity === '24k' ? '2.5' : '2'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </>
                )}

                {/* ── CROSSHAIR & HOVER TRACKER ── */}
                {hoverIndex !== null && chartMath.points24k[hoverIndex] && (
                  <g>
                    {/* Vertical dashed crosshair line */}
                    <line
                      x1={chartMath.points24k[hoverIndex].x}
                      y1={chartMath.padding.top}
                      x2={chartMath.points24k[hoverIndex].x}
                      y2={chartMath.padding.top + chartMath.chartH}
                      stroke="#cbd5e1"
                      strokeDasharray="3 3"
                      strokeWidth="1.5"
                    />

                    {/* Point on 24K line */}
                    {(selectedPurity === '24k' || selectedPurity === 'all') && (
                      <circle
                        cx={chartMath.points24k[hoverIndex].x}
                        cy={chartMath.points24k[hoverIndex].y}
                        r="5"
                        fill="#d97706"
                        stroke="#ffffff"
                        strokeWidth="2.5"
                      />
                    )}

                    {/* Point on 22K line */}
                    {(selectedPurity === '22k' || selectedPurity === 'all') && (
                      <circle
                        cx={chartMath.points22k[hoverIndex].x}
                        cy={chartMath.points22k[hoverIndex].y}
                        r="4.5"
                        fill="#059669"
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                    )}

                    {/* Point on 18K line */}
                    {(selectedPurity === '18k' || selectedPurity === 'all') && (
                      <circle
                        cx={chartMath.points18k[hoverIndex].x}
                        cy={chartMath.points18k[hoverIndex].y}
                        r="4.5"
                        fill="#4f46e5"
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                    )}
                  </g>
                )}
              </svg>
            </>
          )}
        </div>
      </div>

      {/* ── MODAL ───────────────────────────────────────────────────── */}
      <RateModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        initialData={null}
        onSuccess={() => {
          setIsModalOpen(false);
          fetchChartData(timeframe, true);
        }}
      />
    </div>
  );
}
