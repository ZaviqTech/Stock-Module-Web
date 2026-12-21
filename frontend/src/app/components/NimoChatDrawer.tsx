'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Bot, User, ArrowUp, Trash2, AlertCircle, ArrowRight, Bookmark, FolderOpen, Check, X } from 'lucide-react';
import { adminFetch } from '@/app/utils/api';
import { useConfigStore } from '@/store/configStore';

export interface NimoColumnDef {
  key: string;
  label: string;
  format: 'text' | 'currency_inr' | 'grams' | 'percent' | 'date_ist' | 'datetime_ist' | 'number' | 'boolean';
}

export interface NimoSummaryCard {
  label: string;
  value: string;
  subtext: string;
}

export interface NimoChartConfig {
  enabled: boolean;
  labelKey: string;
  valueKey: string;
  unit: string;
}

export interface NimoChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  displayType?: 'analysis' | 'table' | 'metric' | 'text';
  title?: string;
  summaryCards?: NimoSummaryCard[];
  chart?: NimoChartConfig;
  columns?: NimoColumnDef[];
  rows?: Record<string, any>[];
  rowCount?: number;
  error?: string;
}

interface SavedNimoChat {
  id: string;
  title: string;
  savedAt: string;
  messages: NimoChatMessage[];
}

const RECENT_QUESTIONS_KEY = 'nimo_recent_questions';
const SESSION_CHAT_KEY = 'nimo_session_chat';
const SAVED_CHATS_KEY = 'nimo_saved_chats';

const DEFAULT_QUESTIONS = [
  'Stock breakdown by item category & weight',
  'Gold weight-band distribution (0-2g, 2-5g, 5-10g, 10-20g, 20g+)',
  'Top 10 oldest unsold items in stock',
  'Diamond stock & oldest vs newest D-series tags',
];

function loadSuggestedQuestions(): string[] {
  if (typeof window === 'undefined') return DEFAULT_QUESTIONS;
  try {
    const raw = localStorage.getItem(RECENT_QUESTIONS_KEY);
    if (!raw) return DEFAULT_QUESTIONS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_QUESTIONS;
    const clean = parsed.filter((q) => typeof q === 'string' && q.trim()).map((q) => q.trim());
    const merged: string[] = [];
    for (const q of [...clean, ...DEFAULT_QUESTIONS]) {
      if (!merged.some((m) => m.toLowerCase() === q.toLowerCase())) {
        merged.push(q);
      }
      if (merged.length === 4) break;
    }
    return merged;
  } catch {
    return DEFAULT_QUESTIONS;
  }
}

function saveRecentQuestion(question: string): string[] {
  const q = question.trim();
  if (!q || typeof window === 'undefined') return loadSuggestedQuestions();
  try {
    const raw = localStorage.getItem(RECENT_QUESTIONS_KEY);
    const existing = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(existing) ? existing.filter((x) => typeof x === 'string' && x.trim()) : [];
    const updated = [q, ...list.filter((x: string) => x.trim().toLowerCase() !== q.toLowerCase())].slice(0, 4);
    localStorage.setItem(RECENT_QUESTIONS_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage errors
  }
  return loadSuggestedQuestions();
}

function loadSavedChats(): SavedNimoChat[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAVED_CHATS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatInr(val: any): string {
  const num = Number(val);
  if (val === null || val === undefined || val === '' || Number.isNaN(num)) return '—';
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(num)}`;
}

function formatGrams(val: any): string {
  const num = Number(val);
  if (val === null || val === undefined || val === '' || Number.isNaN(num)) return '—';
  return `${num.toFixed(3)} g`;
}

function formatDateIst(val: any, includeTime: boolean): string {
  if (val === null || val === undefined || val === '') return '—';
  const d = new Date(String(val));
  if (Number.isNaN(d.getTime())) return String(val);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit', hour12: true } : {}),
  }).format(d);
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="px-1.5 py-0.5 bg-slate-100 rounded text-[11px] font-mono text-slate-800">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = String(text || '').split('\n');
  return (
    <div className="space-y-1.5 text-[13px] text-slate-700 leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        const headingMatch = trimmed.match(/^#{1,4}\s+(.*)$/);
        if (headingMatch) {
          return (
            <p key={i} className="font-bold text-slate-900 text-sm pt-0.5">
              {renderInlineMarkdown(headingMatch[1])}
            </p>
          );
        }
        const bulletMatch = trimmed.match(/^[-*]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-2 shrink-0" />
              <span>{renderInlineMarkdown(bulletMatch[1])}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineMarkdown(trimmed)}</p>;
      })}
    </div>
  );
}

function CuteNimoMascot() {
  return (
    <div className="w-14 h-14 rounded-2xl bg-amber-100/90 flex items-center justify-center mb-4 shadow-2xs">
      <svg viewBox="0 0 64 64" className="w-10 h-10" fill="none" aria-hidden="true">
        <line x1="32" y1="7" x2="32" y2="15" stroke="#D97706" strokeWidth="3" strokeLinecap="round" />
        <circle cx="32" cy="6" r="3.5" fill="#F59E0B" />
        <rect x="12" y="15" width="40" height="34" rx="14" fill="#FBBF24" />
        <rect x="18" y="23" width="28" height="17" rx="8" fill="#1E293B" />
        <circle cx="26" cy="31" r="2.6" fill="#FFFFFF" />
        <circle cx="38" cy="31" r="2.6" fill="#FFFFFF" />
        <circle cx="21" cy="36" r="2.2" fill="#FB7185" opacity="0.65" />
        <circle cx="43" cy="36" r="2.2" fill="#FB7185" opacity="0.65" />
        <path d="M28 35.5C29.3 37.3 34.7 37.3 36 35.5" stroke="#FBBF24" strokeWidth="2.2" strokeLinecap="round" />
        <rect x="7" y="27" width="5" height="10" rx="2.5" fill="#D97706" />
        <rect x="52" y="27" width="5" height="10" rx="2.5" fill="#D97706" />
        <path d="M22 52C22 49.5 26 48 32 48C38 48 42 49.5 42 52V56H22V52Z" fill="#F59E0B" />
      </svg>
    </div>
  );
}

export default function NimoChatDrawer() {
  const API_BASE_URL = useConfigStore((s) => s.apiBaseUrl);
  const [messages, setMessages] = useState<NimoChatMessage[]>([]);
  const [suggestedQuestions, setSuggestedQuestions] = useState<string[]>(DEFAULT_QUESTIONS);
  const [savedChats, setSavedChats] = useState<SavedNimoChat[]>([]);
  const [showSavedMenu, setShowSavedMenu] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [typingMsgId, setTypingMsgId] = useState<string | null>(null);
  const [typedLength, setTypedLength] = useState<number>(0);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const hydratedRef = useRef(false);

  useEffect(() => {
    setSuggestedQuestions(loadSuggestedQuestions());
    setSavedChats(loadSavedChats());
    try {
      const rawSession = sessionStorage.getItem(SESSION_CHAT_KEY);
      if (rawSession) {
        const parsed = JSON.parse(rawSession);
        if (Array.isArray(parsed)) setMessages(parsed);
      }
    } catch {
      // ignore
    }
    hydratedRef.current = true;
    setTimeout(() => inputRef.current?.focus(), 80);
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      if (messages.length > 0) {
        sessionStorage.setItem(SESSION_CHAT_KEY, JSON.stringify(messages));
      } else {
        sessionStorage.removeItem(SESSION_CHAT_KEY);
      }
    } catch {
      // ignore
    }
  }, [messages]);

  useEffect(() => {
    if (!typingMsgId) return;
    const targetMsg = messages.find((m) => m.id === typingMsgId);
    const fullLen = targetMsg?.text?.length || 0;
    if (!targetMsg || fullLen === 0) {
      setTypingMsgId(null);
      return;
    }
    const step = Math.max(2, Math.ceil(fullLen / 28));
    const timer = setInterval(() => {
      setTypedLength((prev) => {
        const next = prev + step;
        if (next >= fullLen) {
          clearInterval(timer);
          setTypingMsgId(null);
          return fullLen;
        }
        return next;
      });
    }, 18);
    return () => clearInterval(timer);
  }, [typingMsgId, messages]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isLoading, typedLength]);

  const handleSaveCurrentChat = () => {
    if (messages.length === 0) return;
    const firstUser = messages.find((m) => m.role === 'user')?.text || 'Nimo Chat';
    const title = firstUser.length > 48 ? `${firstUser.slice(0, 48)}...` : firstUser;
    const newEntry: SavedNimoChat = {
      id: `chat_${Date.now()}`,
      title,
      savedAt: new Date().toISOString(),
      messages,
    };
    const next = [newEntry, ...savedChats].slice(0, 20);
    setSavedChats(next);
    try {
      localStorage.setItem(SAVED_CHATS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1800);
  };

  const handleLoadSavedChat = (chat: SavedNimoChat) => {
    setMessages(chat.messages || []);
    setShowSavedMenu(false);
  };

  const handleDeleteSavedChat = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = savedChats.filter((c) => c.id !== id);
    setSavedChats(next);
    try {
      localStorage.setItem(SAVED_CHATS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleClearChat = () => {
    setMessages([]);
    try {
      sessionStorage.removeItem(SESSION_CHAT_KEY);
    } catch {
      // ignore
    }
  };

  const handleAsk = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    if (!q || isLoading) return;

    setSuggestedQuestions(saveRecentQuestion(q));

    const userMsg: NimoChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: q,
    };

    const historyPayload = messages.slice(-8).map((m) => ({
      role: m.role,
      content: m.text.slice(0, 1200),
    }));

    setMessages((prev) => [...prev, userMsg]);
    if (!questionText) setInput('');
    setIsLoading(true);

    try {
      const res = await adminFetch(`${API_BASE_URL}/ai/nimo/query/`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, history: historyPayload }),
      });
      const raw = await res.json();
      const data = raw?.data && raw.data.answer !== undefined ? raw.data : raw;

      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || raw?.message || 'Failed to process request');
      }

      const botMsg: NimoChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: data.answer || 'Here are the results:',
        displayType: data.displayType || 'table',
        title: data.title,
        summaryCards: data.summaryCards || [],
        chart: data.chart,
        columns: data.columns || [],
        rows: data.rows || [],
        rowCount: data.rowCount ?? (data.rows?.length || 0),
      };
      setTypingMsgId(botMsg.id);
      setTypedLength(0);
      setMessages((prev) => [...prev, botMsg]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: '',
          error: err.message || 'Could not process query.',
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const renderCell = (row: Record<string, any>, col: NimoColumnDef): React.ReactNode => {
    const val = row[col.key];
    if (col.format === 'currency_inr') {
      return <span className="font-semibold text-slate-900 tabular-nums">{formatInr(val)}</span>;
    }
    if (col.format === 'grams') {
      return <span className="font-semibold text-slate-900 tabular-nums">{formatGrams(val)}</span>;
    }
    if (col.format === 'percent') {
      const n = Number(val);
      return (
        <span className="font-semibold text-slate-900 tabular-nums">
          {val === null || val === undefined || Number.isNaN(n) ? '—' : `${n.toFixed(1)}%`}
        </span>
      );
    }
    if (col.format === 'date_ist') {
      return <span className="text-slate-700 whitespace-nowrap">{formatDateIst(val, false)}</span>;
    }
    if (col.format === 'datetime_ist') {
      return <span className="text-slate-700 whitespace-nowrap">{formatDateIst(val, true)}</span>;
    }
    if (col.format === 'number') {
      const n = Number(val);
      return (
        <span className="font-semibold text-slate-900 tabular-nums">
          {val === null || val === undefined || Number.isNaN(n) ? '—' : new Intl.NumberFormat('en-IN').format(n)}
        </span>
      );
    }
    if (col.format === 'boolean') {
      return val === true || val === 1 || val === '1' ? (
        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">Yes</span>
      ) : (
        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold">No</span>
      );
    }
    return <span className="text-slate-800">{val === null || val === undefined || val === '' ? '—' : String(val)}</span>;
  };

  return (
    <div className="w-full flex-1 flex flex-col h-[calc(100vh-3.5rem)] lg:h-screen bg-[#FAF7F2]">
      {/* Clean Top Header */}
      <div className="relative flex items-center justify-between px-6 lg:px-10 pt-2 pb-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shadow-xs">
            <Bot className="w-4 h-4" />
          </div>
          <h1 className="text-lg font-extrabold tracking-tight text-slate-900">Nimo</h1>
        </div>

        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleSaveCurrentChat}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-950 bg-white hover:bg-amber-50 shadow-2xs transition-colors cursor-pointer"
            >
              {justSaved ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Saved</span>
                </>
              ) : (
                <>
                  <Bookmark className="w-3.5 h-3.5 text-amber-600" />
                  <span>Save</span>
                </>
              )}
            </button>
          )}

          {savedChats.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSavedMenu((prev) => !prev)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-950 bg-white hover:bg-slate-50 shadow-2xs transition-colors cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
              <span>Saved ({savedChats.length})</span>
            </button>
          )}

          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearChat}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 bg-white/80 hover:bg-white shadow-2xs transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {/* Saved Chats Popover */}
        {showSavedMenu && savedChats.length > 0 && (
          <div className="absolute right-6 lg:right-10 top-14 z-30 w-80 max-h-80 overflow-y-auto bg-white rounded-2xl shadow-lg p-2 space-y-1">
            <div className="flex items-center justify-between px-2.5 py-1.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Saved Chats</span>
              <button
                type="button"
                onClick={() => setShowSavedMenu(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {savedChats.map((chat) => (
              <div
                key={chat.id}
                onClick={() => handleLoadSavedChat(chat)}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-[#FAF7F2] cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 truncate">{chat.title}</p>
                  <p className="text-[10px] text-slate-400">{formatDateIst(chat.savedAt, true)}</p>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleDeleteSavedChat(chat.id, e)}
                  className="p-1 text-slate-300 hover:text-rose-500 shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Chat Area */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 lg:px-10 py-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center max-w-4xl mx-auto">
            <CuteNimoMascot />
            <h2 className="text-xl font-extrabold text-slate-900 text-center mb-6">
              What would you like to know?
            </h2>

            <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {suggestedQuestions.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleAsk(q)}
                  disabled={isLoading}
                  className="group text-left px-5 py-4 rounded-2xl bg-white hover:bg-amber-50/50 shadow-xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <span className="text-xs sm:text-[13px] font-semibold text-slate-800 group-hover:text-slate-950 line-clamp-2">
                    {q}
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-5xl mx-auto space-y-5 pb-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'user' ? (
                  <>
                    <div className="max-w-[75%] px-4 py-2.5 rounded-2xl rounded-tr-sm bg-slate-900 text-white border border-slate-700/80 text-xs sm:text-[13px] font-medium shadow-sm">
                      {msg.text}
                    </div>
                    <div className="w-8 h-8 rounded-xl bg-slate-900 border border-slate-700 text-amber-400 flex items-center justify-center shrink-0 shadow-xs">
                      <User className="w-4 h-4" />
                    </div>
                  </>
                ) : msg.error ? (
                  <>
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-400 to-amber-500 border border-amber-500/60 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
                      <Bot className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0 p-3.5 rounded-2xl rounded-tl-sm bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5 shadow-2xs">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{msg.error}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-400 to-amber-500 border border-amber-500/60 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
                      <Bot className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0 p-5 rounded-2xl rounded-tl-sm bg-white border border-slate-200/80 shadow-xs space-y-4">
                    {msg.text && renderFormattedText(
                      msg.id === typingMsgId ? msg.text.slice(0, typedLength) : msg.text
                    )}

                    {msg.id !== typingMsgId && msg.summaryCards && msg.summaryCards.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                        {msg.summaryCards.map((sc, sIdx) => (
                          <div key={sIdx} className="p-3 rounded-xl bg-[#FAF7F2]">
                            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wide truncate">
                              {sc.label}
                            </p>
                            <p className="text-base font-black text-slate-900 mt-0.5 tabular-nums">{sc.value}</p>
                            {sc.subtext && <p className="text-[11px] text-slate-500 truncate mt-0.5">{sc.subtext}</p>}
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.id !== typingMsgId && msg.chart?.enabled && msg.rows && msg.rows.length > 0 && (() => {
                      const vals = msg.rows.map((r) => Number(r[msg.chart!.valueKey]) || 0);
                      const maxVal = Math.max(...vals, 1);
                      return (
                        <div className="p-3.5 rounded-xl bg-[#FAF7F2]/80 space-y-2">
                          {msg.rows.slice(0, 8).map((r, cIdx) => {
                            const v = Number(r[msg.chart!.valueKey]) || 0;
                            const pct = Math.max(4, Math.round((v / maxVal) * 100));
                            return (
                              <div key={cIdx} className="space-y-1">
                                <div className="flex justify-between text-[11px]">
                                  <span className="font-semibold text-slate-700 truncate pr-2">
                                    {String(r[msg.chart!.labelKey] ?? '—')}
                                  </span>
                                  <span className="font-bold text-slate-900 tabular-nums shrink-0">
                                    {new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(v)}
                                    {msg.chart!.unit ? ` ${msg.chart!.unit}` : ''}
                                  </span>
                                </div>
                                <div className="h-2 w-full bg-slate-200/80 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-gradient-to-r from-amber-400 to-amber-500 rounded-full"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}

                    {msg.id !== typingMsgId && msg.rows && msg.rows.length > 0 && msg.columns && msg.columns.length > 0 && (
                      <div className="rounded-xl border border-slate-200/90 bg-[#FAF7F2]/50 overflow-hidden">
                        {msg.title && (
                          <div className="px-3.5 py-2 bg-slate-50/90 border-b border-slate-200/70 flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800">{msg.title}</span>
                            <span className="text-[11px] font-mono text-slate-500">
                              {(() => {
                                const cnt = msg.rowCount ?? msg.rows.length;
                                return `${cnt} ${cnt === 1 ? 'row' : 'rows'}`;
                              })()}
                            </span>
                          </div>
                        )}
                        <div className="overflow-x-auto max-h-96">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-slate-900 text-[10px] font-bold text-slate-100 uppercase tracking-wider">
                                {msg.columns.map((c) => {
                                  const cleanLabel = String(c.label || c.key || '')
                                    .replace(/[{}\[\]"]/g, '')
                                    .replace(/,+$/g, '')
                                    .trim() || c.key;
                                  return (
                                    <th key={c.key} className="py-2.5 px-3 whitespace-nowrap">
                                      {cleanLabel}
                                    </th>
                                  );
                                })}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 bg-white">
                              {msg.rows.map((r, rIdx) => (
                                <tr key={rIdx} className="hover:bg-amber-50/30 transition-colors">
                                  {msg.columns!.map((c) => (
                                    <td key={c.key} className="py-2.5 px-3 whitespace-nowrap">
                                      {renderCell(r, c)}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                    </div>
                  </>
                )}
              </div>
            ))}

            {isLoading && (
              <div className="flex items-start gap-2.5 justify-start">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-400 to-amber-500 border border-amber-500/60 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="flex items-center gap-2.5 text-xs font-medium text-slate-600 bg-white border border-slate-200/80 px-4 py-2.5 rounded-2xl rounded-tl-sm w-fit shadow-xs">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  <span>Thinking...</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Clean Floating Input */}
      <div className="px-6 lg:px-10 pb-5 pt-2 shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
          className="max-w-5xl mx-auto flex items-end gap-2 bg-white rounded-2xl p-2 shadow-sm focus-within:ring-2 focus-within:ring-amber-500/25 transition-all"
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleAsk();
              }
            }}
            placeholder="Ask Nimo..."
            className="flex-1 bg-transparent resize-none px-3 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none max-h-28"
          />
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            className="w-9 h-9 rounded-xl bg-slate-900 hover:bg-black disabled:bg-slate-100 text-white disabled:text-slate-400 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
