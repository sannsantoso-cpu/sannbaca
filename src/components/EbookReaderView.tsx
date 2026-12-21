import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Contrast,
  Eye,
  EyeOff,
  Highlighter,
  Languages,
  Library,
  List,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ScrollText,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import {
  deleteBookmark,
  deleteHighlight,
  getBookmarksForBook,
  getHighlightsForBook,
  getTranslationsForBook,
  saveBookmark,
  saveHighlight,
  saveTranslationCache,
} from '../services/libraryDb';
import { TRANSLATE_LANGUAGES, translateChapterHtml } from '../services/translateService';
import { useWakeLock } from '../hooks/useWakeLock';
import {
  EbookPeelOverlay,
  type EbookPeelHandle,
  type EbookPeelSession,
} from './EbookPeelOverlay';
import type {
  BookBookmark,
  EbookDocument,
  EbookFontFamily,
  EbookHighlight,
  EbookLayoutMode,
  EbookTheme,
  HighlightColor,
  ReaderComfortSettings,
} from '../types/comic';

interface EbookReaderViewProps {
  bookId: string;
  ebook: EbookDocument;
  initialChapter: number;
  reduceColor: boolean;
  comfort: ReaderComfortSettings;
  onChangeBrightness: (brightness: number) => void;
  onChangeWarmth: (warmth: number) => void;
  onResetComfort: () => void;
  onToggleReduceColor: () => void;
  onChapterChange: (chapterIndex: number) => void;
  onThemeBgChange?: (hex: string) => void;
  onClose: () => void;
  onToast?: (message: string, type?: 'info' | 'error') => void;
  nextBook?: { id: string; title: string } | null;
  onOpenNextBook?: () => void;
}

const THEME_STYLES: Record<
  EbookTheme,
  { bg: string; hex: string; surface: string; border: string; text: string; muted: string; label: string }
> = {
  paper: {
    bg: 'bg-[#F7F4EC]',
    hex: '#F7F4EC',
    surface: 'bg-[#FDFBF7]/95',
    border: 'border-[#E2DBD0]',
    text: 'text-[#24211E]',
    muted: 'text-[#6E665B]',
    label: 'Kertas',
  },
  light: {
    bg: 'bg-white',
    hex: '#FFFFFF',
    surface: 'bg-zinc-50/95',
    border: 'border-zinc-200',
    text: 'text-zinc-900',
    muted: 'text-zinc-500',
    label: 'Terang',
  },
  dark: {
    bg: 'bg-[#121215]',
    hex: '#121215',
    surface: 'bg-[#1A1A1F]/95',
    border: 'border-zinc-800',
    text: 'text-zinc-100',
    muted: 'text-zinc-400',
    label: 'Gelap',
  },
  amoled: {
    bg: 'bg-black',
    hex: '#000000',
    surface: 'bg-zinc-950/95',
    border: 'border-zinc-800',
    text: 'text-zinc-100',
    muted: 'text-zinc-400',
    label: 'AMOLED',
  },
};

const HIGHLIGHT_COLORS: Array<{
  id: HighlightColor;
  label: string;
  dotClass: string;
}> = [
  { id: 'amber', label: 'Kuning', dotClass: 'bg-amber-400' },
  { id: 'emerald', label: 'Hijau', dotClass: 'bg-emerald-400' },
  { id: 'sky', label: 'Biru', dotClass: 'bg-sky-400' },
  { id: 'rose', label: 'Merah', dotClass: 'bg-rose-400' },
];

function injectHighlightsIntoHtml(html: string, highlights: EbookHighlight[]): string {
  if (!html || highlights.length === 0) return html;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    for (const hl of highlights) {
      const target = hl.quote.trim();
      if (target.length < 2) continue;

      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode() as Text | null;
      let matched = false;

      while (node && !matched) {
        const parentEl = node.parentElement;
        if (parentEl && parentEl.tagName.toLowerCase() !== 'mark') {
          const textVal = node.nodeValue || '';
          const idx = textVal.indexOf(target);
          if (idx !== -1) {
            const before = textVal.slice(0, idx);
            const mid = textVal.slice(idx, idx + target.length);
            const after = textVal.slice(idx + target.length);

            const frag = doc.createDocumentFragment();
            if (before) frag.appendChild(doc.createTextNode(before));
            const mark = doc.createElement('mark');
            mark.setAttribute('data-highlight-id', hl.id);
            mark.className = `ebook-highlight-mark ebook-highlight-${hl.color}`;
            mark.textContent = mid;
            frag.appendChild(mark);
            if (after) frag.appendChild(doc.createTextNode(after));

            node.parentNode?.replaceChild(frag, node);
            matched = true;
            break;
          }
        }
        node = walker.nextNode() as Text | null;
      }
    }

    return doc.body.innerHTML;
  } catch {
    return html;
  }
}

export const EbookReaderView: React.FC<EbookReaderViewProps> = ({
  bookId,
  ebook,
  initialChapter,
  reduceColor,
  comfort,
  onChangeBrightness,
  onChangeWarmth,
  onResetComfort,
  onToggleReduceColor,
  onChapterChange,
  onThemeBgChange,
  onClose,
  onToast,
  nextBook = null,
  onOpenNextBook,
}) => {
  const savedEbookPrefs = useMemo(() => {
    try {
      const raw = localStorage.getItem('sannbaca_ebook_prefs_v1');
      if (!raw) return null;
      return JSON.parse(raw) as Partial<{
        theme: EbookTheme;
        layoutMode: EbookLayoutMode;
        fontSize: number;
        lineHeight: number;
        fontFamily: EbookFontFamily;
      }>;
    } catch {
      return null;
    }
  }, []);

  const [chapterIndex, setChapterIndex] = useState(() =>
    Math.min(Math.max(0, ebook.chapters.length - 1), Math.max(0, initialChapter))
  );
  const [theme, setTheme] = useState<EbookTheme>(() =>
    savedEbookPrefs?.theme === 'paper' ||
    savedEbookPrefs?.theme === 'light' ||
    savedEbookPrefs?.theme === 'dark' ||
    savedEbookPrefs?.theme === 'amoled'
      ? savedEbookPrefs.theme
      : 'paper'
  );
  const [layoutMode, setLayoutMode] = useState<EbookLayoutMode>(() =>
    savedEbookPrefs?.layoutMode === 'paginated' || savedEbookPrefs?.layoutMode === 'scroll'
      ? savedEbookPrefs.layoutMode
      : 'paginated'
  );
  const [fontSize, setFontSize] = useState<number>(() => {
    const val = savedEbookPrefs?.fontSize;
    return typeof val === 'number' && val >= 12 && val <= 32 ? val : 18;
  });
  const [lineHeight, setLineHeight] = useState<number>(() => {
    const val = savedEbookPrefs?.lineHeight;
    return typeof val === 'number' && val >= 1.2 && val <= 2.4 ? val : 1.7;
  });
  const [fontFamily, setFontFamily] = useState<EbookFontFamily>(() =>
    savedEbookPrefs?.fontFamily === 'serif' || savedEbookPrefs?.fontFamily === 'sans'
      ? savedEbookPrefs.fontFamily
      : 'serif'
  );
  const [tocOpen, setTocOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'toc' | 'bookmarks' | 'highlights'>('toc');
  const [fontMenuOpen, setFontMenuOpen] = useState(false);
  const [translateMenuOpen, setTranslateMenuOpen] = useState(false);
  const [toolbarsVisible, setToolbarsVisible] = useState(true);
  const [subPage, setSubPage] = useState(0);
  const [subPageCount, setSubPageCount] = useState(1);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpDraft, setJumpDraft] = useState('');
  const jumpCancelRef = useRef(false);
  const [nextBannerDismissed, setNextBannerDismissed] = useState(false);
  const [bookSearchQuery, setBookSearchQuery] = useState('');
  const [peelEnabled, setPeelEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('sannbaca_ebook_peel');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [peelSession, setPeelSession] = useState<EbookPeelSession | null>(null);

  const togglePeelEnabled = useCallback(() => {
    setPeelEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sannbaca_ebook_peel', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const { keepAwake, toggleKeepAwake, wakeLockSupported } = useWakeLock(true);

  useEffect(() => {
    setNextBannerDismissed(false);
    setJumpOpen(false);
    setBookSearchQuery('');
    setPeelSession(null);

    // Queue saved sub-page restoration for the opened chapter
    try {
      const raw = localStorage.getItem('sannbaca_ebook_subpages_v1');
      if (raw) {
        const map = JSON.parse(raw) as Record<string, { chapterIndex: number; subPage: number }>;
        const entry = map[bookId];
        const targetChapter = Math.min(
          Math.max(0, ebook.chapters.length - 1),
          Math.max(0, initialChapter)
        );
        if (entry && entry.chapterIndex === targetChapter && entry.subPage > 0) {
          pendingSubPageJumpRef.current = entry.subPage;
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [bookId, ebook.chapters.length, initialChapter]);

  const plainChapterTexts = useMemo(
    () =>
      ebook.chapters.map((ch) =>
        (ch.html || '')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/gi, ' ')
          .replace(/&amp;/gi, '&')
          .replace(/&lt;/gi, '<')
          .replace(/&gt;/gi, '>')
          .replace(/&quot;/gi, '"')
          .replace(/&#39;/gi, "'")
          .replace(/\s+/g, ' ')
          .trim()
      ),
    [ebook.chapters]
  );

  const bookSearchResults = useMemo(() => {
    const q = bookSearchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: Array<{
      index: number;
      title: string;
      count: number;
      snippet: string;
      matchText: string;
    }> = [];
    for (let i = 0; i < ebook.chapters.length; i++) {
      const text = plainChapterTexts[i] || '';
      const lower = text.toLowerCase();
      const firstIdx = lower.indexOf(q);
      if (firstIdx === -1) continue;
      let count = 0;
      let pos = 0;
      while ((pos = lower.indexOf(q, pos)) !== -1) {
        count++;
        pos += q.length;
      }
      const start = Math.max(0, firstIdx - 28);
      const end = Math.min(text.length, firstIdx + q.length + 44);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < text.length ? '…' : '';
      const snippet = `${prefix}${text.slice(start, end)}${suffix}`;
      results.push({
        index: i,
        title: ebook.chapters[i].title,
        count,
        snippet,
        matchText: text.slice(firstIdx, firstIdx + q.length),
      });
    }
    return results;
  }, [bookSearchQuery, ebook.chapters, plainChapterTexts]);

  const [bookmarks, setBookmarks] = useState<BookBookmark[]>([]);
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [bookmarkNoteDraft, setBookmarkNoteDraft] = useState('');

  const [highlights, setHighlights] = useState<EbookHighlight[]>([]);
  const [pendingSelectionQuote, setPendingSelectionQuote] = useState<string | null>(null);
  const [pendingHighlightNote, setPendingHighlightNote] = useState('');
  const [selectedHighlight, setSelectedHighlight] = useState<EbookHighlight | null>(null);

  const [autoScrollActive, setAutoScrollActive] = useState(false);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState<number>(2);

  const [translateLangCode, setTranslateLangCode] = useState<string>(() => {
    try {
      return localStorage.getItem('bacaansann_translate_lang') || 'id';
    } catch {
      return 'id';
    }
  });
  const [autoTranslate, setAutoTranslate] = useState(false);
  const [showTranslatedChapter, setShowTranslatedChapter] = useState(true);
  const [translatedChaptersCache, setTranslatedChaptersCache] = useState<Record<string, string>>({});
  const [translatingKey, setTranslatingKey] = useState<string | null>(null);

  const pagedViewportRef = useRef<HTMLDivElement | null>(null);
  const pagedContentRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const mainStageRef = useRef<HTMLElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const pendingSubPageJumpRef = useRef<number | null>(null);
  const inFlightCtrlRef = useRef<AbortController | null>(null);
  const translatedCacheRef = useRef<Record<string, string>>({});
  translatedCacheRef.current = translatedChaptersCache;
  const peelOverlayRef = useRef<EbookPeelHandle | null>(null);
  const suppressTapRef = useRef(false);
  const peelRuntimeRef = useRef<{
    active: boolean;
    dragging: boolean;
    animating: boolean;
    progress: number;
    pointerYRatio: number;
    rafId: number | null;
    clearTimer: number | null;
    velocityX: number;
    session: EbookPeelSession | null;
  }>({
    active: false,
    dragging: false,
    animating: false,
    progress: 0,
    pointerYRatio: 0.72,
    rafId: null,
    clearTimer: null,
    velocityX: 0,
    session: null,
  });

  const currentChapter = ebook.chapters[chapterIndex] || ebook.chapters[0];
  const themeCfg = THEME_STYLES[theme];

  const currentTranslateLang = useMemo(
    () => TRANSLATE_LANGUAGES.find((l) => l.code === translateLangCode) || TRANSLATE_LANGUAGES[0],
    [translateLangCode]
  );

  const currentCacheKey = `${chapterIndex}:${translateLangCode}`;
  const translatedHtml = translatedChaptersCache[currentCacheKey];
  const isTranslatingCurrent = translatingKey === currentCacheKey;
  const rawChapterHtml =
    showTranslatedChapter && translatedHtml ? translatedHtml : currentChapter?.html || '';

  const chapterHighlights = useMemo(
    () => highlights.filter((h) => h.chapterIndex === chapterIndex),
    [chapterIndex, highlights]
  );

  const renderedChapterHtml = useMemo(
    () => injectHighlightsIntoHtml(rawChapterHtml, chapterHighlights),
    [chapterHighlights, rawChapterHtml]
  );

  useEffect(() => {
    onChapterChange(chapterIndex);
  }, [chapterIndex, onChapterChange]);

  useEffect(() => {
    onThemeBgChange?.(themeCfg.hex);
  }, [onThemeBgChange, themeCfg.hex]);

  useEffect(() => {
    try {
      localStorage.setItem('bacaansann_translate_lang', translateLangCode);
    } catch {
      // ignore storage errors
    }
  }, [translateLangCode]);

  useEffect(() => {
    try {
      localStorage.setItem(
        'sannbaca_ebook_prefs_v1',
        JSON.stringify({ theme, layoutMode, fontSize, lineHeight, fontFamily })
      );
    } catch {
      // ignore storage errors
    }
  }, [theme, layoutMode, fontSize, lineHeight, fontFamily]);

  useEffect(() => {
    if (layoutMode !== 'paginated') return;
    if (pendingSubPageJumpRef.current !== null) return;
    try {
      const raw = localStorage.getItem('sannbaca_ebook_subpages_v1');
      const map: Record<string, { chapterIndex: number; subPage: number }> = raw
        ? (JSON.parse(raw) as Record<string, { chapterIndex: number; subPage: number }>)
        : {};
      map[bookId] = { chapterIndex, subPage };
      localStorage.setItem('sannbaca_ebook_subpages_v1', JSON.stringify(map));
    } catch {
      // ignore storage errors
    }
  }, [bookId, chapterIndex, layoutMode, subPage]);

  // Hydrate persistent offline translations, bookmarks, & highlights when book loads
  useEffect(() => {
    inFlightCtrlRef.current?.abort();
    inFlightCtrlRef.current = null;
    setTranslatingKey(null);
    setPendingSelectionQuote(null);
    setSelectedHighlight(null);
    setAutoScrollActive(false);

    let active = true;
    void Promise.all([
      getTranslationsForBook(bookId),
      getBookmarksForBook(bookId),
      getHighlightsForBook(bookId),
    ]).then(([cachedTranslations, savedBookmarks, savedHighlights]) => {
      if (!active) return;
      const map: Record<string, string> = {};
      cachedTranslations.forEach((entry) => {
        if (entry.kind === 'ebook' && typeof entry.html === 'string') {
          map[`${entry.index}:${entry.langCode}`] = entry.html;
        }
      });
      setTranslatedChaptersCache(map);
      setBookmarks(savedBookmarks);
      setHighlights(savedHighlights);
    });

    return () => {
      active = false;
    };
  }, [bookId, ebook]);

  useEffect(() => {
    return () => {
      inFlightCtrlRef.current?.abort();
    };
  }, []);

  // Bookmark helpers
  const activeBookmark = useMemo(
    () => bookmarks.find((b) => b.index === chapterIndex) || null,
    [bookmarks, chapterIndex]
  );

  const toggleCurrentBookmark = useCallback(async () => {
    const existing = bookmarks.find((b) => b.index === chapterIndex);
    if (existing) {
      await deleteBookmark(existing.id);
      setBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
      onToast?.(`Bookmark "${existing.label}" dihapus.`, 'info');
      return;
    }
    const chLabel = currentChapter?.title || `Bab ${chapterIndex + 1}`;
    const newBm: BookBookmark = {
      id: `${bookId}:ebook:${chapterIndex}`,
      bookId,
      kind: 'ebook',
      index: chapterIndex,
      subPage: layoutMode === 'paginated' ? subPage : undefined,
      label: chLabel,
      createdAt: Date.now(),
    };
    await saveBookmark(newBm);
    setBookmarks((prev) =>
      [...prev, newBm].sort((a, b) => a.index - b.index)
    );
    onToast?.(`"${chLabel}" ditandai ke Bookmark.`, 'info');
  }, [bookId, bookmarks, chapterIndex, currentChapter?.title, layoutMode, onToast, subPage]);

  const handleSaveBookmarkNote = useCallback(async (bm: BookBookmark, noteText: string) => {
    const updated: BookBookmark = { ...bm, note: noteText.trim() || undefined };
    await saveBookmark(updated);
    setBookmarks((prev) => prev.map((item) => (item.id === bm.id ? updated : item)));
    setEditingBookmarkId(null);
  }, []);

  const handleDeleteBookmarkById = useCallback(async (id: string) => {
    await deleteBookmark(id);
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  // Highlight creation & deletion
  const handleCreateHighlight = useCallback(
    async (color: HighlightColor) => {
      const quote = pendingSelectionQuote?.trim();
      if (!quote) return;
      const newHl: EbookHighlight = {
        id: `hl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        bookId,
        chapterIndex,
        quote,
        note: pendingHighlightNote.trim() || undefined,
        color,
        createdAt: Date.now(),
      };
      await saveHighlight(newHl);
      setHighlights((prev) => [...prev, newHl]);
      setPendingSelectionQuote(null);
      setPendingHighlightNote('');
      window.getSelection()?.removeAllRanges();
      onToast?.('Sorotan teks tersimpan.', 'info');
    },
    [bookId, chapterIndex, onToast, pendingHighlightNote, pendingSelectionQuote]
  );

  const handleDeleteHighlightById = useCallback(
    async (id: string) => {
      await deleteHighlight(id);
      setHighlights((prev) => prev.filter((h) => h.id !== id));
      if (selectedHighlight?.id === id) setSelectedHighlight(null);
      onToast?.('Sorotan dihapus.', 'info');
    },
    [onToast, selectedHighlight?.id]
  );

  // Auto-Scroll loop (Scroll layout mode)
  useEffect(() => {
    if (!autoScrollActive || layoutMode !== 'scroll') return;
    let rafId = 0;
    let lastTime = performance.now();
    const pxPerSecond = 34 * autoScrollSpeed;

    const tick = (now: number) => {
      const el = scrollContainerRef.current;
      if (!el) return;
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
        setAutoScrollActive(false);
        return;
      }
      el.scrollTop += pxPerSecond * dt;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [autoScrollActive, autoScrollSpeed, layoutMode]);

  useEffect(() => {
    if (layoutMode !== 'scroll' && autoScrollActive) {
      setAutoScrollActive(false);
    }
  }, [autoScrollActive, layoutMode]);

  const runTranslateChapter = useCallback(
    async (targetChapterIdx: number, langCode: string, force = false) => {
      const ch = ebook.chapters[targetChapterIdx];
      if (!ch?.html) return;
      const key = `${targetChapterIdx}:${langCode}`;
      if (!force && translatedCacheRef.current[key]) return;

      inFlightCtrlRef.current?.abort();
      const controller = new AbortController();
      inFlightCtrlRef.current = controller;
      setTranslatingKey(key);

      const langOption =
        TRANSLATE_LANGUAGES.find((l) => l.code === langCode) || TRANSLATE_LANGUAGES[0];

      try {
        const resultHtml = await translateChapterHtml(ch.html, langOption.apiName, controller.signal);
        setTranslatedChaptersCache((prev) => ({ ...prev, [key]: resultHtml }));
        void saveTranslationCache({
          key: `${bookId}:ebook:${targetChapterIdx}:${langCode}`,
          bookId,
          kind: 'ebook',
          index: targetChapterIdx,
          langCode,
          html: resultHtml,
          updatedAt: Date.now(),
        });
        setShowTranslatedChapter(true);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          onToast?.(
            err instanceof Error ? err.message : 'Gagal menerjemahkan isi bab buku.',
            'error'
          );
          setAutoTranslate(false);
        }
      } finally {
        if (inFlightCtrlRef.current === controller) {
          inFlightCtrlRef.current = null;
          setTranslatingKey((prev) => (prev === key ? null : prev));
        }
      }
    },
    [bookId, ebook.chapters, onToast]
  );

  useEffect(() => {
    if (!autoTranslate) return;
    if (translatedCacheRef.current[currentCacheKey]) return;
    const timer = window.setTimeout(() => {
      void runTranslateChapter(chapterIndex, translateLangCode, false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [autoTranslate, chapterIndex, currentCacheKey, runTranslateChapter, translateLangCode]);

  const toggleAutoTranslate = useCallback(() => {
    setAutoTranslate((prev) => {
      const next = !prev;
      if (next) {
        setShowTranslatedChapter(true);
      }
      onToast?.(
        next
          ? `Auto Translate E-Book (${currentTranslateLang.label}) aktif`
          : 'Auto Translate E-Book dinonaktifkan',
        'info'
      );
      return next;
    });
  }, [currentTranslateLang.label, onToast]);

  // Android Hardware Back button support
  useEffect(() => {
    let closedByBack = false;
    window.history.pushState({ bacaanSannEbook: true }, '');
    const handlePopState = () => {
      closedByBack = true;
      onClose();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (!closedByBack && window.history.state?.bacaanSannEbook) {
        window.history.back();
      }
    };
  }, [onClose]);

  const recalcSubPages = useCallback(() => {
    if (layoutMode !== 'paginated' || !pagedViewportRef.current) return;
    const el = pagedViewportRef.current;
    const width = el.clientWidth;
    if (!width) return;
    const total = Math.max(1, Math.round(el.scrollWidth / width));
    setSubPageCount(total);
    if (pendingSubPageJumpRef.current !== null) {
      const targetSub = Math.max(0, Math.min(total - 1, pendingSubPageJumpRef.current));
      pendingSubPageJumpRef.current = null;
      setSubPage(targetSub);
      el.scrollTo({ left: targetSub * width });
    } else {
      setSubPage((prev) => Math.min(prev, total - 1));
    }
  }, [layoutMode]);

  useEffect(() => {
    const timer = window.setTimeout(recalcSubPages, 60);
    return () => window.clearTimeout(timer);
  }, [renderedChapterHtml, recalcSubPages]);

  useEffect(() => {
    setPendingSelectionQuote(null);
    setSelectedHighlight(null);
    if (pendingSubPageJumpRef.current === null) {
      setSubPage(0);
      if (pagedViewportRef.current) {
        pagedViewportRef.current.scrollTo({ left: 0 });
      }
    }
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0 });
    }
    const timer = window.setTimeout(recalcSubPages, 70);
    return () => window.clearTimeout(timer);
  }, [chapterIndex, layoutMode, fontSize, lineHeight, fontFamily, recalcSubPages]);

  useEffect(() => {
    const onResize = () => recalcSubPages();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [recalcSubPages]);

  const getChapterHtmlForPeel = useCallback(
    (targetIdx: number) => {
      const ch = ebook.chapters[targetIdx];
      if (!ch) return '';
      const key = `${targetIdx}:${translateLangCode}`;
      const translated = translatedCacheRef.current[key];
      const baseHtml = showTranslatedChapter && translated ? translated : ch.html || '';
      const chHighlights = highlights.filter((h) => h.chapterIndex === targetIdx);
      return injectHighlightsIntoHtml(baseHtml, chHighlights);
    },
    [ebook.chapters, highlights, showTranslatedChapter, translateLangCode]
  );

  const getPeelTarget = useCallback(
    (side: 'left' | 'right') => {
      if (side === 'right') {
        if (subPage < subPageCount - 1) {
          return { chapterIndex, subPage: subPage + 1, isCrossChapter: false };
        }
        if (chapterIndex < ebook.chapters.length - 1) {
          return { chapterIndex: chapterIndex + 1, subPage: 0, isCrossChapter: true };
        }
        return null;
      }
      if (subPage > 0) {
        return { chapterIndex, subPage: subPage - 1, isCrossChapter: false };
      }
      if (chapterIndex > 0) {
        return { chapterIndex: chapterIndex - 1, subPage: -1, isCrossChapter: true };
      }
      return null;
    },
    [chapterIndex, ebook.chapters.length, subPage, subPageCount]
  );

  const stopPeelRuntime = useCallback(() => {
    const rt = peelRuntimeRef.current;
    if (rt.rafId !== null) {
      cancelAnimationFrame(rt.rafId);
      rt.rafId = null;
    }
    if (rt.clearTimer !== null) {
      window.clearTimeout(rt.clearTimer);
      rt.clearTimer = null;
    }
    rt.active = false;
    rt.dragging = false;
    rt.animating = false;
    rt.session = null;
  }, []);

  useEffect(() => {
    return () => {
      stopPeelRuntime();
    };
  }, [stopPeelRuntime]);

  useEffect(() => {
    if (layoutMode !== 'paginated' && peelRuntimeRef.current.active) {
      stopPeelRuntime();
      setPeelSession(null);
    }
  }, [layoutMode, stopPeelRuntime]);

  const finishPeel = useCallback(
    (completeTurn: boolean) => {
      const rt = peelRuntimeRef.current;
      const session = rt.session;
      if (!session) {
        stopPeelRuntime();
        setPeelSession(null);
        return;
      }

      if (completeTurn) {
        if (session.isCrossChapter) {
          const resolvedSub =
            peelOverlayRef.current?.getResolvedTargetSubPage() ??
            (session.targetSubPage >= 0 ? session.targetSubPage : 0);
          pendingSubPageJumpRef.current = resolvedSub;
          setChapterIndex(session.targetChapterIndex);
        } else {
          const el = pagedViewportRef.current;
          if (el) {
            el.scrollTo({ left: session.targetSubPage * el.clientWidth, behavior: 'auto' });
          }
          setSubPage(session.targetSubPage);
        }
      }

      rt.active = false;
      rt.dragging = false;
      rt.animating = false;
      rt.rafId = null;
      rt.session = null;

      // Clear overlay right after the updated page paints so there is zero flicker
      const rafDelay = completeTurn && session.isCrossChapter ? 90 : 28;
      rt.clearTimer = window.setTimeout(() => {
        rt.clearTimer = null;
        setPeelSession(null);
      }, rafDelay);
    },
    [stopPeelRuntime]
  );

  const animatePeelSnap = useCallback(
    (completeTurn: boolean) => {
      const rt = peelRuntimeRef.current;
      if (!rt.session) return;
      if (rt.rafId !== null) cancelAnimationFrame(rt.rafId);
      rt.dragging = false;
      rt.animating = true;

      const startP = rt.progress;
      const endP = completeTurn ? 1 : 0;
      const dist = Math.abs(endP - startP);
      const duration = Math.max(170, Math.min(390, dist * 390));
      const startTime = performance.now();

      const easeOutQuint = (t: number) => 1 - Math.pow(1 - t, 5);

      const step = (now: number) => {
        if (!rt.animating) return;
        const t = Math.min(1, (now - startTime) / duration);
        rt.progress = startP + (endP - startP) * easeOutQuint(t);
        peelOverlayRef.current?.renderFrame(rt.progress, rt.pointerYRatio);
        if (t < 1) {
          rt.rafId = requestAnimationFrame(step);
        } else {
          finishPeel(completeTurn);
        }
      };

      rt.rafId = requestAnimationFrame(step);
    },
    [finishPeel]
  );

  const triggerAutomatedPeel = useCallback(
    (side: 'left' | 'right', pointerYRatio = 0.72) => {
      const target = getPeelTarget(side);
      if (!target) return false;

      if (peelRuntimeRef.current.active) {
        stopPeelRuntime();
        setPeelSession(null);
      }

      const session: EbookPeelSession = {
        side,
        currentHtml: renderedChapterHtml,
        currentSubPage: subPage,
        targetHtml: target.isCrossChapter
          ? getChapterHtmlForPeel(target.chapterIndex)
          : renderedChapterHtml,
        targetSubPage: target.subPage,
        targetChapterIndex: target.chapterIndex,
        isCrossChapter: target.isCrossChapter,
        initialProgress: 0.025,
        initialPointerY: pointerYRatio,
      };

      const rt = peelRuntimeRef.current;
      rt.active = true;
      rt.dragging = false;
      rt.animating = true;
      rt.progress = 0.025;
      rt.pointerYRatio = pointerYRatio;
      rt.session = session;
      setPeelSession(session);

      const easeOutQuint = (t: number) => 1 - Math.pow(1 - t, 5);
      const duration = 410;
      const startTime = performance.now();

      const step = (now: number) => {
        if (!rt.animating || rt.session !== session) return;
        const t = Math.min(1, (now - startTime) / duration);
        rt.progress = 0.025 + (0.998 - 0.025) * easeOutQuint(t);
        peelOverlayRef.current?.renderFrame(rt.progress, rt.pointerYRatio);
        if (t < 1) {
          rt.rafId = requestAnimationFrame(step);
        } else {
          finishPeel(true);
        }
      };

      rt.rafId = requestAnimationFrame(() => {
        if (rt.animating && rt.session === session) {
          rt.rafId = requestAnimationFrame(step);
        }
      });

      return true;
    },
    [
      finishPeel,
      getChapterHtmlForPeel,
      getPeelTarget,
      renderedChapterHtml,
      stopPeelRuntime,
      subPage,
    ]
  );

  const goToSubPage = useCallback(
    (page: number) => {
      const el = pagedViewportRef.current;
      if (!el) return;
      const clamped = Math.max(0, Math.min(subPageCount - 1, page));
      setSubPage(clamped);
      el.scrollTo({ left: clamped * el.clientWidth, behavior: 'smooth' });
    },
    [subPageCount]
  );

  const goNext = useCallback(() => {
    if (layoutMode === 'paginated' && peelEnabled) {
      if (triggerAutomatedPeel('right', 0.72)) return;
      return;
    }
    if (layoutMode === 'paginated' && subPage < subPageCount - 1) {
      goToSubPage(subPage + 1);
      return;
    }
    if (chapterIndex < ebook.chapters.length - 1) {
      setChapterIndex((c) => c + 1);
    }
  }, [
    chapterIndex,
    ebook.chapters.length,
    goToSubPage,
    layoutMode,
    peelEnabled,
    subPage,
    subPageCount,
    triggerAutomatedPeel,
  ]);

  const goPrev = useCallback(() => {
    if (layoutMode === 'paginated' && peelEnabled) {
      if (triggerAutomatedPeel('left', 0.72)) return;
      return;
    }
    if (layoutMode === 'paginated' && subPage > 0) {
      goToSubPage(subPage - 1);
      return;
    }
    if (chapterIndex > 0) {
      setChapterIndex((c) => c - 1);
    }
  }, [chapterIndex, goToSubPage, layoutMode, peelEnabled, subPage, triggerAutomatedPeel]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        onToggleReduceColor();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        toggleAutoTranslate();
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        void toggleCurrentBookmark();
      } else if (e.key === 'Escape') {
        setFontMenuOpen(false);
        setTranslateMenuOpen(false);
        setTocOpen(false);
        setPendingSelectionQuote(null);
        setSelectedHighlight(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, onToggleReduceColor, toggleAutoTranslate, toggleCurrentBookmark]);

  const checkTextSelection = useCallback(() => {
    window.setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() || '';
      if (text.length >= 3 && text.length <= 600 && mainStageRef.current) {
        const anchorNode = sel?.anchorNode;
        if (anchorNode && mainStageRef.current.contains(anchorNode)) {
          setPendingSelectionQuote(text);
          setSelectedHighlight(null);
          return;
        }
      }
    }, 90);
  }, []);

  // Interactive touch-drag peel on paginated e-book stage (non-passive touchmove)
  useEffect(() => {
    const stage = mainStageRef.current;
    if (!stage || layoutMode !== 'paginated' || !peelEnabled) return;

    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastTime = 0;
    let cancelled = false;
    let startedDragPeel = false;
    let activeSide: 'left' | 'right' = 'right';

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('a, button, input, mark')) {
        cancelled = true;
        return;
      }
      if (peelRuntimeRef.current.animating || window.getSelection()?.toString().trim()) {
        cancelled = true;
        return;
      }
      cancelled = false;
      startedDragPeel = false;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      lastX = startX;
      lastTime = performance.now();
      peelRuntimeRef.current.velocityX = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (cancelled || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      peelRuntimeRef.current.velocityX = (touch.clientX - lastX) / dt;
      lastX = touch.clientX;
      lastTime = now;

      if (!startedDragPeel) {
        if (Math.hypot(dx, dy) < 10) return;
        if (Math.abs(dy) > Math.abs(dx) * 1.15 || window.getSelection()?.toString().trim()) {
          cancelled = true;
          return;
        }
        const side: 'left' | 'right' = dx < 0 ? 'right' : 'left';
        const target = getPeelTarget(side);
        if (!target) {
          cancelled = true;
          return;
        }
        activeSide = side;
        startedDragPeel = true;

        const rect = stage.getBoundingClientRect();
        const initY = Math.max(0.1, Math.min(0.9, (touch.clientY - rect.top) / Math.max(1, rect.height)));
        const initPull = side === 'right' ? -dx : dx;
        const initP = Math.max(0.015, Math.min(0.985, initPull / Math.max(120, rect.width * 0.85)));

        const session: EbookPeelSession = {
          side,
          currentHtml: renderedChapterHtml,
          currentSubPage: subPage,
          targetHtml: target.isCrossChapter
            ? getChapterHtmlForPeel(target.chapterIndex)
            : renderedChapterHtml,
          targetSubPage: target.subPage,
          targetChapterIndex: target.chapterIndex,
          isCrossChapter: target.isCrossChapter,
          initialProgress: initP,
          initialPointerY: initY,
        };

        const rt = peelRuntimeRef.current;
        if (rt.clearTimer !== null) {
          window.clearTimeout(rt.clearTimer);
          rt.clearTimer = null;
        }
        rt.active = true;
        rt.dragging = true;
        rt.animating = false;
        rt.progress = initP;
        rt.pointerYRatio = initY;
        rt.session = session;
        setPeelSession(session);
        e.preventDefault();
        return;
      }

      if (peelRuntimeRef.current.dragging) {
        e.preventDefault();
        const rect = stage.getBoundingClientRect();
        const pullPx = activeSide === 'right' ? -dx : dx;
        const rawP = Math.max(0.015, Math.min(0.985, pullPx / Math.max(120, rect.width * 0.85)));
        const rawY = Math.max(0.1, Math.min(0.9, (touch.clientY - rect.top) / Math.max(1, rect.height)));
        const rt = peelRuntimeRef.current;
        rt.progress += (rawP - rt.progress) * 0.72;
        rt.pointerYRatio += (rawY - rt.pointerYRatio) * 0.55;
        peelOverlayRef.current?.renderFrame(rt.progress, rt.pointerYRatio);
      }
    };

    const onTouchEnd = () => {
      if (startedDragPeel && peelRuntimeRef.current.dragging) {
        startedDragPeel = false;
        suppressTapRef.current = true;
        window.setTimeout(() => {
          suppressTapRef.current = false;
        }, 240);

        const rt = peelRuntimeRef.current;
        const directionalVel = activeSide === 'right' ? -rt.velocityX : rt.velocityX;
        const isQuickFlick = directionalVel > 0.36 && rt.progress > 0.07;
        const shouldComplete = rt.progress > 0.24 || isQuickFlick;
        animatePeelSnap(shouldComplete);
      }
      cancelled = false;
    };

    stage.addEventListener('touchstart', onTouchStart, { passive: true });
    stage.addEventListener('touchmove', onTouchMove, { passive: false });
    stage.addEventListener('touchend', onTouchEnd, { passive: true });
    stage.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      stage.removeEventListener('touchstart', onTouchStart);
      stage.removeEventListener('touchmove', onTouchMove);
      stage.removeEventListener('touchend', onTouchEnd);
      stage.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [
    animatePeelSnap,
    getChapterHtmlForPeel,
    getPeelTarget,
    layoutMode,
    peelEnabled,
    renderedChapterHtml,
    subPage,
  ]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    checkTextSelection();
    if (!touchStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (window.getSelection()?.toString().trim()) return;
    if (
      layoutMode === 'paginated' &&
      !peelEnabled &&
      Math.abs(dx) > 45 &&
      Math.abs(dx) > Math.abs(dy) * 1.2
    ) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  const handleTapZone = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressTapRef.current) return;
    const targetEl = e.target as HTMLElement;
    const markEl = targetEl.closest('mark[data-highlight-id]') as HTMLElement | null;
    if (markEl) {
      const hlId = markEl.getAttribute('data-highlight-id');
      const found = highlights.find((h) => h.id === hlId);
      if (found) {
        setSelectedHighlight(found);
        setPendingSelectionQuote(null);
        return;
      }
    }

    if (targetEl.closest('a, button, input')) return;
    if (window.getSelection()?.toString().trim()) return;

    if (fontMenuOpen || translateMenuOpen || selectedHighlight) {
      setFontMenuOpen(false);
      setTranslateMenuOpen(false);
      setSelectedHighlight(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = Math.max(0.1, Math.min(0.9, (e.clientY - rect.top) / Math.max(1, rect.height)));
    if (layoutMode === 'paginated') {
      if (relX < 0.25) {
        if (peelEnabled) {
          triggerAutomatedPeel('left', relY);
        } else {
          goPrev();
        }
        return;
      }
      if (relX > 0.75) {
        if (peelEnabled) {
          triggerAutomatedPeel('right', relY);
        } else {
          goNext();
        }
        return;
      }
    }
    setToolbarsVisible((v) => !v);
  };

  return (
    <div className={`flex-1 flex flex-col h-full w-full relative z-10 overflow-hidden bg-transparent ${themeCfg.text}`}>
      {/* TOP FLOATING LIQUID GLASS TOOLBAR */}
      <div
        className={`toolbar-transition fixed top-[max(0.5rem,env(safe-area-inset-top))] inset-x-2 sm:inset-x-4 z-30 flex justify-center pointer-events-none ${
          toolbarsVisible ? '' : 'toolbar-hidden-top'
        }`}
      >
        <header
          className={`pointer-events-auto liquid-sheen w-full max-w-5xl rounded-[24px] ${themeCfg.surface} backdrop-blur-2xl border ${themeCfg.border} ${
            theme === 'dark' || theme === 'amoled'
              ? 'shadow-[0_12px_36px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.12)]'
              : 'shadow-[0_10px_30px_rgba(28,24,18,0.12),inset_0_1px_0_rgba(255,255,255,0.75)]'
          } px-2.5 sm:px-3.5 py-1.5 flex items-center justify-between gap-2`}
        >
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onClose}
            title="Kembali ke Library"
            className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-black/5 dark:bg-white/10 hover:bg-black/10 transition-colors flex items-center gap-1.5 text-xs font-semibold shrink-0 cursor-pointer"
          >
            <Library className="w-4 h-4 text-[#D96B27]" />
            <span className="hidden sm:inline">Library</span>
          </button>
          <button
            type="button"
            onClick={() => setTocOpen((o) => !o)}
            title="Daftar Isi, Bookmark & Sorotan"
            className="min-h-[38px] min-w-[38px] p-2 rounded-xl hover:bg-black/5 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
          >
            <List className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
          <div className="min-w-0 flex-1 sm:max-w-xs">
            <h1 className="text-xs sm:text-sm font-bold truncate">{ebook.title}</h1>
            {ebook.author && (
              <p className={`text-[10px] truncate hidden sm:block ${themeCfg.muted}`}>
                {ebook.author}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Paginated vs Scroll */}
          <div className={`flex items-center p-0.5 rounded-xl border ${themeCfg.border}`}>
            <button
              type="button"
              onClick={() => setLayoutMode('paginated')}
              className={`min-h-[34px] px-2 sm:px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer ${
                layoutMode === 'paginated' ? 'bg-[#D96B27] text-white' : themeCfg.muted
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Halaman</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('scroll')}
              className={`min-h-[34px] px-2 sm:px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer ${
                layoutMode === 'scroll' ? 'bg-[#D96B27] text-white' : themeCfg.muted
              }`}
            >
              <ScrollText className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Gulir</span>
            </button>
          </div>

          {/* Reduce Color Quick Toggle */}
          <button
            type="button"
            onClick={onToggleReduceColor}
            aria-pressed={reduceColor}
            title="Mode Hitam Putih / Reduce Color (G)"
            className={`hidden sm:flex min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold items-center gap-1.5 cursor-pointer transition-colors ${
              reduceColor
                ? 'bg-[#24211E] border-[#24211E] text-[#FDFBF7]'
                : `${themeCfg.border}`
            }`}
          >
            <Contrast className={`w-4 h-4 ${reduceColor ? 'text-white' : 'text-[#D96B27]'}`} />
            <span>{reduceColor ? 'B&W: ON' : 'B&W'}</span>
          </button>

          {/* Auto Translate Trigger */}
          <button
            type="button"
            onClick={() => {
              setFontMenuOpen(false);
              setTranslateMenuOpen((o) => !o);
            }}
            title="Auto Translate E-Book [L]"
            aria-label="Auto Translate E-Book"
            className={`relative min-h-[38px] min-w-[38px] px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              translateMenuOpen || autoTranslate
                ? 'bg-[#D96B27] border-[#D96B27] text-white'
                : translatedHtml && showTranslatedChapter
                  ? 'border-[#D96B27] text-[#D96B27]'
                  : themeCfg.border
            }`}
          >
            {isTranslatingCurrent ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Languages className="w-4 h-4" />
            )}
            <span className="hidden md:inline">
              {autoTranslate ? `Auto · ${currentTranslateLang.code.toUpperCase()}` : 'Terjemah'}
            </span>
          </button>

          {/* Font, Comfort & Theme Settings */}
          <button
            type="button"
            onClick={() => {
              setTranslateMenuOpen(false);
              setFontMenuOpen((o) => !o);
            }}
            title="Pengaturan Huruf, Kecerahan & Tema"
            className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border ${themeCfg.border} text-xs font-semibold flex items-center gap-1.5 cursor-pointer`}
          >
            <Type className="w-4 h-4 text-[#D96B27]" />
            <span>Aa</span>
          </button>
        </div>
        </header>
      </div>

      {/* E-BOOK AUTO TRANSLATE POPOVER */}
      {translateMenuOpen && (
        <div
          className={`fixed right-2.5 sm:right-5 top-[calc(max(0.5rem,env(safe-area-inset-top))+64px)] z-40 w-[min(20.5rem,calc(100vw-1.25rem))] max-h-[calc(100dvh-110px)] overflow-y-auto ${themeCfg.surface} backdrop-blur-2xl border ${themeCfg.border} rounded-2xl p-4 shadow-2xl space-y-3.5`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#D96B27]" />
              <span className={`text-xs font-semibold uppercase tracking-wider ${themeCfg.muted}`}>
                Terjemah Buku
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTranslateMenuOpen(false)}
              className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border ${themeCfg.border}`}>
            <div className="min-w-0">
              <p className="text-xs font-semibold">Auto Translate Bab</p>
              <p className={`text-[11px] leading-snug ${themeCfg.muted}`}>
                Otomatis terjemahkan bab saat pindah halaman
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoTranslate}
              onClick={toggleAutoTranslate}
              className={`min-h-[32px] px-3 rounded-full text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
                autoTranslate
                  ? 'bg-[#D96B27] text-white'
                  : `border ${themeCfg.border} ${themeCfg.muted}`
              }`}
            >
              {autoTranslate ? 'ON' : 'OFF'}
            </button>
          </div>

          <div>
            <label className={`block text-[11px] mb-1.5 ${themeCfg.muted}`}>Bahasa Tujuan</label>
            <div className="grid grid-cols-2 gap-1.5">
              {TRANSLATE_LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => setTranslateLangCode(lang.code)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-medium border text-left transition-colors cursor-pointer ${
                    translateLangCode === lang.code
                      ? 'border-[#D96B27] bg-[#D96B27]/15 font-semibold'
                      : `${themeCfg.border} ${themeCfg.muted}`
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={isTranslatingCurrent}
              onClick={() => {
                void runTranslateChapter(chapterIndex, translateLangCode, true);
              }}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-[#D96B27] hover:bg-[#ea7c38] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isTranslatingCurrent ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{translatedHtml ? 'Terjemah Ulang' : 'Terjemah Bab Ini'}</span>
            </button>

            <button
              type="button"
              disabled={!translatedHtml}
              onClick={() => setShowTranslatedChapter((v) => !v)}
              className={`min-h-[40px] px-3 py-2 rounded-xl border ${themeCfg.border} disabled:opacity-40 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer`}
            >
              {showTranslatedChapter ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Teks Asli</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Hasil Terjemah</span>
                </>
              )}
            </button>
          </div>

          {translatedHtml && (
            <div className="flex items-center justify-between pt-1 text-[11px]">
              <span className={themeCfg.muted}>Status cache bab ini:</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-semibold">
                Tersimpan offline
              </span>
            </div>
          )}
        </div>
      )}

      {/* TYPOGRAPHY, COMFORT & THEME POPOVER */}
      {fontMenuOpen && (
        <div
          className={`fixed right-2.5 sm:right-5 top-[calc(max(0.5rem,env(safe-area-inset-top))+64px)] z-40 w-72 max-w-[calc(100vw-1.25rem)] max-h-[calc(100dvh-110px)] overflow-y-auto ${themeCfg.surface} backdrop-blur-2xl border ${themeCfg.border} rounded-2xl p-4 shadow-2xl space-y-4`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-xs font-semibold uppercase tracking-wider ${themeCfg.muted}`}>
              Tampilan Buku
            </span>
            <button
              type="button"
              onClick={() => setFontMenuOpen(false)}
              className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label className={`block text-[11px] mb-1.5 ${themeCfg.muted}`}>Tema Baca</label>
            <div className="grid grid-cols-4 gap-1.5">
              {(Object.keys(THEME_STYLES) as EbookTheme[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTheme(key)}
                  className={`min-h-[34px] rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    theme === key
                      ? 'border-[#D96B27] ring-2 ring-[#D96B27]/40'
                      : themeCfg.border
                  } ${THEME_STYLES[key].bg} ${THEME_STYLES[key].text}`}
                >
                  {THEME_STYLES[key].label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className={`block text-[11px] mb-1.5 ${themeCfg.muted}`}>Jenis Huruf</label>
            <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border ${themeCfg.border}`}>
              <button
                type="button"
                onClick={() => setFontFamily('serif')}
                className={`min-h-[34px] rounded-lg text-xs font-serif cursor-pointer ${
                  fontFamily === 'serif' ? 'bg-[#D96B27] text-white font-semibold' : themeCfg.muted
                }`}
              >
                Serif (Buku)
              </button>
              <button
                type="button"
                onClick={() => setFontFamily('sans')}
                className={`min-h-[34px] rounded-lg text-xs font-sans cursor-pointer ${
                  fontFamily === 'sans' ? 'bg-[#D96B27] text-white font-semibold' : themeCfg.muted
                }`}
              >
                Sans (Modern)
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className={themeCfg.muted}>Ukuran Huruf</span>
              <span className="font-mono font-semibold tabular-nums">{fontSize}px</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.max(13, s - 1))}
                className={`min-h-[36px] flex-1 rounded-xl border ${themeCfg.border} text-sm font-bold cursor-pointer`}
              >
                A-
              </button>
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.min(28, s + 1))}
                className={`min-h-[36px] flex-1 rounded-xl border ${themeCfg.border} text-base font-bold cursor-pointer`}
              >
                A+
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className={themeCfg.muted}>Spasi Baris</span>
              <span className="font-mono font-semibold tabular-nums">{lineHeight.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min={1.3}
              max={2.1}
              step={0.1}
              value={lineHeight}
              onChange={(e) => setLineHeight(Number(e.target.value))}
              className="comic-scrubber w-full"
            />
          </div>

          {/* Eye Comfort Controls */}
          <div className={`pt-3 border-t ${themeCfg.border} space-y-3`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <Sun className="w-3.5 h-3.5 text-[#D96B27]" />
                Kenyamanan Mata
              </span>
              {(comfort.brightness !== 100 || comfort.warmth !== 0) && (
                <button
                  type="button"
                  onClick={onResetComfort}
                  className="text-[11px] font-semibold text-[#D96B27] hover:underline cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
            <div>
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className={themeCfg.muted}>Kecerahan Layar</span>
                <span className="font-mono font-semibold tabular-nums">{comfort.brightness}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={115}
                step={5}
                value={comfort.brightness}
                onChange={(e) => onChangeBrightness(Number(e.target.value))}
                className="comic-scrubber w-full"
              />
            </div>
            <div>
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className={themeCfg.muted}>Filter Hangat (Anti Cahaya Biru)</span>
                <span className="font-mono font-semibold tabular-nums">{comfort.warmth}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                step={5}
                value={comfort.warmth}
                onChange={(e) => onChangeWarmth(Number(e.target.value))}
                className="comic-scrubber w-full"
              />
            </div>
          </div>

          {/* Auto-Scroll & Reduce Color */}
          <div className={`pt-3 border-t ${themeCfg.border} space-y-2.5`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold">Auto-Scroll (Mode Gulir)</p>
                <p className={`text-[10px] ${themeCfg.muted}`}>Gulir teks otomatis ke bawah</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (layoutMode !== 'scroll') {
                    setLayoutMode('scroll');
                    setAutoScrollActive(true);
                  } else {
                    setAutoScrollActive((v) => !v);
                  }
                }}
                className={`min-h-[34px] px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                  autoScrollActive && layoutMode === 'scroll'
                    ? 'bg-[#D96B27] text-white'
                    : `border ${themeCfg.border} ${themeCfg.muted}`
                }`}
              >
                {autoScrollActive && layoutMode === 'scroll' ? (
                  <Pause className="w-3 h-3" />
                ) : (
                  <Play className="w-3 h-3" />
                )}
                <span>{autoScrollActive && layoutMode === 'scroll' ? 'Jalan' : 'Mulai'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold">Mode Hitam Putih</p>
                <p className={`text-[10px] ${themeCfg.muted}`}>Reduce Color · Skala abu-abu</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={reduceColor}
                onClick={onToggleReduceColor}
                className={`min-h-[34px] px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  reduceColor
                    ? 'bg-[#24211E] text-white'
                    : `border ${themeCfg.border} ${themeCfg.muted}`
                }`}
              >
                {reduceColor ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold">Efek Peel (Balik Halaman)</p>
                <p className={`text-[10px] ${themeCfg.muted}`}>Lipat kertas realistis (mode halaman)</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={peelEnabled}
                onClick={togglePeelEnabled}
                className={`min-h-[34px] px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  peelEnabled
                    ? 'bg-[#D96B27] text-white'
                    : `border ${themeCfg.border} ${themeCfg.muted}`
                }`}
              >
                {peelEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            {wakeLockSupported && (
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold">Layar Tetap Menyala</p>
                  <p className={`text-[10px] ${themeCfg.muted}`}>Cegah layar tidur saat membaca</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={keepAwake}
                  onClick={toggleKeepAwake}
                  className={`min-h-[34px] px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    keepAwake
                      ? 'bg-[#D96B27] text-white'
                      : `border ${themeCfg.border} ${themeCfg.muted}`
                  }`}
                >
                  {keepAwake ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TABLE OF CONTENTS, BOOKMARKS & HIGHLIGHTS DRAWER */}
      {tocOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-xs flex"
          onClick={() => setTocOpen(false)}
        >
          <aside
            className={`w-80 max-w-[88vw] h-full ${themeCfg.surface} border-r ${themeCfg.border} flex flex-col pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`px-3.5 py-3 border-b ${themeCfg.border} flex items-center justify-between gap-2`}>
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-4 h-4 text-[#D96B27] shrink-0" />
                <span className="text-sm font-bold truncate">Navigasi Buku</span>
              </div>
              <button
                type="button"
                onClick={() => setTocOpen(false)}
                className="p-1.5 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 3-Tab Switcher */}
            <div className={`px-3 py-2 border-b ${themeCfg.border}`}>
              <div className={`grid grid-cols-3 gap-1 p-1 rounded-xl border ${themeCfg.border}`}>
                <button
                  type="button"
                  onClick={() => setSidebarTab('toc')}
                  className={`py-1.5 px-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    sidebarTab === 'toc' ? 'bg-[#D96B27] text-white' : themeCfg.muted
                  }`}
                >
                  Bab ({ebook.chapters.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarTab('bookmarks')}
                  className={`py-1.5 px-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    sidebarTab === 'bookmarks' ? 'bg-[#D96B27] text-white' : themeCfg.muted
                  }`}
                >
                  Mark ({bookmarks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarTab('highlights')}
                  className={`py-1.5 px-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    sidebarTab === 'highlights' ? 'bg-[#D96B27] text-white' : themeCfg.muted
                  }`}
                >
                  Sorot ({highlights.length})
                </button>
              </div>
            </div>

            {sidebarTab === 'toc' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className={`px-3 py-2 border-b ${themeCfg.border}`}>
                  <div className={`flex items-center gap-2 px-2.5 h-9 rounded-xl border ${themeCfg.border} bg-black/5`}>
                    <Search className={`w-3.5 h-3.5 shrink-0 ${themeCfg.muted}`} />
                    <input
                      type="text"
                      value={bookSearchQuery}
                      onChange={(e) => setBookSearchQuery(e.target.value)}
                      placeholder="Cari kata di buku..."
                      aria-label="Cari kata di dalam buku"
                      className="flex-1 min-w-0 bg-transparent text-xs outline-none placeholder:opacity-60"
                    />
                    {bookSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setBookSearchQuery('')}
                        aria-label="Hapus pencarian"
                        className="p-0.5 rounded-full opacity-70 hover:opacity-100 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                  {bookSearchQuery.trim().length >= 2 ? (
                    bookSearchResults.length === 0 ? (
                      <p className={`text-xs text-center py-8 px-3 ${themeCfg.muted}`}>
                        Tidak ada hasil untuk “{bookSearchQuery.trim()}”.
                      </p>
                    ) : (
                      bookSearchResults.map((res) => (
                        <button
                          key={res.index}
                          type="button"
                          onClick={() => {
                            setChapterIndex(res.index);
                            setTocOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors cursor-pointer space-y-1 ${
                            res.index === chapterIndex
                              ? 'bg-[#D96B27]/15 border border-[#D96B27]/40'
                              : 'hover:bg-black/5 border border-transparent'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold truncate">
                              {res.index + 1}. {res.title}
                            </span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-[#D96B27]/15 text-[#D96B27] shrink-0 tabular-nums">
                              {res.count}x
                            </span>
                          </div>
                          <p className={`text-[11px] leading-relaxed line-clamp-2 ${themeCfg.muted}`}>
                            {res.snippet}
                          </p>
                        </button>
                      ))
                    )
                  ) : (
                    ebook.chapters.map((ch, idx) => {
                      const hasBm = bookmarks.some((b) => b.index === idx);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => {
                            setChapterIndex(idx);
                            setTocOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-colors flex items-center gap-2.5 cursor-pointer ${
                            idx === chapterIndex
                              ? 'bg-[#D96B27] text-white font-semibold'
                              : 'hover:bg-black/5'
                          }`}
                        >
                          <span className="font-mono text-[11px] opacity-70 tabular-nums shrink-0">
                            {idx + 1}.
                          </span>
                          <span className="truncate flex-1">{ch.title}</span>
                          {hasBm && <Bookmark className="w-3.5 h-3.5 shrink-0 fill-current" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {sidebarTab === 'bookmarks' && (
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                <button
                  type="button"
                  onClick={() => void toggleCurrentBookmark()}
                  className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-[#D96B27] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {activeBookmark ? (
                    <BookmarkCheck className="w-4 h-4" />
                  ) : (
                    <Bookmark className="w-4 h-4" />
                  )}
                  <span>
                    {activeBookmark ? 'Hapus Bookmark Bab Ini' : 'Tandai Bab Ini'}
                  </span>
                </button>

                {bookmarks.length === 0 ? (
                  <p className={`text-xs text-center py-6 px-2 ${themeCfg.muted}`}>
                    Belum ada bookmark. Ketuk ikon pita di bilah bawah untuk menandai bab.
                  </p>
                ) : (
                  bookmarks.map((bm) => (
                    <div key={bm.id} className={`p-2.5 rounded-xl border ${themeCfg.border} space-y-1`}>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (bm.subPage !== undefined && layoutMode === 'paginated') {
                              pendingSubPageJumpRef.current = bm.subPage;
                            }
                            setChapterIndex(bm.index);
                            setTocOpen(false);
                          }}
                          className="text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <p className="text-xs font-bold truncate hover:text-[#D96B27]">
                            Bab {bm.index + 1}: {bm.label}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteBookmarkById(bm.id)}
                          className={`p-1 rounded hover:text-red-500 ${themeCfg.muted} cursor-pointer`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {editingBookmarkId === bm.id ? (
                        <div className="space-y-1.5 pt-1">
                          <input
                            type="text"
                            autoFocus
                            value={bookmarkNoteDraft}
                            onChange={(e) => setBookmarkNoteDraft(e.target.value)}
                            placeholder="Tulis catatan..."
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleSaveBookmarkNote(bm, bookmarkNoteDraft);
                              if (e.key === 'Escape') setEditingBookmarkId(null);
                            }}
                            className={`w-full px-2.5 py-1.5 rounded-lg border ${themeCfg.border} bg-transparent text-xs focus:outline-none focus:border-[#D96B27]`}
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingBookmarkId(null)}
                              className={`px-2 py-1 text-[10px] ${themeCfg.muted} cursor-pointer`}
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveBookmarkNote(bm, bookmarkNoteDraft)}
                              className="px-2.5 py-1 rounded bg-[#D96B27] text-white text-[10px] font-semibold cursor-pointer"
                            >
                              Simpan
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBookmarkId(bm.id);
                            setBookmarkNoteDraft(bm.note || '');
                          }}
                          className={`text-left w-full text-[11px] ${themeCfg.muted} hover:underline cursor-pointer`}
                        >
                          {bm.note ? `“${bm.note}”` : '+ Tambah catatan'}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {sidebarTab === 'highlights' && (
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                <p className={`text-[11px] leading-snug ${themeCfg.muted}`}>
                  Blok/pilih teks langsung di halaman buku untuk menyorot kutipan penting.
                </p>

                {highlights.length === 0 ? (
                  <p className={`text-xs text-center py-6 px-2 ${themeCfg.muted}`}>
                    Belum ada sorotan teks.
                  </p>
                ) : (
                  highlights.map((hl) => {
                    const colorDot =
                      HIGHLIGHT_COLORS.find((c) => c.id === hl.color)?.dotClass || 'bg-amber-400';
                    return (
                      <div key={hl.id} className={`p-2.5 rounded-xl border ${themeCfg.border} space-y-1.5`}>
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setChapterIndex(hl.chapterIndex);
                              setTocOpen(false);
                            }}
                            className="flex items-center gap-1.5 text-[11px] font-bold hover:text-[#D96B27] cursor-pointer"
                          >
                            <span className={`w-2.5 h-2.5 rounded-full ${colorDot}`} />
                            <span>Bab {hl.chapterIndex + 1}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteHighlightById(hl.id)}
                            className={`p-1 rounded hover:text-red-500 ${themeCfg.muted} cursor-pointer`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-xs italic leading-snug line-clamp-3">“{hl.quote}”</p>
                        {hl.note && (
                          <p className={`text-[11px] ${themeCfg.muted}`}>Catatan: {hl.note}</p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* BOOK CONTENT STAGE */}
      <main
        ref={mainStageRef}
        className={`flex-1 h-full w-full overflow-hidden relative ${
          reduceColor ? 'grayscale contrast-105' : ''
        }`}
        onClick={handleTapZone}
        onMouseUp={checkTextSelection}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {layoutMode === 'paginated' ? (
          <>
            <div
              ref={pagedViewportRef}
              style={{
                filter: `brightness(${comfort.brightness}%)`,
                visibility: peelSession ? 'hidden' : 'visible',
              }}
              className="h-full w-full overflow-hidden pt-[calc(max(0.5rem,env(safe-area-inset-top))+58px)] pb-[calc(max(0.625rem,env(safe-area-inset-bottom))+64px)]"
            >
              <div
                ref={pagedContentRef}
                className={`ebook-prose select-text h-full px-6 ${
                  fontFamily === 'serif' ? 'font-serif' : 'font-sans'
                }`}
                style={{
                  fontSize: `${fontSize}px`,
                  lineHeight,
                  columnWidth: 'calc(100vw - 3rem)',
                  columnGap: '3rem',
                  columnFill: 'auto',
                  height: '100%',
                }}
                dangerouslySetInnerHTML={{ __html: renderedChapterHtml }}
              />
            </div>

            {peelSession && (
              <EbookPeelOverlay
                ref={peelOverlayRef}
                session={peelSession}
                theme={theme}
                fontFamily={fontFamily}
                fontSize={fontSize}
                lineHeight={lineHeight}
                brightness={comfort.brightness}
              />
            )}
          </>
        ) : (
          <div
            ref={scrollContainerRef}
            style={{ WebkitOverflowScrolling: 'touch', filter: `brightness(${comfort.brightness}%)` }}
            className="h-full w-full overflow-y-auto pt-[calc(max(0.5rem,env(safe-area-inset-top))+62px)] pb-[calc(max(0.625rem,env(safe-area-inset-bottom))+80px)] px-5 sm:px-10"
          >
            <article
              className={`ebook-prose select-text max-w-2xl mx-auto ${
                fontFamily === 'serif' ? 'font-serif' : 'font-sans'
              }`}
              style={{ fontSize: `${fontSize}px`, lineHeight }}
              dangerouslySetInnerHTML={{ __html: renderedChapterHtml }}
            />

            <div className="max-w-2xl mx-auto mt-12 pt-6 border-t border-current/15 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={chapterIndex <= 0}
                onClick={(e) => {
                  e.stopPropagation();
                  setChapterIndex((c) => Math.max(0, c - 1));
                }}
                className={`min-h-[44px] px-4 py-2 rounded-full border ${themeCfg.border} text-xs font-semibold disabled:opacity-35 cursor-pointer`}
              >
                ← Bab Sebelumnya
              </button>
              <button
                type="button"
                disabled={chapterIndex >= ebook.chapters.length - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  setChapterIndex((c) => Math.min(ebook.chapters.length - 1, c + 1));
                }}
                className="min-h-[44px] px-4 py-2 rounded-full bg-[#D96B27] text-white text-xs font-semibold disabled:opacity-35 cursor-pointer"
              >
                Bab Berikutnya →
              </button>
            </div>
          </div>
        )}

        {/* Warm Blue-Light Eye Comfort Overlay */}
        {comfort.warmth > 0 && (
          <div
            className="fixed inset-0 z-[26] pointer-events-none"
            style={{
              backgroundColor: `rgba(255, 148, 40, ${(comfort.warmth / 100) * 0.6})`,
              mixBlendMode: 'multiply',
            }}
          />
        )}

        {isTranslatingCurrent && (
          <div
            className={`fixed top-[calc(max(0.5rem,env(safe-area-inset-top))+68px)] left-1/2 -translate-x-1/2 z-28 px-3.5 py-1.5 rounded-full ${themeCfg.surface} border ${themeCfg.border} text-xs font-medium shadow-xl backdrop-blur-md flex items-center gap-2 pointer-events-none max-w-[calc(100vw-2rem)]`}
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D96B27] shrink-0" />
            <span className="truncate">
              Menerjemahkan bab ke {currentTranslateLang.label}...
            </span>
          </div>
        )}

        {/* Floating Text Selection Highlight Creator */}
        {pendingSelectionQuote && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`fixed bottom-[calc(max(0.625rem,env(safe-area-inset-bottom))+72px)] left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md z-35 ${themeCfg.surface} backdrop-blur-xl border ${themeCfg.border} rounded-2xl p-3.5 shadow-2xl space-y-2.5`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Highlighter className="w-4 h-4 text-[#D96B27]" />
                <span>Sorot Kutipan Teks</span>
              </div>
              <button
                type="button"
                onClick={() => setPendingSelectionQuote(null)}
                className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className={`text-xs italic line-clamp-2 ${themeCfg.muted}`}>
              “{pendingSelectionQuote}”
            </p>
            <input
              type="text"
              value={pendingHighlightNote}
              onChange={(e) => setPendingHighlightNote(e.target.value)}
              placeholder="Tambah catatan (opsional)..."
              className={`w-full px-3 py-1.5 rounded-xl border ${themeCfg.border} bg-transparent text-xs focus:outline-none focus:border-[#D96B27]`}
            />
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] ${themeCfg.muted}`}>Pilih warna sorotan:</span>
              <div className="flex items-center gap-2">
                {HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void handleCreateHighlight(c.id)}
                    title={`Sorot ${c.label}`}
                    className={`w-7 h-7 rounded-full ${c.dotClass} border-2 border-white shadow hover:scale-110 transition-transform cursor-pointer`}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Selected Highlight Inspector */}
        {selectedHighlight && !pendingSelectionQuote && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`fixed bottom-[calc(max(0.625rem,env(safe-area-inset-bottom))+72px)] left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md z-35 ${themeCfg.surface} backdrop-blur-xl border ${themeCfg.border} rounded-2xl p-3.5 shadow-2xl space-y-2`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium italic line-clamp-3 flex-1">
                “{selectedHighlight.quote}”
              </p>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleDeleteHighlightById(selectedHighlight.id)}
                  title="Hapus Sorotan"
                  className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedHighlight(null)}
                  className="p-1.5 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {selectedHighlight.note && (
              <p className={`text-xs ${themeCfg.muted}`}>Catatan: {selectedHighlight.note}</p>
            )}
          </div>
        )}

        {/* Floating Auto-Scroll Control Pill (Scroll Layout) */}
        {layoutMode === 'scroll' && !pendingSelectionQuote && !selectedHighlight && (
          <div className="fixed left-3 bottom-[calc(76px+env(safe-area-inset-bottom,0px))] z-35 flex items-center gap-1 bg-zinc-900/92 backdrop-blur-md border border-white/12 rounded-full p-1 shadow-xl text-white">
            <button
              type="button"
              onClick={() => setAutoScrollActive((v) => !v)}
              aria-label={autoScrollActive ? 'Jeda Auto-Scroll' : 'Mulai Auto-Scroll'}
              className={`min-h-[36px] px-2.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                autoScrollActive ? 'bg-[#D96B27] text-white' : 'hover:bg-zinc-800 text-zinc-200'
              }`}
            >
              {autoScrollActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{autoScrollActive ? 'Auto' : 'Gulir'}</span>
            </button>
            <button
              type="button"
              onClick={() => setAutoScrollSpeed((s) => (s >= 5 ? 1 : s + 1))}
              title="Ubah kecepatan gulir"
              className="min-h-[36px] min-w-[36px] px-2 rounded-full hover:bg-zinc-800 text-[11px] font-mono font-bold text-zinc-200 cursor-pointer tabular-nums"
            >
              {autoScrollSpeed}x
            </button>
          </div>
        )}
      </main>

      {/* NEXT VOLUME FLOATING PILL (Last Chapter / Last Subpage) */}
      {nextBook &&
        onOpenNextBook &&
        !nextBannerDismissed &&
        !pendingSelectionQuote &&
        !selectedHighlight &&
        chapterIndex >= ebook.chapters.length - 1 &&
        (layoutMode === 'scroll' || subPage >= subPageCount - 1) && (
          <div
            className={`fixed inset-x-3 z-30 flex justify-center pointer-events-none transition-all duration-300 ${
              toolbarsVisible
                ? 'bottom-[calc(max(0.625rem,env(safe-area-inset-bottom))+4.5rem)]'
                : 'bottom-[max(1rem,env(safe-area-inset-bottom))]'
            }`}
          >
            <div
              className={`pointer-events-auto liquid-sheen max-w-sm rounded-full ${themeCfg.surface} backdrop-blur-2xl border ${themeCfg.border} ${
                theme === 'dark' || theme === 'amoled'
                  ? 'shadow-[0_12px_32px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.12)]'
                  : 'shadow-[0_10px_28px_rgba(28,24,18,0.16),inset_0_1px_0_rgba(255,255,255,0.75)]'
              } pl-3.5 pr-1.5 py-1.5 flex items-center gap-2`}
            >
              <button
                type="button"
                onClick={onOpenNextBook}
                className="flex items-center gap-2 text-xs font-semibold cursor-pointer min-w-0"
              >
                <span className="truncate max-w-[210px] sm:max-w-[260px]">
                  Lanjut: {nextBook.title}
                </span>
                <span className="w-6 h-6 rounded-full bg-[#D96B27] text-white flex items-center justify-center shrink-0">
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => setNextBannerDismissed(true)}
                aria-label="Tutup saran volume berikutnya"
                className={`w-6 h-6 rounded-full ${themeCfg.muted} hover:bg-black/10 flex items-center justify-center shrink-0 cursor-pointer`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* BOTTOM FLOATING LIQUID GLASS SCRUBBER TOOLBAR */}
      <div
        className={`toolbar-transition fixed bottom-[max(0.625rem,env(safe-area-inset-bottom))] inset-x-2.5 sm:inset-x-4 z-30 flex justify-center pointer-events-none ${
          toolbarsVisible ? '' : 'toolbar-hidden-bottom'
        }`}
      >
        <footer
          className={`pointer-events-auto liquid-sheen w-full max-w-3xl rounded-full ${themeCfg.surface} backdrop-blur-2xl border ${themeCfg.border} ${
            theme === 'dark' || theme === 'amoled'
              ? 'shadow-[0_14px_40px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.12)]'
              : 'shadow-[0_12px_34px_rgba(28,24,18,0.14),inset_0_1px_0_rgba(255,255,255,0.75)]'
          } px-2.5 sm:px-4 py-1.5 flex items-center gap-2 sm:gap-3`}
        >
          <button
            type="button"
            disabled={chapterIndex <= 0 && (layoutMode === 'scroll' || subPage <= 0)}
            onClick={goPrev}
            className="min-h-[38px] min-w-[38px] p-2 rounded-full bg-black/5 hover:bg-black/10 active:scale-95 transition-all disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer"
            title="Sebelumnya"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="flex-1 flex items-center gap-2 sm:gap-3 min-w-0">
            {jumpOpen ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = parseInt(jumpDraft, 10);
                  if (!Number.isNaN(parsed) && ebook.chapters.length > 0) {
                    const target = Math.max(0, Math.min(ebook.chapters.length - 1, parsed - 1));
                    if (target !== chapterIndex) {
                      setChapterIndex(target);
                    }
                  }
                  jumpCancelRef.current = false;
                  setJumpOpen(false);
                }}
                className="flex items-center gap-1 shrink-0"
              >
                <span className={`text-[11px] font-mono ${themeCfg.muted}`}>Bab</span>
                <input
                  type="number"
                  inputMode="numeric"
                  enterKeyHint="go"
                  min={1}
                  max={Math.max(1, ebook.chapters.length)}
                  value={jumpDraft}
                  onChange={(e) => setJumpDraft(e.target.value)}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={() => {
                    if (!jumpCancelRef.current) {
                      const parsed = parseInt(jumpDraft, 10);
                      if (!Number.isNaN(parsed) && ebook.chapters.length > 0) {
                        const target = Math.max(0, Math.min(ebook.chapters.length - 1, parsed - 1));
                        if (target !== chapterIndex) {
                          setChapterIndex(target);
                        }
                      }
                    }
                    jumpCancelRef.current = false;
                    setJumpOpen(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      jumpCancelRef.current = true;
                      setJumpOpen(false);
                    }
                  }}
                  autoFocus
                  aria-label="Lompat ke bab"
                  className={`w-12 h-7 px-1.5 rounded-lg border ${themeCfg.border} bg-black/5 text-center text-xs font-mono font-semibold outline-none focus:border-[#D96B27] tabular-nums`}
                />
                <span className={`text-[11px] font-mono ${themeCfg.muted} tabular-nums`}>
                  /{ebook.chapters.length}
                </span>
                <button
                  type="submit"
                  onMouseDown={(e) => e.preventDefault()}
                  aria-label="Lompat ke bab ini"
                  title="Lompat"
                  className="w-7 h-7 rounded-full bg-[#D96B27] hover:bg-[#C25B1C] active:scale-90 text-white flex items-center justify-center shrink-0 transition-transform cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  jumpCancelRef.current = false;
                  setJumpDraft(String(chapterIndex + 1));
                  setJumpOpen(true);
                }}
                title="Ketuk untuk lompat ke bab"
                className="text-xs font-mono font-semibold whitespace-nowrap tabular-nums px-1.5 py-1 rounded-full hover:bg-black/5 active:scale-95 transition-all cursor-pointer"
              >
                Bab {chapterIndex + 1}/{ebook.chapters.length}
                {layoutMode === 'paginated' && subPageCount > 1
                  ? ` · ${subPage + 1}/${subPageCount}`
                  : ''}
              </button>
            )}
            <input
              type="range"
              min={0}
              max={Math.max(0, ebook.chapters.length - 1)}
              value={chapterIndex}
              onChange={(e) => setChapterIndex(Number(e.target.value))}
              className="comic-scrubber flex-1 min-w-0"
            />
          </div>

          <button
            type="button"
            onClick={() => void toggleCurrentBookmark()}
            aria-label="Tandai Bab (B)"
            title={activeBookmark ? 'Hapus Bookmark Bab Ini (B)' : 'Tandai Bab Ini ke Bookmark (B)'}
            className={`min-h-[38px] min-w-[38px] p-2 rounded-full transition-all active:scale-95 flex items-center justify-center shrink-0 cursor-pointer ${
              activeBookmark
                ? 'bg-[#D96B27] text-white shadow-sm'
                : 'bg-black/5 hover:bg-black/10'
            }`}
          >
            {activeBookmark ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
          </button>

          <button
            type="button"
            disabled={
              chapterIndex >= ebook.chapters.length - 1 &&
              (layoutMode === 'scroll' || subPage >= subPageCount - 1)
            }
            onClick={goNext}
            className="min-h-[38px] min-w-[38px] p-2 rounded-full bg-black/5 hover:bg-black/10 active:scale-95 transition-all disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer"
            title="Berikutnya"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </footer>
      </div>
    </div>
  );
};
