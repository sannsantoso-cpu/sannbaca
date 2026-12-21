import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Book,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Columns,
  Contrast,
  Eye,
  EyeOff,
  File as FileIcon,
  HelpCircle,
  Keyboard,
  Languages,
  Library,
  Loader2,
  Maximize,
  PanelLeft,
  Pause,
  Play,
  RefreshCw,
  Rows,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Sun,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  deleteBookmark,
  getBookmarksForBook,
  getTranslationsForBook,
  saveBookmark,
  saveTranslationCache,
} from '../services/libraryDb';
import { TRANSLATE_LANGUAGES, translateComicPageImage } from '../services/translateService';
import { useWakeLock } from '../hooks/useWakeLock';
import type {
  BookBookmark,
  ComicPage,
  FitMode,
  ReadDirection,
  ReaderComfortSettings,
  TranslatedRegion,
  ViewMode,
} from '../types/comic';

interface ReaderViewProps {
  bookId: string;
  title: string;
  pages: ComicPage[];
  initialPage: number;
  reduceColor: boolean;
  comfort: ReaderComfortSettings;
  onChangeBrightness: (brightness: number) => void;
  onChangeWarmth: (warmth: number) => void;
  onResetComfort: () => void;
  onToggleReduceColor: () => void;
  onPageChange: (pageIndex: number) => void;
  onClose: () => void;
  onToast: (message: string, type?: 'info' | 'error') => void;
  nextBook?: { id: string; title: string } | null;
  onOpenNextBook?: () => void;
}

interface PeelEngineState {
  active: boolean;
  dragging: boolean;
  animating: boolean;
  rafId: number | null;
  hoverRafId: number | null;
  side: 'left' | 'right';
  targetIndex: number;
  progress: number;
  pointerYRatio: number;
  hoverSide: 'left' | 'right' | null;
  bookRect: { left: number; top: number; width: number; height: number; isSpread: boolean } | null;
  currentLeafImg: HTMLImageElement | null;
  currentStationaryImg: HTMLImageElement | null;
  underneathLeafImg: HTMLImageElement | null;
  backOfLeafImg: HTMLImageElement | null;
  stationaryIsLeft: boolean;
  activeLeafIsRight: boolean;
  velocityX: number;
}

function easeOutQuint(t: number): number {
  return 1 - Math.pow(1 - t, 5);
}

function loadImageElement(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function drawImageContainInBox(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return;
  const scale = Math.min(boxW / img.naturalWidth, boxH / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const dx = boxX + (boxW - dw) * 0.5;
  const dy = boxY + (boxH - dh) * 0.5;
  ctx.drawImage(img, dx, dy, dw, dh);
}

const isMobileViewport = () => (typeof window !== 'undefined' ? window.innerWidth < 768 : false);

export const ReaderView: React.FC<ReaderViewProps> = ({
  bookId,
  title,
  pages,
  initialPage,
  reduceColor,
  comfort,
  onChangeBrightness,
  onChangeWarmth,
  onResetComfort,
  onToggleReduceColor,
  onPageChange,
  onClose,
  onToast,
  nextBook = null,
  onOpenNextBook,
}) => {
  const savedPrefs = useMemo(() => {
    try {
      const raw = localStorage.getItem('sannbaca_comic_prefs_v1');
      if (!raw) return null;
      return JSON.parse(raw) as Partial<{
        viewMode: ViewMode;
        direction: ReadDirection;
        fitMode: FitMode;
        coverOffset: boolean;
        peelEnabled: boolean;
      }>;
    } catch {
      return null;
    }
  }, []);

  const [currentIndex, setCurrentIndex] = useState(() =>
    Math.min(Math.max(0, pages.length - 1), Math.max(0, initialPage))
  );
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    savedPrefs?.viewMode === 'single' ||
    savedPrefs?.viewMode === 'double' ||
    savedPrefs?.viewMode === 'webtoon'
      ? savedPrefs.viewMode
      : 'single'
  );
  const [direction, setDirection] = useState<ReadDirection>(() =>
    savedPrefs?.direction === 'ltr' || savedPrefs?.direction === 'rtl'
      ? savedPrefs.direction
      : 'ltr'
  );
  const [fitMode, setFitMode] = useState<FitMode>(() => {
    if (
      savedPrefs?.fitMode === 'height' ||
      savedPrefs?.fitMode === 'width' ||
      savedPrefs?.fitMode === 'original'
    ) {
      return savedPrefs.fitMode;
    }
    return isMobileViewport() && window.innerHeight > window.innerWidth ? 'width' : 'height';
  });
  const [coverOffset, setCoverOffset] = useState<boolean>(() =>
    typeof savedPrefs?.coverOffset === 'boolean' ? savedPrefs.coverOffset : true
  );
  const [peelEnabled, setPeelEnabled] = useState<boolean>(() =>
    typeof savedPrefs?.peelEnabled === 'boolean' ? savedPrefs.peelEnabled : true
  );
  const [zoom, setZoom] = useState(1.0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'pages' | 'bookmarks'>('pages');
  const [toolbarsVisible, setToolbarsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [translateMenuOpen, setTranslateMenuOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [showZoomFab, setShowZoomFab] = useState(false);
  const [peelCanvasVisible, setPeelCanvasVisible] = useState(false);
  const [stageHiddenForPeel, setStageHiddenForPeel] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpDraft, setJumpDraft] = useState('');
  const jumpCancelRef = useRef(false);
  const [nextBannerDismissed, setNextBannerDismissed] = useState(false);

  const { keepAwake, toggleKeepAwake, wakeLockSupported } = useWakeLock(true);

  useEffect(() => {
    setNextBannerDismissed(false);
    setJumpOpen(false);
  }, [bookId]);

  const [bookmarks, setBookmarks] = useState<BookBookmark[]>([]);
  const [editingBookmarkNote, setEditingBookmarkNote] = useState<string | null>(null);
  const [bookmarkNoteDraft, setBookmarkNoteDraft] = useState('');

  const [autoScrollActive, setAutoScrollActive] = useState(false);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState<number>(2);

  const [translateLangCode, setTranslateLangCode] = useState<string>(() => {
    try {
      return localStorage.getItem('bacaansann_translate_lang') || 'id';
    } catch {
      return 'id';
    }
  });
  const [translateMode, setTranslateMode] = useState<'fast' | 'accurate'>(() => {
    try {
      return localStorage.getItem('bacaansann_translate_mode') === 'accurate' ? 'accurate' : 'fast';
    } catch {
      return 'fast';
    }
  });
  const [autoTranslate, setAutoTranslate] = useState(false);
  const [showTranslateOverlay, setShowTranslateOverlay] = useState(true);
  const [translationCache, setTranslationCache] = useState<Record<string, TranslatedRegion[]>>({});
  const [translatingKeys, setTranslatingKeys] = useState<Record<string, boolean>>({});
  const [selectedRegion, setSelectedRegion] = useState<{
    pageIdx: number;
    region: TranslatedRegion;
  } | null>(null);

  const viewerRef = useRef<HTMLElement | null>(null);
  const pageStageRef = useRef<HTMLDivElement | null>(null);
  const webtoonStageRef = useRef<HTMLDivElement | null>(null);
  const peelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoneLeftRef = useRef<HTMLDivElement | null>(null);
  const zoneCenterRef = useRef<HTMLDivElement | null>(null);
  const zoneRightRef = useRef<HTMLDivElement | null>(null);
  const zoomFabTimerRef = useRef<number | null>(null);
  const scrollTickingRef = useRef(false);
  const inFlightTranslateRef = useRef<Map<string, AbortController>>(new Map());
  const translationCacheRef = useRef<Record<string, TranslatedRegion[]>>({});
  translationCacheRef.current = translationCache;

  const stateRef = useRef({
    currentIndex,
    viewMode,
    direction,
    fitMode,
    coverOffset,
    peelEnabled,
    reduceColor,
    zoom,
    pages,
  });
  stateRef.current = {
    currentIndex,
    viewMode,
    direction,
    fitMode,
    coverOffset,
    peelEnabled,
    reduceColor,
    zoom,
    pages,
  };

  const peelRef = useRef<PeelEngineState>({
    active: false,
    dragging: false,
    animating: false,
    rafId: null,
    hoverRafId: null,
    side: 'right',
    targetIndex: 0,
    progress: 0,
    pointerYRatio: 0.72,
    hoverSide: null,
    bookRect: null,
    currentLeafImg: null,
    currentStationaryImg: null,
    underneathLeafImg: null,
    backOfLeafImg: null,
    stationaryIsLeft: true,
    activeLeafIsRight: true,
    velocityX: 0,
  });

  // Notify parent when page changes
  useEffect(() => {
    onPageChange(currentIndex);
  }, [currentIndex, onPageChange]);

  // Android Hardware Back button integration via browser history
  useEffect(() => {
    let closedByBack = false;
    window.history.pushState({ bacaanSannReader: true }, '');
    const handlePopState = () => {
      closedByBack = true;
      onClose();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (!closedByBack && window.history.state?.bacaanSannReader) {
        window.history.back();
      }
    };
  }, [onClose]);

  const getSpreadIndices = useCallback(
    (index: number, mode = viewMode, offset = coverOffset, total = pages.length): number[] => {
      if (total === 0) return [];
      if (mode !== 'double') return [index];
      if (offset) {
        if (index === 0) return [0];
        const pairStart = index % 2 === 1 ? index : index - 1;
        return pairStart + 1 < total ? [pairStart, pairStart + 1] : [pairStart];
      }
      const pairStart = index % 2 === 0 ? index : index - 1;
      return pairStart + 1 < total ? [pairStart, pairStart + 1] : [pairStart];
    },
    [viewMode, coverOffset, pages.length]
  );

  const visibleIndices = useMemo(
    () => getSpreadIndices(currentIndex),
    [getSpreadIndices, currentIndex]
  );

  const orderedIndices = useMemo(
    () => (direction === 'rtl' ? [...visibleIndices].reverse() : visibleIndices),
    [direction, visibleIndices]
  );

  const currentTranslateLang = useMemo(
    () => TRANSLATE_LANGUAGES.find((l) => l.code === translateLangCode) || TRANSLATE_LANGUAGES[0],
    [translateLangCode]
  );

  // Persist selected translation language & mode; reset cache when opening a new comic
  useEffect(() => {
    try {
      localStorage.setItem('bacaansann_translate_lang', translateLangCode);
    } catch {
      // ignore storage quota errors
    }
  }, [translateLangCode]);

  useEffect(() => {
    try {
      localStorage.setItem('bacaansann_translate_mode', translateMode);
    } catch {
      // ignore storage quota errors
    }
  }, [translateMode]);

  useEffect(() => {
    try {
      localStorage.setItem(
        'sannbaca_comic_prefs_v1',
        JSON.stringify({ viewMode, direction, fitMode, coverOffset, peelEnabled })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [viewMode, direction, fitMode, coverOffset, peelEnabled]);

  // Hydrate persistent offline translation cache & bookmarks when opening a book
  useEffect(() => {
    inFlightTranslateRef.current.forEach((ctrl) => ctrl.abort());
    inFlightTranslateRef.current.clear();
    setTranslatingKeys({});
    setSelectedRegion(null);
    setAutoScrollActive(false);

    let active = true;
    void Promise.all([getTranslationsForBook(bookId), getBookmarksForBook(bookId)]).then(
      ([cachedTranslations, savedBookmarks]) => {
        if (!active) return;
        const map: Record<string, TranslatedRegion[]> = {};
        cachedTranslations.forEach((entry) => {
          if (entry.kind === 'comic' && Array.isArray(entry.regions)) {
            map[`${entry.index}:${entry.langCode}`] = entry.regions;
          }
        });
        setTranslationCache(map);
        setBookmarks(savedBookmarks);
      }
    );

    return () => {
      active = false;
    };
  }, [bookId, pages]);

  useEffect(() => {
    setSelectedRegion(null);
  }, [currentIndex, translateLangCode]);

  useEffect(() => {
    const inFlight = inFlightTranslateRef.current;
    return () => {
      inFlight.forEach((ctrl) => ctrl.abort());
      inFlight.clear();
    };
  }, []);

  // Bookmark helpers
  const activeBookmark = useMemo(
    () => bookmarks.find((b) => b.index === currentIndex) || null,
    [bookmarks, currentIndex]
  );

  const toggleCurrentBookmark = useCallback(async () => {
    const existing = bookmarks.find((b) => b.index === currentIndex);
    if (existing) {
      await deleteBookmark(existing.id);
      setBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
      onToast(`Bookmark halaman ${currentIndex + 1} dihapus.`, 'info');
      return;
    }
    const newBm: BookBookmark = {
      id: `${bookId}:comic:${currentIndex}`,
      bookId,
      kind: 'comic',
      index: currentIndex,
      label: `Halaman ${currentIndex + 1}`,
      createdAt: Date.now(),
    };
    await saveBookmark(newBm);
    setBookmarks((prev) =>
      [...prev, newBm].sort((a, b) => a.index - b.index)
    );
    onToast(`Halaman ${currentIndex + 1} ditandai ke Bookmark.`, 'info');
  }, [bookId, bookmarks, currentIndex, onToast]);

  const handleSaveBookmarkNote = useCallback(async (bm: BookBookmark, noteText: string) => {
    const updated: BookBookmark = { ...bm, note: noteText.trim() || undefined };
    await saveBookmark(updated);
    setBookmarks((prev) => prev.map((item) => (item.id === bm.id ? updated : item)));
    setEditingBookmarkNote(null);
  }, []);

  const handleDeleteBookmarkById = useCallback(async (id: string) => {
    await deleteBookmark(id);
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  // Webtoon Auto-Scroll loop
  useEffect(() => {
    if (!autoScrollActive || viewMode !== 'webtoon') return;
    let rafId = 0;
    let lastTime = performance.now();
    const pxPerSecond = 38 * autoScrollSpeed;

    const tick = (now: number) => {
      const el = viewerRef.current;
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
  }, [autoScrollActive, autoScrollSpeed, viewMode]);

  useEffect(() => {
    if (viewMode !== 'webtoon' && autoScrollActive) {
      setAutoScrollActive(false);
    }
  }, [autoScrollActive, viewMode]);

  const translateSinglePage = useCallback(
    async (pageIdx: number, langCode: string, force = false, silent = false) => {
      const page = pages[pageIdx];
      if (!page?.url) return;
      const cacheKey = `${pageIdx}:${langCode}`;
      if (!force && translationCacheRef.current[cacheKey]) return;
      if (inFlightTranslateRef.current.has(cacheKey)) {
        if (!force) return;
        inFlightTranslateRef.current.get(cacheKey)?.abort();
      }

      const langOption =
        TRANSLATE_LANGUAGES.find((l) => l.code === langCode) || TRANSLATE_LANGUAGES[0];
      const controller = new AbortController();
      inFlightTranslateRef.current.set(cacheKey, controller);
      setTranslatingKeys((prev) => ({ ...prev, [cacheKey]: true }));

      try {
        const regions = await translateComicPageImage(
          page.url,
          langOption.apiName,
          controller.signal,
          translateMode
        );
        setTranslationCache((prev) => ({ ...prev, [cacheKey]: regions }));
        void saveTranslationCache({
          key: `${bookId}:comic:${pageIdx}:${langCode}`,
          bookId,
          kind: 'comic',
          index: pageIdx,
          langCode,
          regions,
          updatedAt: Date.now(),
        });
        if (!silent) {
          setShowTranslateOverlay(true);
          if (force && regions.length === 0) {
            onToast(`Tidak ditemukan teks yang perlu diterjemahkan di halaman ${pageIdx + 1}.`, 'info');
          }
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError' && !silent) {
          onToast(
            err instanceof Error ? err.message : 'Gagal menerjemahkan halaman komik.',
            'error'
          );
          if (autoTranslate) {
            setAutoTranslate(false);
          }
        }
      } finally {
        inFlightTranslateRef.current.delete(cacheKey);
        setTranslatingKeys((prev) => {
          const next = { ...prev };
          delete next[cacheKey];
          return next;
        });
      }
    },
    [autoTranslate, bookId, onToast, pages, translateMode]
  );

  const activeTranslateIndices = useMemo(
    () => (viewMode === 'webtoon' ? [currentIndex] : visibleIndices),
    [currentIndex, viewMode, visibleIndices]
  );

  // Auto-translate active visible page(s) and quietly prefetch next 2 pages
  useEffect(() => {
    if (!autoTranslate) return;
    const missingActive = activeTranslateIndices.filter(
      (idx) => !translationCacheRef.current[`${idx}:${translateLangCode}`]
    );

    const timer = window.setTimeout(() => {
      if (missingActive.length > 0) {
        missingActive.forEach((idx) => {
          void translateSinglePage(idx, translateLangCode, false, false);
        });
        return;
      }

      // Active page(s) are already cached: prefetch up to 2 upcoming pages in background
      const maxActive = Math.max(...activeTranslateIndices);
      const candidates = [maxActive + 1, maxActive + 2].filter(
        (idx) =>
          idx >= 0 &&
          idx < pages.length &&
          !translationCacheRef.current[`${idx}:${translateLangCode}`] &&
          !inFlightTranslateRef.current.has(`${idx}:${translateLangCode}`)
      );
      candidates.slice(0, 1).forEach((idx) => {
        void translateSinglePage(idx, translateLangCode, false, true);
      });
    }, 60);

    return () => window.clearTimeout(timer);
  }, [
    activeTranslateIndices,
    autoTranslate,
    pages.length,
    translateLangCode,
    translateSinglePage,
    translationCache,
  ]);

  const isTranslatingActive = useMemo(
    () => activeTranslateIndices.some((idx) => Boolean(translatingKeys[`${idx}:${translateLangCode}`])),
    [activeTranslateIndices, translateLangCode, translatingKeys]
  );

  const activeTranslatedCount = useMemo(
    () =>
      activeTranslateIndices.reduce((sum, idx) => {
        const regions = translationCache[`${idx}:${translateLangCode}`];
        return sum + (regions ? regions.length : 0);
      }, 0),
    [activeTranslateIndices, translateLangCode, translationCache]
  );

  const hasTranslatedActive = useMemo(
    () =>
      activeTranslateIndices.some((idx) =>
        Boolean(translationCache[`${idx}:${translateLangCode}`])
      ),
    [activeTranslateIndices, translateLangCode, translationCache]
  );

  const toggleAutoTranslate = useCallback(() => {
    setAutoTranslate((prev) => {
      const next = !prev;
      if (next) {
        setShowTranslateOverlay(true);
      }
      onToast(
        next
          ? `Auto Translate (${currentTranslateLang.label}) aktif — memindai halaman otomatis`
          : 'Auto Translate dinonaktifkan',
        'info'
      );
      return next;
    });
  }, [currentTranslateLang.label, onToast]);

  const getNextIndex = useCallback(
    (fromIdx: number) => {
      const s = stateRef.current;
      const total = s.pages.length;
      if (total === 0) return fromIdx;
      if (s.viewMode === 'double') {
        const currentSpread = getSpreadIndices(fromIdx, s.viewMode, s.coverOffset, total);
        const lastVisible = Math.max(...currentSpread);
        return Math.min(total - 1, lastVisible + 1);
      }
      return Math.min(total - 1, fromIdx + 1);
    },
    [getSpreadIndices]
  );

  const getPrevIndex = useCallback(
    (fromIdx: number) => {
      const s = stateRef.current;
      const total = s.pages.length;
      if (total === 0) return fromIdx;
      if (s.viewMode === 'double') {
        const currentSpread = getSpreadIndices(fromIdx, s.viewMode, s.coverOffset, total);
        const firstVisible = Math.min(...currentSpread);
        const prevTarget = Math.max(0, firstVisible - 1);
        const prevSpread = getSpreadIndices(prevTarget, s.viewMode, s.coverOffset, total);
        return Math.min(...prevSpread);
      }
      return Math.max(0, fromIdx - 1);
    },
    [getSpreadIndices]
  );

  // ==================== 3D PAGE PEEL ENGINE ====================
  const resizePeelCanvas = useCallback(() => {
    const canvas = peelCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }, []);

  const stopPeelAnimation = useCallback(() => {
    const peel = peelRef.current;
    if (peel.rafId) {
      cancelAnimationFrame(peel.rafId);
      peel.rafId = null;
    }
    if (peel.hoverRafId) {
      cancelAnimationFrame(peel.hoverRafId);
      peel.hoverRafId = null;
    }
    peel.active = false;
    peel.dragging = false;
    peel.animating = false;
    peel.progress = 0;
    setPeelCanvasVisible(false);
    setStageHiddenForPeel(false);
  }, []);

  const measureBookStageRect = useCallback(() => {
    const stage = pageStageRef.current;
    const imgs = stage ? Array.from(stage.querySelectorAll('img')) : [];
    if (imgs.length === 0) {
      const w = Math.min(window.innerWidth * 0.88, 640);
      const h = window.innerHeight * 0.82;
      return {
        left: (window.innerWidth - w) / 2,
        top: (window.innerHeight - h) / 2,
        width: w,
        height: h,
        isSpread: false,
      };
    }
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    imgs.forEach((img) => {
      const r = img.getBoundingClientRect();
      minX = Math.min(minX, r.left);
      minY = Math.min(minY, r.top);
      maxX = Math.max(maxX, r.right);
      maxY = Math.max(maxY, r.bottom);
    });
    return {
      left: minX,
      top: minY,
      width: Math.max(60, maxX - minX),
      height: Math.max(80, maxY - minY),
      isSpread: imgs.length === 2,
    };
  }, []);

  const prepareSingleLeafTextures = useCallback(
    async (side: 'left' | 'right', targetIdx: number) => {
      const s = stateRef.current;
      const peel = peelRef.current;
      const rect = measureBookStageRect();
      peel.bookRect = rect;
      peel.side = side;
      peel.targetIndex = targetIdx;

      const curIndices = getSpreadIndices(s.currentIndex, s.viewMode, s.coverOffset, s.pages.length);
      const tgtIndices = getSpreadIndices(targetIdx, s.viewMode, s.coverOffset, s.pages.length);
      const curOrdered = s.direction === 'rtl' ? [...curIndices].reverse() : curIndices;
      const tgtOrdered = s.direction === 'rtl' ? [...tgtIndices].reverse() : tgtIndices;

      const loadByIdx = async (idx: number | undefined) =>
        idx !== undefined && s.pages[idx] ? await loadImageElement(s.pages[idx].url) : null;

      if (s.viewMode === 'double' && curOrdered.length === 2) {
        if (side === 'right') {
          peel.activeLeafIsRight = true;
          peel.stationaryIsLeft = true;
          peel.currentStationaryImg = await loadByIdx(curOrdered[0]);
          peel.currentLeafImg = await loadByIdx(curOrdered[1]);
          peel.backOfLeafImg = await loadByIdx(tgtOrdered[0]);
          peel.underneathLeafImg = tgtOrdered.length === 2 ? await loadByIdx(tgtOrdered[1]) : null;
        } else {
          peel.activeLeafIsRight = false;
          peel.stationaryIsLeft = false;
          peel.currentLeafImg = await loadByIdx(curOrdered[0]);
          peel.currentStationaryImg = await loadByIdx(curOrdered[1]);
          if (tgtOrdered.length === 2) {
            peel.underneathLeafImg = await loadByIdx(tgtOrdered[0]);
            peel.backOfLeafImg = await loadByIdx(tgtOrdered[1]);
          } else {
            peel.underneathLeafImg = null;
            peel.backOfLeafImg = await loadByIdx(tgtOrdered[0]);
          }
        }
      } else {
        peel.activeLeafIsRight = side === 'right';
        peel.stationaryIsLeft = false;
        peel.currentStationaryImg = null;
        peel.currentLeafImg = await loadByIdx(curOrdered[0]);
        peel.underneathLeafImg = await loadByIdx(tgtOrdered[0]);
        peel.backOfLeafImg = peel.underneathLeafImg;
      }
    },
    [getSpreadIndices, measureBookStageRect]
  );

  const renderSingleLeafPeelFrame = useCallback(() => {
    resizePeelCanvas();
    const canvas = peelCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    const peel = peelRef.current;
    const rect = peel.bookRect;
    if (!canvas || !ctx || !rect) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    ctx.clearRect(0, 0, vw, vh);

    const p = Math.max(0.001, Math.min(0.999, peel.progress));
    const sinP = Math.sin(p * Math.PI);
    const isSpread = stateRef.current.viewMode === 'double' && rect.isSpread;
    const leafW = isSpread ? rect.width * 0.5 : rect.width;
    const leafH = rect.height;
    const spineX = isSpread
      ? rect.left + leafW
      : peel.side === 'right'
        ? rect.left
        : rect.left + rect.width;

    const activeBox = peel.activeLeafIsRight
      ? { x: spineX, y: rect.top, w: leafW, h: leafH }
      : { x: spineX - leafW, y: rect.top, w: leafW, h: leafH };

    const stationaryBox = peel.stationaryIsLeft
      ? { x: spineX - leafW, y: rect.top, w: leafW, h: leafH }
      : { x: spineX, y: rect.top, w: leafW, h: leafH };

    if (isSpread && peel.currentStationaryImg) {
      ctx.save();
      ctx.fillStyle = '#121215';
      ctx.fillRect(stationaryBox.x, stationaryBox.y, stationaryBox.w, stationaryBox.h);
      drawImageContainInBox(
        ctx,
        peel.currentStationaryImg,
        stationaryBox.x,
        stationaryBox.y,
        stationaryBox.w,
        stationaryBox.h
      );
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = '#121215';
    ctx.fillRect(activeBox.x, activeBox.y, activeBox.w, activeBox.h);
    if (peel.underneathLeafImg) {
      drawImageContainInBox(
        ctx,
        peel.underneathLeafImg,
        activeBox.x,
        activeBox.y,
        activeBox.w,
        activeBox.h
      );
    }
    const revealDarkness = Math.max(0, Math.pow(1 - p, 1.35) * 0.48);
    ctx.fillStyle = `rgba(0, 0, 0, ${revealDarkness})`;
    ctx.fillRect(activeBox.x, activeBox.y, activeBox.w, activeBox.h);
    ctx.restore();

    const yBias = (peel.pointerYRatio - 0.5) * 2;
    const foldDist = p * leafW;
    const cornerTilt =
      yBias * (1 - Math.pow(p, 1.6)) * Math.min(leafW * 0.62, foldDist * 0.85 + 28);
    const arch = sinP * (leafW * 0.085);

    let creaseTopX: number, creaseBotX: number, midCtrlX: number;
    if (peel.side === 'right') {
      const baseCreaseX = activeBox.x + activeBox.w - foldDist;
      creaseTopX = baseCreaseX - cornerTilt * 0.55;
      creaseBotX = baseCreaseX + cornerTilt * 0.55;
      midCtrlX = (creaseTopX + creaseBotX) * 0.5 - arch;
    } else {
      const baseCreaseX = activeBox.x + foldDist;
      creaseTopX = baseCreaseX + cornerTilt * 0.55;
      creaseBotX = baseCreaseX - cornerTilt * 0.55;
      midCtrlX = (creaseTopX + creaseBotX) * 0.5 + arch;
    }

    const midY = activeBox.y + leafH * 0.5;

    ctx.save();
    ctx.beginPath();
    if (peel.side === 'right') {
      ctx.moveTo(activeBox.x - 2, activeBox.y - 2);
      ctx.lineTo(creaseTopX, activeBox.y - 2);
      ctx.quadraticCurveTo(midCtrlX, midY, creaseBotX, activeBox.y + leafH + 2);
      ctx.lineTo(activeBox.x - 2, activeBox.y + leafH + 2);
    } else {
      ctx.moveTo(activeBox.x + activeBox.w + 2, activeBox.y - 2);
      ctx.lineTo(creaseTopX, activeBox.y - 2);
      ctx.quadraticCurveTo(midCtrlX, midY, creaseBotX, activeBox.y + leafH + 2);
      ctx.lineTo(activeBox.x + activeBox.w + 2, activeBox.y + leafH + 2);
    }
    ctx.closePath();
    ctx.clip();

    ctx.fillStyle = '#121215';
    ctx.fillRect(activeBox.x, activeBox.y, activeBox.w, activeBox.h);
    if (peel.currentLeafImg) {
      drawImageContainInBox(
        ctx,
        peel.currentLeafImg,
        activeBox.x,
        activeBox.y,
        activeBox.w,
        activeBox.h
      );
    }

    const creaseMidX = (creaseTopX + creaseBotX) * 0.5;
    const shadowW = Math.max(22, leafW * 0.16 * sinP);
    const gradFront =
      peel.side === 'right'
        ? ctx.createLinearGradient(creaseMidX - shadowW, 0, creaseMidX, 0)
        : ctx.createLinearGradient(creaseMidX + shadowW, 0, creaseMidX, 0);
    gradFront.addColorStop(0, 'rgba(0,0,0,0)');
    gradFront.addColorStop(0.65, 'rgba(0,0,0,0.12)');
    gradFront.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = gradFront;
    ctx.fillRect(activeBox.x, activeBox.y, activeBox.w, activeBox.h);
    ctx.restore();

    const liftWidth = foldDist * 0.94;
    if (liftWidth > 1.5) {
      const liftTopX = peel.side === 'right' ? creaseTopX - liftWidth : creaseTopX + liftWidth;
      const liftBotX = peel.side === 'right' ? creaseBotX - liftWidth : creaseBotX + liftWidth;
      const liftMidCtrlX =
        peel.side === 'right' ? midCtrlX - liftWidth * 1.05 : midCtrlX + liftWidth * 1.05;
      const verticalLift = sinP * 18;
      const topLiftY = activeBox.y - verticalLift * (yBias < 0 ? 1.15 : 0.65);
      const botLiftY = activeBox.y + leafH + verticalLift * (yBias > 0 ? 1.15 : 0.55);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(creaseTopX, activeBox.y);
      ctx.quadraticCurveTo(midCtrlX, midY, creaseBotX, activeBox.y + leafH);
      ctx.lineTo(liftBotX, botLiftY);
      ctx.quadraticCurveTo(liftMidCtrlX, midY - verticalLift * 0.25, liftTopX, topLiftY);
      ctx.closePath();

      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 28 * sinP + 6;
      ctx.shadowOffsetX = peel.side === 'right' ? -14 * sinP - 3 : 14 * sinP + 3;
      ctx.shadowOffsetY = 8 * sinP + 2;

      ctx.fillStyle = '#F3EFE6';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.clip();

      const flapSpanH = botLiftY - topLiftY;
      const destBox =
        peel.side === 'right'
          ? { x: creaseMidX - foldDist, y: topLiftY, w: foldDist, h: flapSpanH }
          : { x: creaseMidX, y: topLiftY, w: foldDist, h: flapSpanH };

      if (peel.backOfLeafImg) {
        const backX = peel.side === 'right' ? destBox.x : destBox.x + destBox.w - leafW;
        ctx.save();
        ctx.globalAlpha = 0.65;
        drawImageContainInBox(ctx, peel.backOfLeafImg, backX, destBox.y, leafW, destBox.h);
        ctx.restore();
      }

      const cylGrad = ctx.createLinearGradient(creaseMidX, 0, liftMidCtrlX, 0);
      cylGrad.addColorStop(0, 'rgba(0, 0, 0, 0.34)');
      cylGrad.addColorStop(0.18, 'rgba(255, 255, 255, 0.22)');
      cylGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.12)');
      cylGrad.addColorStop(0.82, 'rgba(0, 0, 0, 0.08)');
      cylGrad.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
      ctx.fillStyle = cylGrad;
      ctx.fillRect(
        Math.min(creaseMidX, liftMidCtrlX) - 40,
        topLiftY - 20,
        Math.abs(liftMidCtrlX - creaseMidX) + 80,
        flapSpanH + 40
      );

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    if (isSpread) {
      ctx.save();
      const spGrad = ctx.createLinearGradient(spineX - 18, 0, spineX + 18, 0);
      spGrad.addColorStop(0, 'rgba(0,0,0,0)');
      spGrad.addColorStop(0.42, 'rgba(0,0,0,0.32)');
      spGrad.addColorStop(0.5, 'rgba(0,0,0,0.62)');
      spGrad.addColorStop(0.58, 'rgba(0,0,0,0.32)');
      spGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = spGrad;
      ctx.fillRect(spineX - 18, rect.top, 36, leafH);
      ctx.restore();
    }
  }, [resizePeelCanvas]);

  const triggerAutomatedPeel = useCallback(
    async (targetIdx: number, side: 'left' | 'right') => {
      const peel = peelRef.current;
      if (peel.animating) stopPeelAnimation();
      peel.active = true;
      peel.animating = true;
      peel.progress = 0.03;
      peel.pointerYRatio = 0.72;

      await prepareSingleLeafTextures(side, targetIdx);
      setPeelCanvasVisible(true);
      setStageHiddenForPeel(true);

      const startTime = performance.now();
      const duration = 440;

      const step = (now: number) => {
        if (!peel.animating) return;
        const t = Math.min(1, (now - startTime) / duration);
        peel.progress = easeOutQuint(t);
        renderSingleLeafPeelFrame();

        if (t < 1) {
          peel.rafId = requestAnimationFrame(step);
        } else {
          setCurrentIndex(targetIdx);
          stopPeelAnimation();
        }
      };
      peel.rafId = requestAnimationFrame(step);
    },
    [prepareSingleLeafTextures, renderSingleLeafPeelFrame, stopPeelAnimation]
  );

  const animatePeelSnap = useCallback(
    (completeTurn: boolean) => {
      const peel = peelRef.current;
      peel.dragging = false;
      peel.animating = true;
      const startP = peel.progress;
      const endP = completeTurn ? 1.0 : 0.0;
      const startTime = performance.now();
      const dist = Math.abs(endP - startP);
      const duration = Math.max(180, Math.min(420, dist * 420));

      const step = (now: number) => {
        if (!peel.animating) return;
        const t = Math.min(1, (now - startTime) / duration);
        peel.progress = startP + (endP - startP) * easeOutQuint(t);
        renderSingleLeafPeelFrame();

        if (t < 1) {
          peel.rafId = requestAnimationFrame(step);
        } else {
          if (completeTurn) {
            setCurrentIndex(peel.targetIndex);
          }
          stopPeelAnimation();
        }
      };
      peel.rafId = requestAnimationFrame(step);
    },
    [renderSingleLeafPeelFrame, stopPeelAnimation]
  );

  const animateHoverDogEar = useCallback(
    (targetP: number, targetY: number) => {
      const peel = peelRef.current;
      if (peel.hoverRafId) cancelAnimationFrame(peel.hoverRafId);
      const tick = () => {
        if (peel.dragging || peel.animating) return;
        const diffP = targetP - peel.progress;
        const diffY = targetY - peel.pointerYRatio;
        if (Math.abs(diffP) < 0.002 && Math.abs(diffY) < 0.005) {
          peel.progress = targetP;
          peel.pointerYRatio = targetY;
          if (targetP <= 0.003 && !peel.hoverSide) {
            setPeelCanvasVisible(false);
          } else {
            renderSingleLeafPeelFrame();
          }
          peel.hoverRafId = null;
          return;
        }
        peel.progress += diffP * 0.24;
        peel.pointerYRatio += diffY * 0.24;
        renderSingleLeafPeelFrame();
        peel.hoverRafId = requestAnimationFrame(tick);
      };
      peel.hoverRafId = requestAnimationFrame(tick);
    },
    [renderSingleLeafPeelFrame]
  );

  const goToPage = useCallback(
    (index: number, withPeel = false, peelSide: 'left' | 'right' | null = null) => {
      const s = stateRef.current;
      const total = s.pages.length;
      if (total === 0) return;
      const clamped = Math.max(0, Math.min(total - 1, index));
      if (clamped === s.currentIndex && s.viewMode !== 'webtoon') return;

      if (withPeel && s.peelEnabled && s.viewMode !== 'webtoon') {
        const isForward = clamped > s.currentIndex;
        const side =
          peelSide ||
          (s.direction === 'ltr' ? (isForward ? 'right' : 'left') : isForward ? 'left' : 'right');
        triggerAutomatedPeel(clamped, side);
        return;
      }

      setCurrentIndex(clamped);
      if (s.viewMode === 'webtoon' && webtoonStageRef.current) {
        const targetImg = webtoonStageRef.current.querySelector(`img[data-index="${clamped}"]`);
        targetImg?.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    },
    [triggerAutomatedPeel]
  );

  const nextPage = useCallback(
    (withPeel = true) => {
      const s = stateRef.current;
      const nextIdx = getNextIndex(s.currentIndex);
      if (nextIdx !== s.currentIndex) {
        const side = s.direction === 'ltr' ? 'right' : 'left';
        goToPage(nextIdx, withPeel, side);
      }
    },
    [getNextIndex, goToPage]
  );

  const prevPage = useCallback(
    (withPeel = true) => {
      const s = stateRef.current;
      const prevIdx = getPrevIndex(s.currentIndex);
      if (prevIdx !== s.currentIndex) {
        const side = s.direction === 'ltr' ? 'left' : 'right';
        goToPage(prevIdx, withPeel, side);
      }
    },
    [getPrevIndex, goToPage]
  );

  // ==================== ZOOM CONTROLS & PINCH ====================
  const triggerZoomFab = useCallback(() => {
    setShowZoomFab(true);
    if (zoomFabTimerRef.current) window.clearTimeout(zoomFabTimerRef.current);
    zoomFabTimerRef.current = window.setTimeout(() => setShowZoomFab(false), 1500);
  }, []);

  const setZoomWithAnchor = useCallback(
    (value: number, mx?: number, my?: number) => {
      const v = viewerRef.current;
      const old = stateRef.current.zoom;
      const nextZoom = Math.max(0.25, Math.min(8, value));
      if (Math.abs(nextZoom - old) < 0.001) return;

      if (v) {
        const vr = v.getBoundingClientRect();
        const x = mx ?? vr.left + vr.width / 2;
        const y = my ?? vr.top + vr.height / 2;
        const stage = stateRef.current.viewMode === 'webtoon' ? webtoonStageRef.current : pageStageRef.current;
        if (stage) {
          const r1 = stage.getBoundingClientRect();
          const fx = r1.width ? (x - r1.left) / r1.width : 0.5;
          const fy = r1.height ? (y - r1.top) / r1.height : 0.5;
          setZoom(nextZoom);
          requestAnimationFrame(() => {
            const r2 = stage.getBoundingClientRect();
            v.scrollLeft += r2.left + fx * r2.width - x;
            v.scrollTop += r2.top + fy * r2.height - y;
          });
        } else {
          setZoom(nextZoom);
        }
      } else {
        setZoom(nextZoom);
      }
      triggerZoomFab();
    },
    [triggerZoomFab]
  );

  // Pointer & Touch gesture handlers for Left / Center / Right zones
  useEffect(() => {
    const leftEl = zoneLeftRef.current;
    const rightEl = zoneRightRef.current;
    const centerEl = zoneCenterRef.current;
    const viewerEl = viewerRef.current;
    if (!leftEl || !rightEl || !centerEl || !viewerEl) return;

    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastTime = 0;
    let activeSide: 'left' | 'right' | null = null;
    let dragStarted = false;
    let activePointerId: number | null = null;

    const getTargetForSide = (side: 'left' | 'right') => {
      const s = stateRef.current;
      if (s.direction === 'ltr') {
        return side === 'right' ? getNextIndex(s.currentIndex) : getPrevIndex(s.currentIndex);
      }
      return side === 'left' ? getNextIndex(s.currentIndex) : getPrevIndex(s.currentIndex);
    };

    const beginEdgeGesture = (side: 'left' | 'right', clientX: number, clientY: number) => {
      const s = stateRef.current;
      const peel = peelRef.current;
      if (s.viewMode === 'webtoon' || s.zoom > 1.01) return;
      if (peel.hoverRafId) {
        cancelAnimationFrame(peel.hoverRafId);
        peel.hoverRafId = null;
      }
      startX = clientX;
      startY = clientY;
      lastX = clientX;
      lastTime = performance.now();
      peel.velocityX = 0;
      activeSide = side;
      dragStarted = false;
    };

    const moveEdgeGesture = async (clientX: number, clientY: number) => {
      const s = stateRef.current;
      const peel = peelRef.current;
      if (!activeSide || s.viewMode === 'webtoon' || s.zoom > 1.01) return;

      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      peel.velocityX = (clientX - lastX) / dt;
      lastX = clientX;
      lastTime = now;

      const dx = clientX - startX;
      const dy = clientY - startY;

      if (!dragStarted) {
        if (Math.hypot(dx, dy) < 8) return;
        const targetIdx = getTargetForSide(activeSide);
        if (targetIdx === s.currentIndex || !s.peelEnabled) return;

        dragStarted = true;
        peel.active = true;
        peel.dragging = true;
        peel.hoverSide = null;
        await prepareSingleLeafTextures(activeSide, targetIdx);
        if (peel.bookRect) {
          peel.pointerYRatio = Math.max(
            0.08,
            Math.min(0.92, (clientY - peel.bookRect.top) / peel.bookRect.height)
          );
        }
        setPeelCanvasVisible(true);
        setStageHiddenForPeel(true);
      }

      if (peel.dragging && peel.bookRect) {
        const isSpread = s.viewMode === 'double' && peel.bookRect.isSpread;
        const leafSpan = isSpread ? peel.bookRect.width * 0.5 : peel.bookRect.width;
        const pullPx = activeSide === 'right' ? -dx : dx;
        const rawProgress = pullPx / Math.max(100, leafSpan * 0.88);
        const clampedTarget = Math.max(0.015, Math.min(0.985, rawProgress));
        peel.progress += (clampedTarget - peel.progress) * 0.65;

        const rawY = (clientY - peel.bookRect.top) / peel.bookRect.height;
        const clampedY = Math.max(0.08, Math.min(0.92, rawY));
        peel.pointerYRatio += (clampedY - peel.pointerYRatio) * 0.55;

        renderSingleLeafPeelFrame();
      }
    };

    const endEdgeGesture = (clientX: number, clientY: number) => {
      if (!activeSide) return;
      const peel = peelRef.current;
      const s = stateRef.current;
      const dx = clientX - startX;
      const dy = clientY - startY;
      const dist = Math.hypot(dx, dy);
      const sideUsed = activeSide;
      activeSide = null;

      if (dragStarted && peel.dragging) {
        const directionalVel = sideUsed === 'right' ? -peel.velocityX : peel.velocityX;
        const isQuickFlick = directionalVel > 0.42 && peel.progress > 0.08;
        const shouldComplete = peel.progress > 0.26 || isQuickFlick;
        animatePeelSnap(shouldComplete);
        dragStarted = false;
        return;
      }

      if (dist < 14) {
        const targetIdx = getTargetForSide(sideUsed);
        if (targetIdx !== s.currentIndex) {
          goToPage(targetIdx, true, sideUsed);
        }
      } else if (!s.peelEnabled && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) {
          s.direction === 'ltr' ? nextPage(false) : prevPage(false);
        } else {
          s.direction === 'ltr' ? prevPage(false) : nextPage(false);
        }
      }
    };

    const cleanups: Array<() => void> = [];

    const attachZone = (zoneEl: HTMLDivElement, side: 'left' | 'right') => {
      const onDown = (e: PointerEvent) => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
        if (peelRef.current.animating) return;
        activePointerId = e.pointerId;
        try {
          zoneEl.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        beginEdgeGesture(side, e.clientX, e.clientY);
      };

      const onMove = (e: PointerEvent) => {
        if (activePointerId !== null && e.pointerId === activePointerId) {
          moveEdgeGesture(e.clientX, e.clientY);
          return;
        }
        const peel = peelRef.current;
        if (
          peel.hoverSide === side &&
          !peel.dragging &&
          !peel.animating &&
          peel.bookRect &&
          e.pointerType === 'mouse'
        ) {
          const yRatio = Math.max(
            0.12,
            Math.min(0.88, (e.clientY - peel.bookRect.top) / peel.bookRect.height)
          );
          animateHoverDogEar(0.068, yRatio);
        }
      };

      const onUp = (e: PointerEvent) => {
        if (activePointerId !== null && e.pointerId !== activePointerId) return;
        activePointerId = null;
        endEdgeGesture(e.clientX, e.clientY);
      };

      const onCancel = () => {
        activePointerId = null;
        activeSide = null;
        if (peelRef.current.dragging) animatePeelSnap(false);
      };

      const onEnter = async (e: PointerEvent) => {
        const s = stateRef.current;
        const peel = peelRef.current;
        if (!s.peelEnabled || s.viewMode === 'webtoon' || peel.dragging || peel.animating) return;
        if (e.pointerType && e.pointerType !== 'mouse') return;
        const targetIdx = getTargetForSide(side);
        if (targetIdx === s.currentIndex) return;
        peel.hoverSide = side;
        await prepareSingleLeafTextures(side, targetIdx);
        if (peel.hoverSide === side && !peel.dragging && !peel.animating && peel.bookRect) {
          const yRatio = Math.max(
            0.12,
            Math.min(0.88, (e.clientY - peel.bookRect.top) / peel.bookRect.height)
          );
          peel.pointerYRatio = yRatio;
          setPeelCanvasVisible(true);
          animateHoverDogEar(0.068, yRatio);
        }
      };

      const onLeave = () => {
        const peel = peelRef.current;
        if (peel.hoverSide === side && !peel.dragging && !peel.animating) {
          peel.hoverSide = null;
          animateHoverDogEar(0.0, peel.pointerYRatio);
        }
      };

      zoneEl.addEventListener('pointerdown', onDown);
      zoneEl.addEventListener('pointermove', onMove);
      zoneEl.addEventListener('pointerup', onUp);
      zoneEl.addEventListener('pointercancel', onCancel);
      zoneEl.addEventListener('pointerenter', onEnter);
      zoneEl.addEventListener('pointerleave', onLeave);

      cleanups.push(() => {
        zoneEl.removeEventListener('pointerdown', onDown);
        zoneEl.removeEventListener('pointermove', onMove);
        zoneEl.removeEventListener('pointerup', onUp);
        zoneEl.removeEventListener('pointercancel', onCancel);
        zoneEl.removeEventListener('pointerenter', onEnter);
        zoneEl.removeEventListener('pointerleave', onLeave);
      });
    };

    attachZone(leftEl, 'left');
    attachZone(rightEl, 'right');

    // Center zone tap & horizontal swipe
    let centerStartX = 0;
    let centerStartY = 0;
    let centerPointerId: number | null = null;

    const onCenterDown = (e: PointerEvent) => {
      centerPointerId = e.pointerId;
      centerStartX = e.clientX;
      centerStartY = e.clientY;
    };

    const onCenterUp = (e: PointerEvent) => {
      if (centerPointerId !== null && e.pointerId !== centerPointerId) return;
      centerPointerId = null;
      const dx = e.clientX - centerStartX;
      const dy = e.clientY - centerStartY;
      if (Math.hypot(dx, dy) < 14) {
        setTranslateMenuOpen(false);
        setSettingsOpen((open) => {
          if (open) return false;
          setToolbarsVisible((vis) => !vis);
          return false;
        });
      } else if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx < 0) {
          stateRef.current.direction === 'ltr' ? nextPage(true) : prevPage(true);
        } else {
          stateRef.current.direction === 'ltr' ? prevPage(true) : nextPage(true);
        }
      }
    };

    centerEl.addEventListener('pointerdown', onCenterDown);
    centerEl.addEventListener('pointerup', onCenterUp);

    // Pinch-to-zoom & double-tap zoom
    const gap = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    let pinchStart = 0;
    let pinchBase = 1;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      stopPeelAnimation();
      pinchStart = gap(e.touches);
      pinchBase = stateRef.current.zoom;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pinchStart) return;
      e.preventDefault();
      const t = e.touches;
      setZoomWithAnchor(
        (pinchBase * gap(t)) / pinchStart,
        (t[0].clientX + t[1].clientX) / 2,
        (t[0].clientY + t[1].clientY) / 2
      );
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinchStart = 0;
    };

    const onDblClick = () => {
      setZoomWithAnchor(stateRef.current.zoom > 1.01 ? 1 : 2);
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoomWithAnchor(stateRef.current.zoom * (e.deltaY < 0 ? 1.1 : 0.9), e.clientX, e.clientY);
    };

    viewerEl.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    viewerEl.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
    viewerEl.addEventListener('touchend', onTouchEnd, { passive: true });
    viewerEl.addEventListener('dblclick', onDblClick);
    centerEl.addEventListener('dblclick', onDblClick);
    viewerEl.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      cleanups.forEach((fn) => fn());
      centerEl.removeEventListener('pointerdown', onCenterDown);
      centerEl.removeEventListener('pointerup', onCenterUp);
      viewerEl.removeEventListener('touchstart', onTouchStart, { capture: true });
      viewerEl.removeEventListener('touchmove', onTouchMove, { capture: true });
      viewerEl.removeEventListener('touchend', onTouchEnd);
      viewerEl.removeEventListener('dblclick', onDblClick);
      centerEl.removeEventListener('dblclick', onDblClick);
      viewerEl.removeEventListener('wheel', onWheel);
    };
  }, [
    animateHoverDogEar,
    animatePeelSnap,
    getNextIndex,
    getPrevIndex,
    goToPage,
    nextPage,
    prepareSingleLeafTextures,
    prevPage,
    renderSingleLeafPeelFrame,
    setZoomWithAnchor,
    stopPeelAnimation,
  ]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const s = stateRef.current;

      switch (e.key) {
        case 'ArrowRight':
          e.preventDefault();
          s.direction === 'ltr' ? nextPage(true) : prevPage(true);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          s.direction === 'ltr' ? prevPage(true) : nextPage(true);
          break;
        case ' ':
          e.preventDefault();
          e.shiftKey ? prevPage(true) : nextPage(true);
          break;
        case '1':
          stopPeelAnimation();
          setViewMode('single');
          break;
        case '2':
          stopPeelAnimation();
          setViewMode('double');
          break;
        case '3':
          stopPeelAnimation();
          setViewMode('webtoon');
          break;
        case 'm':
        case 'M':
          setDirection((d) => {
            const next = d === 'ltr' ? 'rtl' : 'ltr';
            onToast(
              `Arah baca diubah ke ${next === 'rtl' ? 'Manga (Kanan ke Kiri)' : 'Barat (Kiri ke Kanan)'}`,
              'info'
            );
            return next;
          });
          break;
        case 'p':
        case 'P':
          setPeelEnabled((p) => {
            if (p) stopPeelAnimation();
            onToast(`Efek kelupas halaman 3D: ${!p ? 'Aktif' : 'Nonaktif'}`, 'info');
            return !p;
          });
          break;
        case 'g':
        case 'G':
          onToggleReduceColor();
          onToast(
            `Mode Hitam Putih (Reduce Color): ${!s.reduceColor ? 'Aktif' : 'Nonaktif'}`,
            'info'
          );
          break;
        case 'l':
        case 'L':
          toggleAutoTranslate();
          break;
        case 'b':
        case 'B':
          void toggleCurrentBookmark();
          break;
        case 't':
        case 'T':
          setSidebarOpen((o) => !o);
          break;
        case 'f':
        case 'F':
          if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
          } else {
            document.exitFullscreen().catch(() => {});
          }
          break;
        case '+':
        case '=':
          setZoomWithAnchor(s.zoom + 0.15);
          break;
        case '-':
        case '_':
          setZoomWithAnchor(s.zoom - 0.15);
          break;
        case '0':
          setZoomWithAnchor(1.0);
          break;
        case '?':
          setShortcutsOpen((o) => !o);
          break;
        case 'Escape':
          setSettingsOpen(false);
          setTranslateMenuOpen(false);
          setShortcutsOpen(false);
          setSelectedRegion(null);
          break;
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [nextPage, onToast, onToggleReduceColor, prevPage, setZoomWithAnchor, stopPeelAnimation, toggleAutoTranslate, toggleCurrentBookmark]);

  // Webtoon scroll tracking
  const handleViewerScroll = () => {
    if (viewMode !== 'webtoon' || scrollTickingRef.current || !webtoonStageRef.current) return;
    scrollTickingRef.current = true;
    requestAnimationFrame(() => {
      const imgs = webtoonStageRef.current?.querySelectorAll<HTMLImageElement>('.webtoon-page');
      if (imgs) {
        const viewportMid = window.innerHeight / 2;
        let closestIdx = currentIndex;
        let minDist = Infinity;

        imgs.forEach((img) => {
          const rect = img.getBoundingClientRect();
          const imgMid = rect.top + rect.height / 2;
          const dist = Math.abs(imgMid - viewportMid);
          if (dist < minDist) {
            minDist = dist;
            closestIdx = Number(img.dataset.index);
          }
        });

        if (closestIdx !== currentIndex) {
          setCurrentIndex(closestIdx);
        }
      }
      scrollTickingRef.current = false;
    });
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {
        onToast('Layar penuh dibatasi oleh browser perangkat ini.', 'info');
      });
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const getWrapperFitClasses = () => {
    if (fitMode === 'height') {
      return viewMode === 'double'
        ? 'max-h-[90dvh] sm:max-h-[92dvh] max-w-[49%]'
        : 'max-h-[90dvh] sm:max-h-[92dvh] max-w-full';
    }
    if (fitMode === 'width') {
      return viewMode === 'double' ? 'w-[49%]' : 'w-full max-w-4xl';
    }
    return 'shrink-0';
  };

  const getFitClasses = () => {
    if (fitMode === 'height') {
      return 'max-h-[90dvh] sm:max-h-[92dvh] max-w-full w-auto h-auto object-contain block';
    }
    if (fitMode === 'width') {
      return 'w-full h-auto object-contain block';
    }
    return 'w-auto h-auto max-w-none block';
  };

  const renderTranslationOverlays = (pageIdx: number) => {
    if (!showTranslateOverlay) return null;
    const regions = translationCache[`${pageIdx}:${translateLangCode}`];
    if (!regions || regions.length === 0) return null;

    return regions.map((region, rIdx) => {
      const [ymin, xmin, ymax, xmax] = region.box_2d;
      const topPct = Math.max(0, Math.min(98, ymin / 10));
      const leftPct = Math.max(0, Math.min(98, xmin / 10));
      const widthPct = Math.max(5, Math.min(100 - leftPct, (xmax - xmin) / 10));
      const heightPct = Math.max(3.5, Math.min(100 - topPct, (ymax - ymin) / 10));
      const isSfx = region.kind === 'sfx';
      const isSelected =
        selectedRegion?.pageIdx === pageIdx && selectedRegion.region === region;

      // Dynamic compact font estimate relative to bubble box size & text length
      const areaFactor = Math.sqrt(widthPct * heightPct);
      const lenFactor = Math.max(1, Math.sqrt(region.translated.length / 18));
      const estPx = Math.max(6.2, Math.min(10.8, (areaFactor / lenFactor) * 0.48));

      return (
        <button
          key={`${pageIdx}-${rIdx}-${xmin}-${ymin}`}
          type="button"
          data-translate-bubble="true"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setSelectedRegion({ pageIdx, region });
          }}
          title={`${region.original} → ${region.translated}`}
          style={{
            top: `${topPct}%`,
            left: `${leftPct}%`,
            width: `${widthPct}%`,
            height: `${heightPct}%`,
            fontSize: `${estPx.toFixed(1)}px`,
          }}
          className={`absolute z-[15] pointer-events-auto rounded-md px-0.5 py-0.5 flex items-center justify-center text-center leading-[1.08] overflow-hidden break-words transition-all cursor-pointer select-text ${
            isSfx
              ? reduceColor
                ? 'bg-black/90 text-white border border-white/50 font-bold tracking-tight shadow-md'
                : 'bg-zinc-950/90 text-amber-200 border border-amber-400/45 font-bold tracking-tight shadow-md'
              : reduceColor
                ? 'bg-white/95 text-black border border-black/35 font-semibold shadow-sm'
                : 'bg-[#FDFBF7]/94 text-[#18181B] border border-zinc-900/20 font-semibold shadow-sm'
          } ${isSelected ? 'ring-2 ring-[#D96B27] scale-[1.03]' : ''}`}
        >
          <span className="line-clamp-6 w-full">{region.translated}</span>
        </button>
      );
    });
  };

  const scaled = Math.abs(zoom - 1) > 0.001;
  const stageStyle: React.CSSProperties =
    scaled && viewerRef.current
      ? {
          width: `${viewerRef.current.clientWidth * zoom}px`,
          minWidth: `${viewerRef.current.clientWidth * zoom}px`,
          height: `${viewerRef.current.clientHeight * zoom}px`,
          minHeight: `${viewerRef.current.clientHeight * zoom}px`,
          flexShrink: 0,
        }
      : {};

  const webtoonStyle: React.CSSProperties =
    scaled && viewerRef.current
      ? {
          width: `${Math.min(768, viewerRef.current.clientWidth) * zoom}px`,
          maxWidth: 'none',
          flexShrink: 0,
        }
      : {};

  const indicatorText =
    viewMode === 'double' && visibleIndices.length === 2
      ? `${visibleIndices[0] + 1}–${visibleIndices[1] + 1} / ${pages.length}`
      : `${currentIndex + 1} / ${pages.length}`;

  return (
    <div
      className={`flex-1 flex flex-col h-full w-full relative z-10 bg-transparent overflow-hidden ${
        zoom > 1.01 ? 'is-zoomed' : ''
      }`}
    >
      {/* TOP FLOATING LIQUID GLASS TOOLBAR */}
      <div
        className={`toolbar-transition fixed top-[max(0.5rem,env(safe-area-inset-top))] inset-x-2 sm:inset-x-4 z-30 flex justify-center pointer-events-none ${
          toolbarsVisible ? '' : 'toolbar-hidden-top'
        }`}
      >
        <header className="pointer-events-auto liquid-sheen w-full max-w-[1440px] rounded-[24px] bg-[#16161B]/78 backdrop-blur-2xl border border-white/14 shadow-[0_12px_36px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.14)] px-2 sm:px-3.5 py-1.5 flex items-center justify-between gap-1.5 sm:gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              stopPeelAnimation();
              onClose();
            }}
            title="Kembali ke Library"
            className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-zinc-800/90 hover:bg-zinc-700 active:bg-zinc-700 text-zinc-200 hover:text-white transition-colors flex items-center gap-1.5 text-xs font-medium shrink-0 cursor-pointer"
          >
            <Library className="w-4 h-4 text-[#D96B27]" />
            <span className="hidden sm:inline">Library</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen((o) => !o)}
            title="Daftar Halaman (T)"
            className="min-h-[38px] min-w-[38px] p-2 rounded-xl hover:bg-zinc-800 active:bg-zinc-800 text-zinc-300 hover:text-white transition-colors flex items-center justify-center shrink-0 cursor-pointer"
          >
            <PanelLeft className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
          <div className="h-5 w-[1px] bg-zinc-800 mx-0.5 hidden md:block shrink-0" />
          <h1 className="text-xs sm:text-sm font-medium text-zinc-200 truncate min-w-0 flex-1 sm:max-w-[200px] md:max-w-xs lg:max-w-md">
            {title}
          </h1>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Reading Mode */}
          <div className="flex items-center bg-zinc-950/85 p-0.5 sm:p-1 rounded-xl border border-zinc-800/80">
            <button
              type="button"
              onClick={() => {
                stopPeelAnimation();
                setViewMode('single');
              }}
              className={`min-h-[34px] px-2 sm:px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'single' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
              title="Satu Halaman (1)"
            >
              <FileIcon className="w-3.5 h-3.5" />
              <span className="hidden md:inline">1 Hal</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopPeelAnimation();
                setViewMode('double');
              }}
              className={`min-h-[34px] px-2 sm:px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'double' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
              title="Dua Halaman / Spread (2)"
            >
              <Columns className="w-3.5 h-3.5" />
              <span className="hidden md:inline">2 Hal</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopPeelAnimation();
                setViewMode('webtoon');
              }}
              className={`min-h-[34px] px-2 sm:px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'webtoon' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
              title="Gulir Vertikal Webtoon (3)"
            >
              <Rows className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Webtoon</span>
            </button>
          </div>

          {viewMode === 'double' && (
            <button
              type="button"
              onClick={() => setCoverOffset((c) => !c)}
              title="Mode Sampul Tunggal di Halaman Pertama"
              className={`hidden lg:flex min-h-[38px] px-2.5 py-1.5 rounded-xl bg-zinc-900 border text-xs font-medium items-center gap-1 transition-colors cursor-pointer ${
                coverOffset
                  ? 'border-indigo-500 text-indigo-400'
                  : 'border-zinc-800 text-zinc-400 hover:text-white'
              }`}
            >
              <Book className="w-4 h-4" />
              <span>Sampul</span>
            </button>
          )}

          {/* Reading Direction */}
          <button
            type="button"
            onClick={() => {
              const next = direction === 'ltr' ? 'rtl' : 'ltr';
              setDirection(next);
              onToast(
                `Arah baca diubah ke ${next === 'rtl' ? 'Manga (Kanan ke Kiri)' : 'Barat (Kiri ke Kanan)'}`,
                'info'
              );
            }}
            title="Arah Baca (M)"
            className="hidden sm:flex min-h-[38px] px-2 sm:px-2.5 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 text-xs font-medium items-center gap-1 transition-colors cursor-pointer"
          >
            {direction === 'rtl' ? (
              <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-400" />
            ) : (
              <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-400" />
            )}
            <span className="text-[11px] sm:text-xs">{direction.toUpperCase()}</span>
          </button>

          {/* Page Peel Toggle */}
          <button
            type="button"
            onClick={() => {
              setPeelEnabled((p) => {
                if (p) stopPeelAnimation();
                onToast(`Efek kelupas halaman 3D: ${!p ? 'Aktif' : 'Nonaktif'}`, 'info');
                return !p;
              });
            }}
            title="Efek Kelupas Halaman Buku (P)"
            className={`hidden lg:flex min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-medium items-center gap-1 transition-colors cursor-pointer ${
              peelEnabled
                ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-300'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400'
            }`}
          >
            <StickyNote className="w-4 h-4" />
            <span>{peelEnabled ? 'Peel: ON' : 'Peel: OFF'}</span>
          </button>

          {/* Reduce Color (B&W Mode) Toggle */}
          <button
            type="button"
            onClick={() => {
              onToggleReduceColor();
              onToast(
                `Mode Hitam Putih (Reduce Color): ${!reduceColor ? 'Aktif' : 'Nonaktif'}`,
                'info'
              );
            }}
            aria-pressed={reduceColor}
            title="Mode Hitam Putih / Reduce Color (G)"
            className={`hidden md:flex min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-medium items-center gap-1 transition-colors cursor-pointer ${
              reduceColor
                ? 'bg-zinc-100 border-zinc-200 text-zinc-950 font-semibold'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
            }`}
          >
            <Contrast className="w-4 h-4" />
            <span>{reduceColor ? 'B&W: ON' : 'B&W'}</span>
          </button>

          {/* Desktop Fit Selector */}
          <div className="hidden lg:flex items-center bg-zinc-950/80 p-1 rounded-xl border border-zinc-800/80">
            {(['height', 'width', 'original'] as FitMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setFitMode(mode);
                  setZoom(1.0);
                }}
                className={`px-2 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  fitMode === mode ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {mode === 'height' ? 'Fit H' : mode === 'width' ? 'Fit W' : '100%'}
              </button>
            ))}
          </div>

          {/* Desktop Zoom */}
          <div className="hidden xl:flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-xl px-1.5 py-1">
            <button
              type="button"
              onClick={() => setZoomWithAnchor(zoom - 0.15)}
              title="Perkecil (-)"
              className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-xs font-mono text-zinc-300 w-11 text-center tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoomWithAnchor(zoom + 0.15)}
              title="Perbesar (+)"
              className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          {/* Google Cam Visual Auto-Translate Trigger */}
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setTranslateMenuOpen((o) => !o);
            }}
            title="Auto Translate Komik (Seperti Google Cam) [L]"
            aria-label="Auto Translate Komik"
            className={`relative min-h-[38px] min-w-[38px] px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              translateMenuOpen || autoTranslate
                ? 'bg-indigo-600 border-indigo-500 text-white'
                : hasTranslatedActive && showTranslateOverlay
                  ? 'bg-[#D96B27]/20 border-[#D96B27]/60 text-[#F7B27A]'
                  : 'bg-zinc-900 border-zinc-800 hover:border-zinc-700 text-zinc-300 hover:text-white'
            }`}
          >
            {isTranslatingActive ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Languages className="w-4 h-4" />
            )}
            <span className="hidden lg:inline">
              {autoTranslate ? `Auto · ${currentTranslateLang.code.toUpperCase()}` : 'Terjemah'}
            </span>
            {autoTranslate && !isTranslatingActive && (
              <span className="lg:hidden absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </button>

          {/* Display Settings Trigger (All screen sizes for brightness, warmth & auto-scroll) */}
          <button
            type="button"
            onClick={() => {
              setTranslateMenuOpen(false);
              setSettingsOpen((o) => !o);
            }}
            title="Pengaturan Layar, Kecerahan & Auto-Scroll"
            aria-label="Pengaturan Layar"
            className={`min-h-[38px] min-w-[38px] p-2 rounded-xl border transition-colors flex items-center justify-center cursor-pointer ${
              settingsOpen
                ? 'bg-indigo-600 border-indigo-500 text-white'
                : 'bg-zinc-900 border-zinc-800 hover:border-zinc-700 text-zinc-300 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          {/* Desktop Help & Fullscreen */}
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            title="Pintasan Keyboard (?)"
            className="hidden xl:flex p-2 rounded-xl hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <HelpCircle className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title="Layar Penuh (F)"
            className="hidden xl:flex p-2 rounded-xl hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <Maximize className="w-5 h-5" />
          </button>
        </div>
        </header>
      </div>

      {/* GOOGLE CAM AUTO TRANSLATE POPOVER */}
      {translateMenuOpen && (
        <div className="fixed right-2.5 sm:right-5 top-[calc(max(0.5rem,env(safe-area-inset-top))+64px)] z-40 w-[min(21rem,calc(100vw-1.25rem))] max-h-[calc(100dvh-110px)] overflow-y-auto bg-[#16161B]/92 backdrop-blur-2xl border border-white/14 rounded-2xl p-4 shadow-2xl space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-400" />
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Terjemah Komik
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTranslateMenuOpen(false)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-zinc-950/85 border border-zinc-800/90">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-100">Auto Translate (Cam)</p>
              <p className="text-[11px] text-zinc-400 leading-snug">
                Otomatis terjemahkan balon dialog saat pindah halaman
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoTranslate}
              onClick={toggleAutoTranslate}
              className={`min-h-[32px] px-3 rounded-full text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
                autoTranslate
                  ? 'bg-indigo-600 text-white'
                  : 'bg-zinc-800 text-zinc-300 hover:text-white'
              }`}
            >
              {autoTranslate ? 'ON' : 'OFF'}
            </button>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1.5">Mode Pemindaian</label>
            <div className="grid grid-cols-2 gap-1.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
              <button
                type="button"
                onClick={() => setTranslateMode('fast')}
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  translateMode === 'fast'
                    ? 'bg-indigo-600 text-white font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Cepat (Instan)
              </button>
              <button
                type="button"
                onClick={() => setTranslateMode('accurate')}
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  translateMode === 'accurate'
                    ? 'bg-indigo-600 text-white font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Akurat (Detail)
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1.5">Bahasa Tujuan</label>
            <div className="grid grid-cols-2 gap-1.5">
              {TRANSLATE_LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => setTranslateLangCode(lang.code)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-medium border text-left transition-colors cursor-pointer ${
                    translateLangCode === lang.code
                      ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200 font-semibold'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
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
              disabled={isTranslatingActive}
              onClick={() => {
                activeTranslateIndices.forEach((idx) => {
                  void translateSinglePage(idx, translateLangCode, true);
                });
              }}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-[#D96B27] hover:bg-[#ea7c38] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isTranslatingActive ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{hasTranslatedActive ? 'Pindai Ulang' : 'Terjemah Hal Ini'}</span>
            </button>

            <button
              type="button"
              disabled={!hasTranslatedActive}
              onClick={() => setShowTranslateOverlay((v) => !v)}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {showTranslateOverlay ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Lihat Asli</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Lihat Hasil</span>
                </>
              )}
            </button>
          </div>

          {hasTranslatedActive && (
            <div className="pt-2 border-t border-zinc-800/80 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Teks Terdeteksi ({activeTranslatedCount})</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                  Tersimpan offline
                </span>
              </div>
              {activeTranslatedCount === 0 ? (
                <p className="text-xs text-zinc-500 italic">
                  Tidak ada teks dialog pada halaman ini.
                </p>
              ) : (
                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {activeTranslateIndices.flatMap((idx) =>
                    (translationCache[`${idx}:${translateLangCode}`] || []).map((reg, i) => (
                      <div
                        key={`${idx}-${i}`}
                        className="p-2 rounded-xl bg-zinc-950/90 border border-zinc-800/70 text-[11px] space-y-0.5"
                      >
                        <p className="text-[10px] text-zinc-500 truncate">{reg.original}</p>
                        <p className="text-zinc-100 font-medium leading-snug">{reg.translated}</p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MOBILE & TABLET DISPLAY SETTINGS POPOVER */}
      {settingsOpen && (
        <div className="fixed right-2.5 sm:right-5 top-[calc(max(0.5rem,env(safe-area-inset-top))+64px)] z-40 w-72 max-w-[calc(100vw-1.25rem)] max-h-[calc(100dvh-110px)] overflow-y-auto bg-[#16161B]/92 backdrop-blur-2xl border border-white/14 rounded-2xl p-4 shadow-2xl space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Pengaturan Layar
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1.5">Penyesuaian Ukuran (Fit)</label>
            <div className="grid grid-cols-3 gap-1.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
              {(['height', 'width', 'original'] as FitMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setFitMode(mode);
                    setZoom(1.0);
                    setSettingsOpen(false);
                  }}
                  className={`min-h-[36px] rounded-lg text-xs font-medium cursor-pointer ${
                    fitMode === mode ? 'bg-zinc-800 text-white' : 'text-zinc-400'
                  }`}
                >
                  {mode === 'height' ? 'Tinggi' : mode === 'width' ? 'Lebar' : '100%'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1.5">Perbesaran (Zoom)</label>
            <div className="flex items-center justify-between bg-zinc-950 border border-zinc-800 rounded-xl p-1.5">
              <button
                type="button"
                onClick={() => setZoomWithAnchor(zoom - 0.15)}
                className="min-h-[36px] min-w-[40px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono text-zinc-200 tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoomWithAnchor(zoom + 0.15)}
                className="min-h-[36px] min-w-[40px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoomWithAnchor(1.0)}
                className="min-h-[36px] px-2.5 rounded-lg bg-zinc-800/70 hover:bg-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-800/80">
            <button
              type="button"
              onClick={() => {
                onToggleReduceColor();
                onToast(
                  `Mode Hitam Putih (Reduce Color): ${!reduceColor ? 'Aktif' : 'Nonaktif'}`,
                  'info'
                );
              }}
              aria-pressed={reduceColor}
              className={`col-span-2 min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 border cursor-pointer ${
                reduceColor
                  ? 'bg-zinc-100 border-zinc-200 text-zinc-950 font-semibold'
                  : 'bg-zinc-800/90 border-transparent text-zinc-300'
              }`}
            >
              <Contrast className="w-3.5 h-3.5" />
              <span>Mode Hitam Putih: {reduceColor ? 'ON' : 'OFF'}</span>
            </button>

            {/* Webtoon Auto-Scroll Section */}
            <button
              type="button"
              onClick={() => {
                if (viewMode !== 'webtoon') {
                  stopPeelAnimation();
                  setViewMode('webtoon');
                  setAutoScrollActive(true);
                  onToast('Mode Webtoon & Auto-Scroll diaktifkan.', 'info');
                } else {
                  setAutoScrollActive((v) => !v);
                }
              }}
              className={`col-span-2 min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 border cursor-pointer ${
                autoScrollActive && viewMode === 'webtoon'
                  ? 'bg-[#D96B27] border-[#D96B27] text-white font-semibold'
                  : 'bg-zinc-800/90 border-transparent text-zinc-300'
              }`}
            >
              {autoScrollActive && viewMode === 'webtoon' ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>
                Auto-Scroll Webtoon: {autoScrollActive && viewMode === 'webtoon' ? `Jalan (${autoScrollSpeed}x)` : 'Mulai'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = direction === 'ltr' ? 'rtl' : 'ltr';
                setDirection(next);
                onToast(
                  `Arah baca diubah ke ${next === 'rtl' ? 'Manga (Kanan ke Kiri)' : 'Barat (Kiri ke Kanan)'}`,
                  'info'
                );
              }}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-zinc-800/90 text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {direction === 'rtl' ? (
                <ArrowLeft className="w-3.5 h-3.5 text-indigo-400" />
              ) : (
                <ArrowRight className="w-3.5 h-3.5 text-indigo-400" />
              )}
              <span>Arah: {direction.toUpperCase()}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPeelEnabled((p) => {
                  if (p) stopPeelAnimation();
                  onToast(`Efek kelupas halaman 3D: ${!p ? 'Aktif' : 'Nonaktif'}`, 'info');
                  return !p;
                });
              }}
              className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 border cursor-pointer ${
                peelEnabled
                  ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-300'
                  : 'bg-zinc-800/90 border-transparent text-zinc-300'
              }`}
            >
              <StickyNote className="w-3.5 h-3.5" />
              <span>Peel: {peelEnabled ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCoverOffset((c) => !c)}
              className={`min-h-[40px] px-3 py-2 rounded-xl bg-zinc-800/90 text-xs font-medium flex items-center justify-center gap-1.5 border cursor-pointer ${
                coverOffset ? 'border-indigo-500 text-indigo-300' : 'border-transparent text-zinc-300'
              }`}
            >
              <Book className="w-3.5 h-3.5" />
              <span>Sampul: {coverOffset ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                toggleFullscreen();
              }}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-zinc-800/90 text-zinc-300 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Maximize className="w-3.5 h-3.5" />
              <span>Layar Penuh</span>
            </button>
          </div>

          {/* Eye Comfort Controls */}
          <div className="pt-3 border-t border-zinc-800/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-zinc-300 flex items-center gap-1.5">
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                Kenyamanan Mata
              </span>
              {(comfort.brightness !== 100 || comfort.warmth !== 0) && (
                <button
                  type="button"
                  onClick={onResetComfort}
                  className="text-[11px] text-indigo-400 hover:underline cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
            <div>
              <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                <span>Kecerahan Layar</span>
                <span className="font-mono tabular-nums">{comfort.brightness}%</span>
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
              <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                <span>Filter Hangat (Anti Cahaya Biru)</span>
                <span className="font-mono tabular-nums">{comfort.warmth}%</span>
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
            {wakeLockSupported && (
              <div className="pt-2.5 border-t border-zinc-800/70 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-300">Layar Tetap Menyala</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={keepAwake}
                  onClick={toggleKeepAwake}
                  className={`min-h-[30px] px-2.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                    keepAwake
                      ? 'bg-[#D96B27] text-white'
                      : 'bg-zinc-800/90 text-zinc-400 border border-white/10'
                  }`}
                >
                  {keepAwake ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MAIN WORKSPACE */}
      <div className="flex-1 flex h-full w-full overflow-hidden relative">
        {/* Mobile Sidebar Backdrop */}
        {sidebarOpen && (
          <div
            className="md:hidden fixed inset-0 z-25 bg-black/55 backdrop-blur-xs"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* THUMBNAIL & BOOKMARKS SIDEBAR */}
        <aside
          className={`fixed inset-y-0 left-0 md:static w-64 bg-[#121215]/96 backdrop-blur-md border-r border-zinc-800/80 flex flex-col z-35 md:z-20 transition-all duration-300 pt-[calc(max(0.5rem,env(safe-area-inset-top))+54px)] pb-[calc(max(0.625rem,env(safe-area-inset-bottom))+64px)] shrink-0 ${
            sidebarOpen ? 'translate-x-0 md:ml-0' : '-translate-x-full md:translate-x-0 md:-ml-64'
          }`}
        >
          <div className="px-3 py-2.5 border-b border-zinc-800/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 bg-zinc-950 p-0.5 rounded-lg border border-zinc-800 flex-1">
              <button
                type="button"
                onClick={() => setSidebarTab('pages')}
                className={`flex-1 py-1 px-2 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                  sidebarTab === 'pages' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Halaman ({pages.length})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('bookmarks')}
                className={`flex-1 py-1 px-2 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                  sidebarTab === 'bookmarks'
                    ? 'bg-[#D96B27] text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Bookmark ({bookmarks.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="md:hidden p-1 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {sidebarTab === 'pages' ? (
            <div
              className="flex-1 overflow-y-auto p-3 grid grid-cols-2 gap-2.5 content-start"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              {pages.map((page, idx) => {
                const isActive = visibleIndices.includes(idx);
                const isBookmarked = bookmarks.some((b) => b.index === idx);
                return (
                  <button
                    key={page.name + idx}
                    type="button"
                    onClick={() => {
                      goToPage(idx);
                      if (isMobileViewport() && sidebarOpen) setSidebarOpen(false);
                    }}
                    className={`group relative rounded-xl overflow-hidden border-2 bg-zinc-950 aspect-[2/3] flex flex-col items-center justify-center focus:outline-none transition-all cursor-pointer ${
                      isActive ? 'bg-indigo-600/20 border-indigo-500' : 'border-transparent'
                    }`}
                  >
                    <img
                      src={page.url}
                      loading="lazy"
                      alt={`Halaman ${idx + 1}`}
                      className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-200 ${
                        reduceColor ? 'grayscale contrast-105' : ''
                      }`}
                    />
                    {isBookmarked && (
                      <span className="absolute top-1 right-1 p-1 rounded-md bg-[#D96B27] text-white shadow">
                        <Bookmark className="w-3 h-3 fill-current" />
                      </span>
                    )}
                    <span className="absolute bottom-1 right-1 bg-black/75 backdrop-blur-sm text-[10px] font-mono px-1.5 py-0.5 rounded text-zinc-200 tabular-nums">
                      {idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5" style={{ WebkitOverflowScrolling: 'touch' }}>
              <button
                type="button"
                onClick={() => void toggleCurrentBookmark()}
                className={`w-full min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  activeBookmark
                    ? 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                    : 'bg-[#D96B27] text-white hover:bg-[#C25B1C]'
                }`}
              >
                {activeBookmark ? (
                  <BookmarkCheck className="w-4 h-4 text-[#D96B27]" />
                ) : (
                  <Bookmark className="w-4 h-4" />
                )}
                <span>
                  {activeBookmark
                    ? `Hapus Bookmark Hal. ${currentIndex + 1}`
                    : `Tandai Halaman ${currentIndex + 1}`}
                </span>
              </button>

              {bookmarks.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-6 px-2 leading-relaxed">
                  Belum ada halaman ditandai. Ketuk ikon pita di bilah bawah atau tombol di atas.
                </p>
              ) : (
                bookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className={`p-2.5 rounded-xl border transition-colors ${
                      bm.index === currentIndex
                        ? 'bg-[#D96B27]/12 border-[#D96B27]/50'
                        : 'bg-zinc-950/80 border-zinc-800/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          goToPage(bm.index);
                          if (isMobileViewport() && sidebarOpen) setSidebarOpen(false);
                        }}
                        className="text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <p className="text-xs font-bold text-zinc-100 truncate hover:text-[#D96B27]">
                          {bm.label}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBookmarkById(bm.id)}
                        title="Hapus bookmark"
                        className="p-1 rounded-lg text-zinc-500 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {editingBookmarkNote === bm.id ? (
                      <div className="mt-2 space-y-1.5">
                        <input
                          type="text"
                          autoFocus
                          value={bookmarkNoteDraft}
                          onChange={(e) => setBookmarkNoteDraft(e.target.value)}
                          placeholder="Tulis catatan halaman..."
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSaveBookmarkNote(bm, bookmarkNoteDraft);
                            if (e.key === 'Escape') setEditingBookmarkNote(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-[#D96B27]"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingBookmarkNote(null)}
                            className="px-2 py-1 rounded text-[10px] text-zinc-400 hover:text-white cursor-pointer"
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
                          setEditingBookmarkNote(bm.id);
                          setBookmarkNoteDraft(bm.note || '');
                        }}
                        className="mt-1.5 text-left w-full text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                      >
                        {bm.note ? `“${bm.note}”` : '+ Tambah catatan'}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </aside>

        {/* COMIC VIEWPORT CANVAS */}
        <main
          ref={viewerRef}
          id="viewer-container"
          onScroll={handleViewerScroll}
          className={`flex-1 h-full w-full overflow-auto flex justify-center relative bg-[#09090b] focus:outline-none ${
            viewMode === 'webtoon'
              ? 'items-start reader-touch-webtoon'
              : 'items-center reader-touch-locked'
          } ${zoom > 1.01 ? 'zoomed' : ''}`}
          tabIndex={0}
        >
          {/* Single / Double Stage */}
          {viewMode !== 'webtoon' && (
            <div
              ref={pageStageRef}
              id="page-stage"
              style={{
                ...stageStyle,
                visibility: stageHiddenForPeel ? 'hidden' : 'visible',
                filter: `brightness(${comfort.brightness}%)`,
              }}
              className={`min-h-full min-w-full flex items-center justify-center p-0 transition-transform duration-150 origin-center ${
                orderedIndices.length > 1 ? 'gap-0.5 sm:gap-1' : ''
              } ${scaled ? 'scaled' : ''}`}
            >
              {orderedIndices.map((pageIdx, posIdx) => {
                const spineShadow =
                  orderedIndices.length > 1
                    ? posIdx === 0
                      ? 'shadow-[-8px_0_24px_rgba(0,0,0,0.65)] border-r border-black/60'
                      : 'shadow-[8px_0_24px_rgba(0,0,0,0.65)] border-l border-black/60'
                    : 'shadow-2xl';
                return (
                  <div
                    key={pageIdx}
                    className={`relative inline-flex items-center justify-center ${getWrapperFitClasses()}`}
                  >
                    <img
                      src={pages[pageIdx]?.url}
                      alt={`Halaman ${pageIdx + 1}`}
                      className={`${getFitClasses()} ${spineShadow} rounded-sm bg-zinc-900 ${
                        reduceColor ? 'grayscale contrast-105' : ''
                      }`}
                    />
                    {renderTranslationOverlays(pageIdx)}
                  </div>
                );
              })}
            </div>
          )}

          {/* Webtoon Stage */}
          {viewMode === 'webtoon' && (
            <div
              ref={webtoonStageRef}
              id="webtoon-stage"
              style={{
                ...webtoonStyle,
                transformOrigin: 'top center',
                filter: `brightness(${comfort.brightness}%)`,
              }}
              className="w-full max-w-3xl mx-auto flex flex-col items-center pt-[calc(max(0.5rem,env(safe-area-inset-top))+58px)] pb-[calc(max(0.625rem,env(safe-area-inset-bottom))+72px)] px-1.5 sm:px-2 gap-1"
            >
              {pages.map((page, idx) => (
                <div key={page.name + idx} className="relative w-full">
                  <img
                    src={page.url}
                    loading="lazy"
                    alt={`Halaman ${idx + 1}`}
                    data-index={idx}
                    className={`webtoon-page w-full h-auto block shadow-2xl ${
                      reduceColor ? 'grayscale contrast-105' : ''
                    }`}
                  />
                  {renderTranslationOverlays(idx)}
                </div>
              ))}
            </div>
          )}

          {/* Interactive 3D Page Peel Canvas */}
          <canvas
            ref={peelCanvasRef}
            id="peel-canvas"
            style={{
              filter: `${reduceColor ? 'grayscale(100%) contrast(1.05) ' : ''}brightness(${comfort.brightness}%)`,
            }}
            className={peelCanvasVisible ? '' : 'hidden'}
          />

          {/* Warm Blue-Light Eye Comfort Filter Overlay */}
          {comfort.warmth > 0 && (
            <div
              className="fixed inset-0 z-[26] pointer-events-none"
              style={{
                backgroundColor: `rgba(255, 148, 40, ${(comfort.warmth / 100) * 0.65})`,
                mixBlendMode: 'multiply',
              }}
            />
          )}

          {/* Active Translation Scanning Pill */}
          {isTranslatingActive && (
            <div className="fixed top-[calc(max(0.5rem,env(safe-area-inset-top))+68px)] left-1/2 -translate-x-1/2 z-28 px-3.5 py-1.5 rounded-full bg-[#16161B]/88 border border-indigo-500/45 text-zinc-100 text-xs font-medium shadow-xl backdrop-blur-md flex items-center gap-2 pointer-events-none max-w-[calc(100vw-2rem)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400 shrink-0" />
              <span className="truncate">
                Memindai & menerjemahkan ke {currentTranslateLang.label}...
              </span>
            </div>
          )}

          {/* Selected Bubble Original vs Translated Inspector */}
          {selectedRegion && (
            <div className="fixed bottom-[calc(max(0.625rem,env(safe-area-inset-bottom))+70px)] left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md z-35 bg-[#121215]/96 backdrop-blur-xl border border-zinc-700 rounded-2xl p-3.5 shadow-2xl">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-600/25 text-indigo-300">
                      {selectedRegion.region.kind === 'sfx'
                        ? 'Efek Suara'
                        : selectedRegion.region.kind === 'narration'
                          ? 'Narasi'
                          : 'Dialog'}
                    </span>
                    <span className="text-[10px] text-zinc-500 truncate">
                      Asli: {selectedRegion.region.original}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-100 font-medium leading-snug select-text">
                    {selectedRegion.region.translated}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRegion(null)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Floating Webtoon Auto-Scroll Control Pill */}
          {viewMode === 'webtoon' && !selectedRegion && (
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

          {/* Auto-fading Zoom FAB */}
          <div
            className={`fixed right-3 bottom-[calc(76px+env(safe-area-inset-bottom,0px))] z-35 flex bg-zinc-900/90 border border-white/10 rounded-full text-white transition-opacity duration-300 ${
              showZoomFab ? 'opacity-100 visible' : 'opacity-0 invisible pointer-events-none'
            }`}
          >
            <button
              type="button"
              onClick={() => setZoomWithAnchor(zoom / 1.4)}
              aria-label="Perkecil"
              className="min-w-[44px] h-[44px] text-lg flex items-center justify-center"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => setZoomWithAnchor(1)}
              aria-label="Reset 100%"
              className="min-w-[52px] h-[44px] text-xs font-mono flex items-center justify-center tabular-nums"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoomWithAnchor(zoom * 1.4)}
              aria-label="Perbesar"
              className="min-w-[44px] h-[44px] text-lg flex items-center justify-center"
            >
              +
            </button>
          </div>

          {/* Interactive Left / Center / Right Navigation Zones */}
          <div
            className={`reader-touch-locked fixed inset-0 z-10 flex pointer-events-none ${
              viewMode === 'webtoon' || zoom > 1.01 ? 'hidden' : ''
            }`}
          >
            <div
              ref={zoneLeftRef}
              className="reader-touch-locked w-[28%] sm:w-1/4 h-full pointer-events-auto cursor-grab active:cursor-grabbing group flex items-center justify-start pl-2 sm:pl-4"
            >
              <div className="p-2.5 sm:p-3 rounded-full bg-black/50 text-white/70 opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm border border-white/10">
                <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
            </div>
            <div
              ref={zoneCenterRef}
              className="reader-touch-locked w-[44%] sm:w-2/4 h-full pointer-events-auto cursor-pointer"
            />
            <div
              ref={zoneRightRef}
              className="reader-touch-locked w-[28%] sm:w-1/4 h-full pointer-events-auto cursor-grab active:cursor-grabbing group flex items-center justify-end pr-2 sm:pr-4"
            >
              <div className="p-2.5 sm:p-3 rounded-full bg-black/50 text-white/70 opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm border border-white/10">
                <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* NEXT VOLUME FLOATING PILL (Last Page) */}
      {nextBook && onOpenNextBook && !nextBannerDismissed && currentIndex >= pages.length - 1 && (
        <div
          className={`fixed inset-x-3 z-30 flex justify-center pointer-events-none transition-all duration-300 ${
            toolbarsVisible
              ? 'bottom-[calc(max(0.625rem,env(safe-area-inset-bottom))+4.5rem)]'
              : 'bottom-[max(1rem,env(safe-area-inset-bottom))]'
          }`}
        >
          <div className="pointer-events-auto liquid-sheen max-w-sm rounded-full bg-[#16161B]/86 backdrop-blur-2xl border border-white/16 shadow-[0_12px_32px_rgba(0,0,0,0.46),inset_0_1px_0_rgba(255,255,255,0.14)] pl-3.5 pr-1.5 py-1.5 flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenNextBook}
              className="flex items-center gap-2 text-xs font-semibold text-zinc-100 hover:text-white cursor-pointer min-w-0"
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
              className="w-6 h-6 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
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
        <footer className="pointer-events-auto liquid-sheen w-full max-w-3xl rounded-full bg-[#16161B]/78 backdrop-blur-2xl border border-white/14 shadow-[0_14px_40px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.14)] px-2.5 sm:px-4 py-1.5 flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            disabled={currentIndex <= 0}
            onClick={() => prevPage(true)}
            className="min-h-[38px] min-w-[38px] p-2 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-zinc-100 transition-all disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer"
            title="Halaman Sebelumnya"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="flex-1 flex items-center gap-2 sm:gap-3 min-w-0">
            {jumpOpen ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = parseInt(jumpDraft, 10);
                  if (!Number.isNaN(parsed) && pages.length > 0) {
                    const target = Math.max(0, Math.min(pages.length - 1, parsed - 1));
                    if (target !== currentIndex) {
                      goToPage(target, true);
                    }
                  }
                  jumpCancelRef.current = false;
                  setJumpOpen(false);
                }}
                className="flex items-center gap-1 shrink-0"
              >
                <input
                  type="number"
                  inputMode="numeric"
                  enterKeyHint="go"
                  min={1}
                  max={Math.max(1, pages.length)}
                  value={jumpDraft}
                  onChange={(e) => setJumpDraft(e.target.value)}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={() => {
                    if (!jumpCancelRef.current) {
                      const parsed = parseInt(jumpDraft, 10);
                      if (!Number.isNaN(parsed) && pages.length > 0) {
                        const target = Math.max(0, Math.min(pages.length - 1, parsed - 1));
                        if (target !== currentIndex) {
                          goToPage(target, true);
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
                  aria-label="Lompat ke halaman"
                  className="w-12 h-7 px-1.5 rounded-lg bg-white/15 border border-white/25 text-center text-xs font-mono font-semibold text-white outline-none focus:border-[#D96B27] tabular-nums"
                />
                <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                  /{pages.length}
                </span>
                <button
                  type="submit"
                  onMouseDown={(e) => e.preventDefault()}
                  aria-label="Lompat ke halaman ini"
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
                  setJumpDraft(String(currentIndex + 1));
                  setJumpOpen(true);
                }}
                title="Ketuk untuk lompat ke halaman"
                className="text-xs sm:text-sm font-mono font-semibold text-zinc-100 hover:text-white active:scale-95 whitespace-nowrap min-w-[58px] sm:min-w-[78px] px-1.5 py-1 rounded-full hover:bg-white/10 transition-all text-center tabular-nums cursor-pointer"
              >
                {indicatorText}
              </button>
            )}
            <input
              type="range"
              min={0}
              max={Math.max(0, pages.length - 1)}
              value={currentIndex}
              onChange={(e) => goToPage(Number(e.target.value), false)}
              className="comic-scrubber flex-1 min-w-0"
            />
          </div>

          <button
            type="button"
            onClick={() => void toggleCurrentBookmark()}
            aria-label="Tandai Halaman (B)"
            title={activeBookmark ? 'Hapus Bookmark Halaman Ini (B)' : 'Tandai Halaman Ini ke Bookmark (B)'}
            className={`min-h-[38px] min-w-[38px] p-2 rounded-full transition-all active:scale-95 flex items-center justify-center shrink-0 cursor-pointer ${
              activeBookmark
                ? 'bg-[#D96B27] text-white shadow-sm'
                : 'bg-white/10 hover:bg-white/20 text-zinc-100'
            }`}
          >
            {activeBookmark ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
          </button>

          <button
            type="button"
            disabled={currentIndex >= pages.length - 1}
            onClick={() => nextPage(true)}
            className="min-h-[38px] min-w-[38px] p-2 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-zinc-100 transition-all disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer"
            title="Halaman Berikutnya"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </footer>
      </div>

      {/* SHORTCUTS MODAL */}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="bg-[#121215] border border-zinc-800 rounded-3xl max-w-md w-full p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                <Keyboard className="w-5 h-5 text-indigo-400" />
                Pintasan Keyboard
              </h3>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="p-1.5 rounded-xl hover:bg-zinc-800 text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2.5 text-sm">
              {[
                ['Halaman Berikutnya / Sebelumnya', '← / → atau Spasi'],
                ['Mode Single / Spread / Webtoon', '1 / 2 / 3'],
                ['Arah Manga (RTL) / Barat (LTR)', 'M'],
                ['Aktif/Nonaktifkan Efek Page Peel', 'P'],
                ['Mode Hitam Putih (Reduce Color)', 'G'],
                ['Auto Translate Komik (Cam)', 'L'],
                ['Tandai Halaman (Bookmark)', 'B'],
                ['Tampilkan/Sembunyikan Sidebar', 'T'],
                ['Layar Penuh', 'F'],
                ['Perbesar / Perkecil / Reset', '+ / - / 0'],
              ].map(([label, keys]) => (
                <div
                  key={label}
                  className="flex justify-between py-1.5 border-b border-zinc-800/60 last:border-b-0"
                >
                  <span className="text-zinc-400">{label}</span>
                  <span className="font-mono text-xs bg-zinc-800 px-2 py-1 rounded text-zinc-200">
                    {keys}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
