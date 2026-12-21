import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  BookPlus,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Contrast,
  DatabaseBackup,
  Folder,
  FolderOpen,
  FolderPlus,
  Heart,
  ImagePlus,
  LayoutGrid,
  Link2,
  MoreVertical,
  Palette,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppearanceSettings,
  ComicRecord,
  GridDensity,
  LibraryFilter,
  LibrarySort,
  WallpaperPreset,
} from '../types/comic';
import type { BackupRestoreResult } from '../services/backupService';
import { inferSeriesName } from '../services/backupService';
import { PWAInstallButton } from './PWAInstallButton';
import { AppearanceModal } from './AppearanceModal';
import { BackupModal } from './BackupModal';
import { TrashModal } from './TrashModal';

interface LibraryViewProps {
  items: ComicRecord[];
  filter: LibraryFilter;
  search: string;
  appearance: AppearanceSettings;
  readingStreak?: number;
  onFilterChange: (filter: LibraryFilter) => void;
  onSearchChange: (search: string) => void;
  onAddFiles: (files: FileList) => void;
  onOpenComic: (id: string) => void;
  onUpdateBookMeta: (
    id: string,
    newTitle: string,
    newSeries: string,
    customCoverThumb?: string | null
  ) => Promise<void>;
  onUpdateBookCover?: (id: string, coverThumb: string | null) => Promise<void>;
  onSetSeries: (ids: string[], series: string) => Promise<void>;
  onSetProgress: (ids: string[], mode: 'finished' | 'reset') => Promise<void>;
  onMoveToTrash: (ids: string[]) => Promise<void>;
  onRestoreFromTrash: (ids: string[]) => Promise<void>;
  onDeletePermanently: (ids: string[]) => Promise<void>;
  onToggleFavorite: (id: string) => Promise<void>;
  onSetFavorites: (ids: string[], isFavorite: boolean) => Promise<void>;
  onLoadSample: () => void;
  onSelectWallpaperPreset: (preset: WallpaperPreset) => void;
  onUploadWallpaper: (dataUrl: string) => void;
  onClearCustomWallpaper: () => void;
  onChangeWallpaperDim: (dim: number) => void;
  onToggleReduceColor: () => void;
  onResetAppearance: () => void;
  onBackupRestored: (result: BackupRestoreResult) => Promise<void>;
  onToast: (message: string, type?: 'info' | 'error') => void;
}

type ActiveNav = 'library' | 'favorites' | 'series';

interface SeriesFolderGroup {
  type: 'series';
  name: string;
  items: ComicRecord[];
  updatedAt: number;
}

type ShelfEntry = SeriesFolderGroup | { type: 'book'; item: ComicRecord };

function formatRelativeDate(ts: number): string {
  if (!ts) return 'Baru saja';
  const diffMins = Math.floor((Date.now() - ts) / 60000);
  if (diffMins < 1) return 'Baru saja';
  if (diffMins < 60) return `${diffMins} mnt lalu`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours} jam lalu`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} hr lalu`;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  items,
  filter,
  search,
  appearance,
  readingStreak = 0,
  onFilterChange,
  onSearchChange,
  onAddFiles,
  onOpenComic,
  onUpdateBookMeta,
  onSetSeries,
  onSetProgress,
  onMoveToTrash,
  onRestoreFromTrash,
  onDeletePermanently,
  onToggleFavorite,
  onSetFavorites,
  onLoadSample,
  onSelectWallpaperPreset,
  onUploadWallpaper,
  onClearCustomWallpaper,
  onChangeWallpaperDim,
  onToggleReduceColor,
  onResetAppearance,
  onBackupRestored,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const optionsMenuRef = useRef<HTMLDivElement | null>(null);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const filterGroupRef = useRef<HTMLDivElement | null>(null);
  const filterBtnRefs = useRef<Record<LibraryFilter, HTMLButtonElement | null>>({
    all: null,
    reading: null,
    finished: null,
  });
  const dockNavRef = useRef<HTMLElement | null>(null);
  const dockBtnRefs = useRef<Record<ActiveNav, HTMLButtonElement | null>>({
    library: null,
    favorites: null,
    series: null,
  });
  const dragDepthRef = useRef(0);
  const popTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [editingItem, setEditingItem] = useState<ComicRecord | null>(null);
  const [editTitleText, setEditTitleText] = useState('');
  const [editSeriesText, setEditSeriesText] = useState('');
  const [editCoverPreview, setEditCoverPreview] = useState<string | null>(null);
  const [editCoverChanged, setEditCoverChanged] = useState(false);
  const [bulkSeriesOpen, setBulkSeriesOpen] = useState(false);
  const [bulkSeriesDraft, setBulkSeriesDraft] = useState('');
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [sortBy, setSortBy] = useState<LibrarySort>(() => {
    try {
      const saved = localStorage.getItem('sannbaca_sort_by');
      if (saved === 'title' || saved === 'progress' || saved === 'format' || saved === 'recent') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'recent';
  });
  const [gridDensity, setGridDensity] = useState<GridDensity>(() => {
    try {
      const saved = localStorage.getItem('sannbaca_grid_density');
      if (saved === 'compact' || saved === 'normal' || saved === 'large') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'normal';
  });
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [poppingHeartId, setPoppingHeartId] = useState<string | null>(null);
  const [activeNav, setActiveNav] = useState<ActiveNav>(() => {
    try {
      return localStorage.getItem('bacaansann_group_series') === 'true' ? 'series' : 'library';
    } catch {
      return 'library';
    }
  });
  const [activeSeriesName, setActiveSeriesName] = useState<string | null>(null);
  const [isDarkCustomWallpaper, setIsDarkCustomWallpaper] = useState(false);
  const [filterThumb, setFilterThumb] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });
  const [dockThumb, setDockThumb] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  useEffect(() => {
    if (!optionsMenuOpen) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (optionsMenuRef.current && !optionsMenuRef.current.contains(e.target as Node)) {
        setOptionsMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOptionsMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [optionsMenuOpen]);

  useEffect(() => {
    if (!sortMenuOpen) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSortMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [sortMenuOpen]);

  const handleChangeSort = (next: LibrarySort) => {
    setSortBy(next);
    try {
      localStorage.setItem('sannbaca_sort_by', next);
    } catch {
      // ignore
    }
  };

  const handleChangeGridDensity = (next: GridDensity) => {
    setGridDensity(next);
    try {
      localStorage.setItem('sannbaca_grid_density', next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const url = appearance.customWallpaperUrl;
    if (appearance.wallpaperPreset !== 'custom' || !url) {
      setIsDarkCustomWallpaper(false);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      try {
        const size = 32;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        let total = 0;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          total += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          count += 1;
        }
        const avgLum = count > 0 ? total / count : 200;
        setIsDarkCustomWallpaper(avgLum < 168);
      } catch {
        setIsDarkCustomWallpaper(false);
      }
    };
    img.onerror = () => {
      if (!cancelled) setIsDarkCustomWallpaper(false);
    };
    img.src = url;

    return () => {
      cancelled = true;
    };
  }, [appearance.customWallpaperUrl, appearance.wallpaperPreset]);

  useEffect(() => {
    return () => {
      if (popTimerRef.current !== null) {
        window.clearTimeout(popTimerRef.current);
      }
    };
  }, []);

  const groupBySeries = activeNav === 'series';

  const handleSelectNav = (nav: ActiveNav) => {
    setActiveNav(nav);
    if (nav !== 'series') {
      setActiveSeriesName(null);
    }
    try {
      localStorage.setItem('bacaansann_group_series', String(nav === 'series'));
    } catch {
      // ignore
    }
  };

  const handleHeartClick = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setPoppingHeartId(id);
    if (popTimerRef.current !== null) {
      window.clearTimeout(popTimerRef.current);
    }
    popTimerRef.current = window.setTimeout(() => {
      setPoppingHeartId((curr) => (curr === id ? null : curr));
    }, 360);
    void onToggleFavorite(id);
  };

  const activeItems = useMemo(
    () => items.filter((item) => !item.trashedAt),
    [items]
  );

  const favoriteItems = useMemo(
    () =>
      activeItems
        .filter((item) => Boolean(item.isFavorite))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
    [activeItems]
  );

  const trashedItems = useMemo(
    () =>
      items
        .filter((item) => Boolean(item.trashedAt))
        .sort((a, b) => (b.trashedAt || 0) - (a.trashedAt || 0)),
    [items]
  );

  const baseItemsForTab = activeNav === 'favorites' ? favoriteItems : activeItems;

  const readingItems = useMemo(
    () =>
      baseItemsForTab.filter(
        (item) => (item.lastPage || 0) > 0 && (item.lastPage || 0) < item.pageCount - 1
      ),
    [baseItemsForTab]
  );

  const finishedItems = useMemo(
    () =>
      baseItemsForTab.filter(
        (item) => item.pageCount > 1 && (item.lastPage || 0) >= item.pageCount - 1
      ),
    [baseItemsForTab]
  );

  // Collect all explicit series names for quick assignment
  const existingSeriesList = useMemo(() => {
    const names = new Set<string>();
    activeItems.forEach((it) => {
      const s = it.series?.trim();
      if (s) names.add(s);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [activeItems]);

  // Helper to resolve effective series name for grouping (explicit takes priority; inferred only when >=2 items share it)
  const inferredCounts = useMemo(() => {
    const map = new Map<string, number>();
    activeItems.forEach((it) => {
      if (it.series?.trim()) return;
      const guessed = inferSeriesName(it.title);
      if (guessed.length >= 3) {
        map.set(guessed.toLowerCase(), (map.get(guessed.toLowerCase()) || 0) + 1);
      }
    });
    return map;
  }, [activeItems]);

  const getEffectiveSeries = (item: ComicRecord): string | null => {
    const explicit = item.series?.trim();
    if (explicit) return explicit;
    const guessed = inferSeriesName(item.title);
    if (guessed.length >= 3 && (inferredCounts.get(guessed.toLowerCase()) || 0) >= 2) {
      return guessed;
    }
    return null;
  };

  // Return to root shelf if the opened series becomes empty (e.g. moved to trash)
  useEffect(() => {
    if (!activeSeriesName) return;
    const stillHasItems = activeItems.some(
      (item) => getEffectiveSeries(item) === activeSeriesName
    );
    if (!stillHasItems) {
      setActiveSeriesName(null);
    }
  }, [activeItems, activeSeriesName, inferredCounts]);

  let filtered = baseItemsForTab;
  if (filter === 'reading') filtered = readingItems;
  else if (filter === 'finished') filtered = finishedItems;

  if (search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter(
      (item) =>
        (item.title || '').toLowerCase().includes(q) ||
        (item.series || '').toLowerCase().includes(q)
    );
  }

  // Count distinct series across active items
  const seriesCount = useMemo(() => {
    const set = new Set<string>();
    activeItems.forEach((item) => {
      const s = getEffectiveSeries(item);
      if (s) set.add(s);
    });
    return set.size;
  }, [activeItems, inferredCounts]);

  // Most recently opened unfinished book for "Lanjutkan Baca" card
  const continueReadingItem = useMemo(() => {
    const candidates = activeItems
      .filter(
        (item) =>
          (item.pageCount || 0) > 1 &&
          (item.lastPage || 0) > 0 &&
          (item.lastPage || 0) < item.pageCount - 1
      )
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return candidates[0] || null;
  }, [activeItems]);

  const getBookProgressRatio = (item: ComicRecord): number => {
    const pageCount = Math.max(1, item.pageCount || 1);
    const lastPage = Math.min(pageCount - 1, Math.max(0, item.lastPage || 0));
    if (pageCount <= 1) return 0;
    return (lastPage + 1) / pageCount;
  };

  const compareBooks = (a: ComicRecord, b: ComicRecord): number => {
    if (sortBy === 'title') {
      return a.title.localeCompare(b.title, undefined, { numeric: true });
    }
    if (sortBy === 'progress') {
      const diff = getBookProgressRatio(b) - getBookProgressRatio(a);
      if (Math.abs(diff) > 0.0001) return diff;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    }
    if (sortBy === 'format') {
      const fa = (a.format || 'CBZ').toUpperCase();
      const fb = (b.format || 'CBZ').toUpperCase();
      const fmtDiff = fa.localeCompare(fb);
      if (fmtDiff !== 0) return fmtDiff;
      return a.title.localeCompare(b.title, undefined, { numeric: true });
    }
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  };

  // Build shelf entries when series grouping is active vs inside a series folder
  const shelfEntries: ShelfEntry[] = useMemo(() => {
    if (activeSeriesName) {
      return filtered
        .filter((item) => getEffectiveSeries(item) === activeSeriesName)
        .sort((a, b) =>
          sortBy === 'recent'
            ? a.title.localeCompare(b.title, undefined, { numeric: true })
            : compareBooks(a, b)
        )
        .map((item) => ({ type: 'book', item }));
    }

    if (!groupBySeries) {
      return [...filtered].sort(compareBooks).map((item) => ({ type: 'book', item }));
    }

    const groups = new Map<string, ComicRecord[]>();
    const standalone: ComicRecord[] = [];

    filtered.forEach((item) => {
      const s = getEffectiveSeries(item);
      if (s) {
        const arr = groups.get(s) || [];
        arr.push(item);
        groups.set(s, arr);
      } else {
        standalone.push(item);
      }
    });

    const entries: ShelfEntry[] = [];
    groups.forEach((groupItems, name) => {
      const sorted = [...groupItems].sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { numeric: true })
      );
      const maxUpdated = Math.max(...sorted.map((x) => x.updatedAt || 0));
      entries.push({ type: 'series', name, items: sorted, updatedAt: maxUpdated });
    });

    standalone.forEach((item) => entries.push({ type: 'book', item }));
    entries.sort((a, b) => {
      if (sortBy === 'title') {
        const na = a.type === 'series' ? a.name : a.item.title;
        const nb = b.type === 'series' ? b.name : b.item.title;
        return na.localeCompare(nb, undefined, { numeric: true });
      }
      if (sortBy === 'progress') {
        const pa =
          a.type === 'series'
            ? a.items.reduce((sum, it) => sum + getBookProgressRatio(it), 0) /
              Math.max(1, a.items.length)
            : getBookProgressRatio(a.item);
        const pb =
          b.type === 'series'
            ? b.items.reduce((sum, it) => sum + getBookProgressRatio(it), 0) /
              Math.max(1, b.items.length)
            : getBookProgressRatio(b.item);
        if (Math.abs(pb - pa) > 0.0001) return pb - pa;
      }
      if (sortBy === 'format') {
        const fa = (a.type === 'series' ? a.items[0]?.format : a.item.format || 'CBZ') || 'CBZ';
        const fb = (b.type === 'series' ? b.items[0]?.format : b.item.format || 'CBZ') || 'CBZ';
        const diff = fa.toUpperCase().localeCompare(fb.toUpperCase());
        if (diff !== 0) return diff;
      }
      const ta = a.type === 'series' ? a.updatedAt : a.item.updatedAt || 0;
      const tb = b.type === 'series' ? b.updatedAt : b.item.updatedAt || 0;
      return tb - ta;
    });
    return entries;
  }, [activeSeriesName, filtered, groupBySeries, inferredCounts, sortBy]);

  // All visible book IDs in the current view (for Select All)
  const visibleBookIds = useMemo(() => {
    const ids: string[] = [];
    shelfEntries.forEach((entry) => {
      if (entry.type === 'series') {
        entry.items.forEach((it) => ids.push(it.id));
      } else {
        ids.push(entry.item.id);
      }
    });
    return ids;
  }, [shelfEntries]);

  const activeSelectedIds = useMemo(() => {
    const activeIdSet = new Set(activeItems.map((it) => it.id));
    return Array.from(selectedIds).filter((id) => activeIdSet.has(id));
  }, [activeItems, selectedIds]);

  const allSelectedFavorited = useMemo(() => {
    if (activeSelectedIds.length === 0) return false;
    const itemMap = new Map(activeItems.map((it) => [it.id, it]));
    return activeSelectedIds.every((id) => Boolean(itemMap.get(id)?.isFavorite));
  }, [activeItems, activeSelectedIds]);

  useLayoutEffect(() => {
    const measureFilter = () => {
      const btn = filterBtnRefs.current[filter];
      if (!btn) return;
      setFilterThumb({ left: btn.offsetLeft, width: btn.offsetWidth, ready: true });
    };
    measureFilter();
    const container = filterGroupRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measureFilter);
    ro.observe(container);
    return () => ro.disconnect();
  }, [filter, baseItemsForTab.length, readingItems.length, finishedItems.length]);

  useLayoutEffect(() => {
    if (selectMode) return;
    const measureDock = () => {
      const btn = dockBtnRefs.current[activeNav];
      if (!btn) return;
      setDockThumb({ left: btn.offsetLeft, width: btn.offsetWidth, ready: true });
    };
    measureDock();
    const container = dockNavRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measureDock);
    ro.observe(container);
    return () => ro.disconnect();
  }, [activeNav, selectMode, favoriteItems.length, trashedItems.length]);

  const allVisibleSelected =
    visibleBookIds.length > 0 && visibleBookIds.every((id) => selectedIds.has(id));

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };

  useEffect(() => {
    return () => {
      clearLongPressTimer();
    };
  }, []);

  const enterSelectModeWithIds = (ids: string[]) => {
    if (ids.length === 0) return;
    setOptionsMenuOpen(false);
    setSelectMode(true);
    setSelectedIds(new Set(ids));
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(25);
      } catch {
        // ignore vibration unsupported errors
      }
    }
  };

  const makeLongPressHandlers = (ids: string[]) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (selectMode) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button')) return;

      longPressTriggeredRef.current = false;
      clearLongPressTimer();
      longPressStartRef.current = { x: e.clientX, y: e.clientY };

      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        longPressStartRef.current = null;
        longPressTriggeredRef.current = true;
        enterSelectModeWithIds(ids);
      }, 450);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const start = longPressStartRef.current;
      if (!start) return;
      const dx = Math.abs(e.clientX - start.x);
      const dy = Math.abs(e.clientY - start.y);
      if (dx > 10 || dy > 10) {
        clearLongPressTimer();
      }
    },
    onPointerUp: () => {
      clearLongPressTimer();
    },
    onPointerCancel: () => {
      clearLongPressTimer();
    },
    onPointerLeave: () => {
      clearLongPressTimer();
    },
    onContextMenu: (e: React.MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button')) return;
      e.preventDefault();
    },
  });

  const consumeLongPressClick = (): boolean => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return true;
    }
    return false;
  };

  const exitSelectMode = () => {
    clearLongPressTimer();
    longPressTriggeredRef.current = false;
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  // Android hardware / gesture back button handler (step back one level inside Library)
  const backStateRef = useRef({
    editingItem: null as ComicRecord | null,
    appearanceOpen: false,
    backupOpen: false,
    trashOpen: false,
    sortMenuOpen: false,
    optionsMenuOpen: false,
    searchOpen: false,
    bulkSeriesOpen: false,
    selectMode: false,
    activeSeriesName: null as string | null,
    activeNav: 'library' as ActiveNav,
  });
  backStateRef.current = {
    editingItem,
    appearanceOpen,
    backupOpen,
    trashOpen,
    sortMenuOpen,
    optionsMenuOpen,
    searchOpen,
    bulkSeriesOpen,
    selectMode,
    activeSeriesName,
    activeNav,
  };

  useEffect(() => {
    const handleHardwareBack = (e: Event) => {
      if (e.defaultPrevented) return;
      const st = backStateRef.current;
      if (st.editingItem) {
        e.preventDefault();
        setEditingItem(null);
      } else if (st.appearanceOpen) {
        e.preventDefault();
        setAppearanceOpen(false);
      } else if (st.backupOpen) {
        e.preventDefault();
        setBackupOpen(false);
      } else if (st.trashOpen) {
        e.preventDefault();
        setTrashOpen(false);
      } else if (st.sortMenuOpen) {
        e.preventDefault();
        setSortMenuOpen(false);
      } else if (st.optionsMenuOpen) {
        e.preventDefault();
        setOptionsMenuOpen(false);
      } else if (st.searchOpen) {
        e.preventDefault();
        setSearchOpen(false);
      } else if (st.bulkSeriesOpen) {
        e.preventDefault();
        setBulkSeriesOpen(false);
      } else if (st.selectMode) {
        e.preventDefault();
        exitSelectMode();
      } else if (st.activeSeriesName) {
        e.preventDefault();
        setActiveSeriesName(null);
      } else if (st.activeNav !== 'library') {
        e.preventDefault();
        handleSelectNav('library');
      }
    };

    window.addEventListener('sannbaca:back', handleHardwareBack);
    return () => window.removeEventListener('sannbaca:back', handleHardwareBack);
  }, []);

  const toggleSelectMode = () => {
    if (selectMode) {
      exitSelectMode();
    } else {
      setSelectMode(true);
      setSelectedIds(new Set());
    }
  };

  const toggleSelectBook = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectSeries = (groupItems: ComicRecord[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const everySelected = groupItems.every((it) => next.has(it.id));
      groupItems.forEach((it) => {
        if (everySelected) next.delete(it.id);
        else next.add(it.id);
      });
      return next;
    });
  };

  const handleToggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      if (allVisibleSelected) {
        const next = new Set(prev);
        visibleBookIds.forEach((id) => next.delete(id));
        return next;
      }
      const next = new Set(prev);
      visibleBookIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const handleBulkMoveToTrash = async () => {
    if (activeSelectedIds.length === 0) return;
    setBulkSeriesOpen(false);
    await onMoveToTrash(activeSelectedIds);
    exitSelectMode();
  };

  const handleBulkToggleFavorite = async () => {
    if (activeSelectedIds.length === 0) return;
    setBulkSeriesOpen(false);
    await onSetFavorites(activeSelectedIds, !allSelectedFavorited);
    exitSelectMode();
  };

  const allSelectedFinished = useMemo(() => {
    if (activeSelectedIds.length === 0) return false;
    const itemMap = new Map(activeItems.map((it) => [it.id, it]));
    return activeSelectedIds.every((id) => {
      const it = itemMap.get(id);
      return it && (it.pageCount || 1) > 1 && (it.lastPage || 0) >= it.pageCount - 1;
    });
  }, [activeItems, activeSelectedIds]);

  const handleBulkToggleProgress = async () => {
    if (activeSelectedIds.length === 0) return;
    setBulkSeriesOpen(false);
    await onSetProgress(activeSelectedIds, allSelectedFinished ? 'reset' : 'finished');
    exitSelectMode();
  };

  const handleBulkAssignSeries = async (seriesName: string) => {
    if (activeSelectedIds.length === 0) return;
    setBulkSeriesOpen(false);
    setBulkSeriesDraft('');
    await onSetSeries(activeSelectedIds, seriesName);
    exitSelectMode();
  };

  const handleOpenPicker = () => {
    fileInputRef.current?.click();
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDraggingOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingOver(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  const startEditBook = (item: ComicRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingItem(item);
    setEditTitleText(item.title);
    setEditSeriesText(item.series || '');
    setEditCoverPreview(item.coverThumb);
    setEditCoverChanged(false);
  };

  const handlePickCustomCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast('Pilih file gambar untuk sampul.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const targetW = 360;
          const ratio = img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 1.45;
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = Math.max(120, Math.round(targetW * ratio));
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setEditCoverPreview(canvas.toDataURL('image/jpeg', 0.82));
          setEditCoverChanged(true);
        } catch {
          onToast('Gagal memproses gambar sampul.', 'error');
        }
      };
      img.onerror = () => onToast('Gambar sampul tidak valid.', 'error');
      if (typeof reader.result === 'string') img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const commitEditBook = async () => {
    if (!editingItem) return;
    const trimmedTitle = editTitleText.trim();
    if (!trimmedTitle) return;
    await onUpdateBookMeta(
      editingItem.id,
      trimmedTitle,
      editSeriesText.trim(),
      editCoverChanged ? editCoverPreview : undefined
    );
    setEditingItem(null);
  };

  const isDarkTheme = appearance.wallpaperPreset === 'dark-slate';
  const isCustomWallpaper =
    appearance.wallpaperPreset === 'custom' && Boolean(appearance.customWallpaperUrl);
  const isDarkSurface = isDarkTheme || (isCustomWallpaper && isDarkCustomWallpaper);

  const wallpaperTextClass = isCustomWallpaper
    ? isDarkCustomWallpaper
      ? 'text-white'
      : 'text-[#111113]'
    : appearance.wallpaperPreset === 'ivory-paper'
      ? 'text-[#24211E]'
      : appearance.wallpaperPreset === 'crisp-white'
        ? 'text-[#18181B]'
        : appearance.wallpaperPreset === 'pastel-glass'
          ? 'text-[#1d1d1f]'
          : appearance.wallpaperPreset === 'dark-slate'
            ? 'text-[#F4F4F5]'
            : 'text-[#24211E]';

  const customPillClass = isDarkCustomWallpaper
    ? 'photos-glass-pill-custom-dark text-white'
    : 'photos-glass-pill-custom text-[#111113]';

  const customTextLegible = isCustomWallpaper
    ? isDarkCustomWallpaper
      ? 'text-legible-on-dark'
      : 'text-legible-on-light'
    : '';

  const pillSurfaceClass = isDarkTheme
    ? 'photos-glass-pill-dark text-zinc-100'
    : isCustomWallpaper
      ? customPillClass
      : 'photos-glass-pill-light text-[#1D1D1F]';

  const surfaceClass = isDarkTheme
    ? 'dark-surface text-zinc-100'
    : isCustomWallpaper
      ? isDarkCustomWallpaper
        ? 'glass-surface-custom-dark text-white'
        : 'glass-surface-custom text-[#111113]'
      : appearance.wallpaperPreset === 'pastel-glass'
        ? 'glass-surface text-[#1D1D1F]'
        : 'paper-surface text-[#1D1D1F]';

  const addCardClass = isDarkTheme
    ? 'dark-card-add'
    : isCustomWallpaper
      ? isDarkCustomWallpaper
        ? 'glass-card-add-custom-dark'
        : 'glass-card-add-custom'
      : appearance.wallpaperPreset === 'pastel-glass'
        ? 'glass-card-add'
        : 'paper-card-add';

  const titleTextColor = isDarkSurface
    ? 'text-white'
    : isCustomWallpaper
      ? 'text-[#111113]'
      : 'text-[#1D1D1F]';
  const mutedTextColor = isDarkSurface
    ? 'text-white/80'
    : isCustomWallpaper
      ? 'text-[#2C2824]'
      : 'text-[#6E665B]';
  const accentTextColor = isDarkSurface ? 'text-[#FF9D5C]' : 'text-[#D96B27]';
  const guessedEditSeries = editingItem ? inferSeriesName(editTitleText || editingItem.title) : '';

  const showContinueReading =
    activeNav === 'library' &&
    !activeSeriesName &&
    !selectMode &&
    !search.trim() &&
    filter === 'all' &&
    Boolean(continueReadingItem);

  const showFavoritesStrip =
    activeNav === 'library' &&
    !activeSeriesName &&
    !selectMode &&
    !search.trim() &&
    filter === 'all' &&
    favoriteItems.length > 0;

  const gridDensityClass =
    gridDensity === 'compact'
      ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,116px),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(140px,1fr))] xl:grid-cols-[repeat(auto-fill,minmax(156px,1fr))] gap-3 sm:gap-4'
      : gridDensity === 'large'
        ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,196px),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(228px,1fr))] xl:grid-cols-[repeat(auto-fill,minmax(256px,1fr))] gap-4 sm:gap-6'
        : 'grid-cols-[repeat(auto-fill,minmax(min(100%,148px),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(172px,1fr))] xl:grid-cols-[repeat(auto-fill,minmax(192px,1fr))] gap-4 sm:gap-5';

  const headingTitle = activeSeriesName
    ? activeSeriesName
    : activeNav === 'favorites'
      ? 'Favorit'
      : activeNav === 'series'
        ? 'Seri'
        : 'Rak Buku';

  const totalFinishedCount = useMemo(
    () =>
      activeItems.filter(
        (it) => (it.pageCount || 1) > 1 && (it.lastPage || 0) >= it.pageCount - 1
      ).length,
    [activeItems]
  );

  const headingSubtitle = activeSeriesName
    ? `${filtered.length} buku dalam seri ini`
    : activeNav === 'favorites'
      ? `${favoriteItems.length} buku disukai`
      : activeNav === 'series'
        ? `${seriesCount} folder seri · ${activeItems.length} buku`
        : `${activeItems.length} buku${totalFinishedCount > 0 ? ` · ${totalFinishedCount} selesai` : ''}${readingStreak > 0 ? ` · ${readingStreak} hr berturut` : ''}`;

  return (
    <div
      className={`${wallpaperTextClass} bg-transparent flex-1 flex flex-col h-full w-full max-w-full relative z-10 overflow-hidden transition-colors duration-300`}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Fullscreen Drag & Drop Overlay */}
      {isDraggingOver && (
        <div className="fixed inset-0 z-40 bg-[#F7F4EC]/90 backdrop-blur-md p-6 flex items-center justify-center pointer-events-none">
          <div className="w-full max-w-xl border-2 border-dashed border-[#D96B27] bg-[#FDFBF7] rounded-[28px] p-8 sm:p-12 text-center shadow-2xl">
            <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-[#D96B27]/12 text-[#D96B27] flex items-center justify-center">
              <BookPlus className="w-8 h-8" strokeWidth={2.4} />
            </div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1D1D1F] mb-1">
              Lepaskan untuk Menambah ke Library
            </h2>
            <p className="text-xs sm:text-sm text-[#6E665B]">
              CBZ, CBR, CB7, CBT, PDF, EPUB, MOBI, AZW3, FB2, TXT, atau gambar
            </p>
          </div>
        </div>
      )}

      {/* Apple Photos Floating Top Bar */}
      <header className="landscape-compact-header w-full max-w-[1600px] mx-auto pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:pl-[max(2rem,env(safe-area-inset-left))] sm:pr-[max(2rem,env(safe-area-inset-right))] lg:pl-[max(2.5rem,env(safe-area-inset-left))] lg:pr-[max(2.5rem,env(safe-area-inset-right))] pt-[max(12px,env(safe-area-inset-top))] pb-1 z-20 shrink-0">
        <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-w-0">
          {/* Logo Pill / Mark */}
          <div className="inline-flex items-center shrink-0 py-1.5 transition-colors">
            <img
              src={
                isCustomWallpaper || isDarkTheme
                  ? '/assets/aistudio/Gemini_Generated_Image_abf033f1f33d449a_b7a0aa73.png'
                  : '/assets/aistudio/Gemini_Generated_Image_928dc08f10836b9a_a33bcc2a.png'
              }
              alt="SannBaca Logo"
              className={`h-6 sm:h-7 md:h-8 w-auto max-w-[104px] sm:max-w-none object-contain shrink-0 ${
                isCustomWallpaper || isDarkTheme
                  ? 'drop-shadow-[0_1px_4px_rgba(0,0,0,0.55)]'
                  : ''
              } ${appearance.reduceColor ? 'grayscale contrast-105' : ''}`}
            />
          </div>

          {/* Right Controls: Search Icon Pill + Three-Dots Expandable Pill (far right) */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setOptionsMenuOpen(false);
                setSearchOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    window.setTimeout(() => searchInputRef.current?.focus(), 60);
                  }
                  return next;
                });
              }}
              aria-expanded={searchOpen}
              aria-label="Cari buku"
              title="Cari judul atau seri"
              className={`liquid-sheen liquid-press rounded-full ${pillSurfaceClass} flex items-center justify-center shrink-0 transition-all duration-[300ms] ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                optionsMenuOpen
                  ? 'w-0 h-[42px] sm:h-[44px] opacity-0 scale-75 pointer-events-none overflow-hidden sm:w-[44px] sm:opacity-100 sm:scale-100 sm:pointer-events-auto'
                  : 'h-[42px] w-[42px] sm:h-[44px] sm:w-[44px] opacity-100 scale-100'
              }`}
            >
              <Search
                className={`w-[19px] h-[19px] ${
                  searchOpen || search.trim() ? accentTextColor : ''
                }`}
                strokeWidth={2.5}
              />
            </button>

            <div
              ref={optionsMenuRef}
              className={`liquid-sheen ${optionsMenuOpen ? 'is-open' : ''} h-[42px] sm:h-[44px] rounded-full ${pillSurfaceClass} flex items-center overflow-hidden transition-all duration-[380ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                optionsMenuOpen ? 'px-1.5 sm:px-2 shadow-xl' : 'w-[42px] sm:w-[44px] justify-center'
              }`}
            >
              {/* Collapsed Three-Dots Trigger */}
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  setOptionsMenuOpen(true);
                }}
                aria-expanded={optionsMenuOpen}
                aria-haspopup="menu"
                aria-label="Buka menu opsi"
                title="Menu Opsi"
                tabIndex={optionsMenuOpen ? -1 : 0}
                className={`relative z-10 flex items-center justify-center rounded-full shrink-0 transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 cursor-pointer ${
                  optionsMenuOpen
                    ? 'w-0 h-0 opacity-0 scale-50 pointer-events-none overflow-hidden'
                    : 'w-[42px] h-[42px] sm:w-[44px] sm:h-[44px] opacity-100 scale-100'
                }`}
              >
                <MoreVertical
                  className={`w-[20px] h-[20px] ${
                    selectMode || appearance.reduceColor ? accentTextColor : ''
                  }`}
                  strokeWidth={2.5}
                />
              </button>

              {/* Expanded Option Icons Row */}
              <div
                role="menu"
                aria-hidden={!optionsMenuOpen}
                className={`relative z-10 flex items-center gap-1 sm:gap-1.5 transition-all duration-[380ms] ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden ${
                  optionsMenuOpen
                    ? 'max-w-[280px] opacity-100 scale-100'
                    : 'max-w-0 opacity-0 scale-90 pointer-events-none'
                }`}
              >
                {activeItems.length > 0 && (
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={optionsMenuOpen ? 0 : -1}
                    onClick={() => {
                      toggleSelectMode();
                      setOptionsMenuOpen(false);
                    }}
                    aria-pressed={selectMode}
                    title="Pilih beberapa buku"
                    aria-label="Pilih beberapa buku"
                    className={`h-[36px] w-[36px] sm:h-[38px] sm:w-[38px] rounded-full flex items-center justify-center shrink-0 transition-all active:scale-90 cursor-pointer ${
                      selectMode
                        ? 'bg-[#D96B27] text-white shadow-sm'
                        : isDarkSurface
                          ? 'hover:bg-white/15'
                          : 'hover:bg-black/8'
                    }`}
                  >
                    <CheckSquare className="w-[18px] h-[18px]" strokeWidth={2.4} />
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  tabIndex={optionsMenuOpen ? 0 : -1}
                  onClick={onToggleReduceColor}
                  title={
                    appearance.reduceColor
                      ? 'Mode Hitam Putih: Aktif'
                      : 'Aktifkan Mode Hitam Putih'
                  }
                  aria-label="Mode Hitam Putih"
                  aria-pressed={appearance.reduceColor}
                  className={`h-[36px] w-[36px] sm:h-[38px] sm:w-[38px] rounded-full flex items-center justify-center shrink-0 transition-all active:scale-90 cursor-pointer ${
                    appearance.reduceColor
                      ? isDarkSurface
                        ? 'bg-zinc-100 text-zinc-900 shadow-sm'
                        : 'bg-[#1D1D1F] text-white shadow-sm'
                      : isDarkSurface
                        ? 'hover:bg-white/15'
                        : 'hover:bg-black/8'
                  }`}
                >
                  <Contrast className="w-[18px] h-[18px]" strokeWidth={2.4} />
                </button>

                <button
                  type="button"
                  role="menuitem"
                  tabIndex={optionsMenuOpen ? 0 : -1}
                  onClick={() => {
                    setOptionsMenuOpen(false);
                    setAppearanceOpen(true);
                  }}
                  title="Atur Wallpaper & Tampilan"
                  aria-label="Atur Wallpaper"
                  className={`h-[36px] w-[36px] sm:h-[38px] sm:w-[38px] rounded-full flex items-center justify-center shrink-0 transition-all active:scale-90 cursor-pointer ${
                    isDarkSurface ? 'hover:bg-white/15' : 'hover:bg-black/8'
                  }`}
                >
                  <Palette className="w-[18px] h-[18px]" strokeWidth={2.4} />
                </button>

                <button
                  type="button"
                  role="menuitem"
                  tabIndex={optionsMenuOpen ? 0 : -1}
                  onClick={() => {
                    setOptionsMenuOpen(false);
                    setBackupOpen(true);
                  }}
                  title="Cadangkan & Pulihkan Library"
                  aria-label="Cadangkan Library"
                  className={`flex h-[36px] w-[36px] sm:h-[38px] sm:w-[38px] rounded-full items-center justify-center shrink-0 transition-all active:scale-90 cursor-pointer ${
                    isDarkSurface ? 'hover:bg-white/15' : 'hover:bg-black/8'
                  }`}
                >
                  <DatabaseBackup className="w-[18px] h-[18px]" strokeWidth={2.4} />
                </button>

                <PWAInstallButton
                  bare
                  darkMode={isDarkSurface}
                  tabIndex={optionsMenuOpen ? 0 : -1}
                  bareClassName={isDarkSurface ? 'hover:bg-white/15' : 'hover:bg-black/8'}
                  onActionClick={() => setOptionsMenuOpen(false)}
                />
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".cbz,.cbr,.cb7,.cbt,.zip,.rar,.7z,.tar,.pdf,.epub,.fb2,.mobi,.azw,.azw3,.prc,.txt,.md,.markdown,.html,.htm,.rtf,image/*,*/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onAddFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </div>
        </div>

        {/* Collapsible Header Search Bar */}
        {(searchOpen || search.trim().length > 0) && (
          <div className="mt-2.5 liquid-modal-panel flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                className={`w-4 h-4 ${mutedTextColor} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10`}
                strokeWidth={2.6}
              />
              <input
                ref={searchInputRef}
                type="search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchOpen(false);
                  }
                }}
                placeholder={
                  activeNav === 'favorites' ? 'Cari di favorit...' : 'Cari judul atau seri...'
                }
                aria-label="Cari judul atau seri"
                className={`w-full min-h-[42px] pl-10 pr-10 py-2 ${pillSurfaceClass} ${customTextLegible} rounded-full text-sm font-semibold ${
                  isDarkSurface
                    ? 'placeholder-white/75'
                    : isCustomWallpaper
                      ? 'placeholder-[#2C2824]'
                      : 'placeholder-[#6E665B]'
                } focus:outline-none focus:ring-2 focus:ring-[#D96B27]/60 transition-all`}
              />
              <button
                type="button"
                onClick={() => {
                  if (search) onSearchChange('');
                  setSearchOpen(false);
                }}
                aria-label="Tutup pencarian"
                className={`absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isDarkSurface ? 'hover:bg-white/15 text-zinc-200' : 'hover:bg-black/8 text-[#5B5349]'
                }`}
              >
                <X className="w-4 h-4" strokeWidth={2.6} />
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Scrollable Main Content (Apple Photos Edge-to-Edge Feel) */}
      <div
        className="flex-1 overflow-y-auto overflow-x-hidden pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.875rem,env(safe-area-inset-right))] sm:pl-[max(2rem,env(safe-area-inset-left))] sm:pr-[max(2rem,env(safe-area-inset-right))] lg:pl-[max(2.5rem,env(safe-area-inset-left))] lg:pr-[max(2.5rem,env(safe-area-inset-right))] pt-2.5 sm:pt-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] z-10"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        <div className="max-w-[1600px] mx-auto space-y-5 sm:space-y-6">
          {/* Hero Title + Search Capsule + Filter Segmented Control */}
          <div className="flex flex-col gap-3 sm:gap-4">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
              <div className="min-w-0">
                {activeSeriesName && (
                  <button
                    type="button"
                    onClick={() => setActiveSeriesName(null)}
                    className={`mb-2 min-h-[34px] px-3 py-1 rounded-full ${pillSurfaceClass} ${customTextLegible} text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform`}
                  >
                    <ArrowLeft className={`w-3.5 h-3.5 ${accentTextColor}`} strokeWidth={2.7} />
                    <span>Semua Seri</span>
                  </button>
                )}

                <div
                  key={`heading:${activeNav}:${activeSeriesName || 'root'}`}
                  className="min-w-0 liquid-title-enter"
                >
                  <div className="flex items-center gap-2.5">
                    {activeNav === 'favorites' && !activeSeriesName && (
                      <Heart
                        className="w-7 h-7 sm:w-8 sm:h-8 text-rose-500 fill-rose-500 shrink-0 drop-shadow-sm"
                        strokeWidth={2.5}
                      />
                    )}
                    <h1
                      className={`landscape-hide-title text-[30px] sm:text-[38px] font-extrabold tracking-tight leading-[1.06] truncate ${titleTextColor} ${
                        isCustomWallpaper
                          ? isDarkCustomWallpaper
                            ? 'drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]'
                            : 'drop-shadow-[0_1px_8px_rgba(255,255,255,0.85)]'
                          : ''
                      }`}
                    >
                      {headingTitle}
                    </h1>
                  </div>
                  <p
                    className={`text-xs sm:text-sm font-semibold mt-1 tabular-nums ${mutedTextColor} ${
                      isCustomWallpaper
                        ? isDarkCustomWallpaper
                          ? 'drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]'
                          : 'drop-shadow-[0_1px_6px_rgba(255,255,255,0.85)]'
                        : ''
                    }`}
                  >
                    {headingSubtitle}
                  </p>
                </div>
              </div>

              {/* Filter Pill + Sort / Grid Density */}
              <div className="flex items-center gap-2 shrink-0">
                <div className="flex items-center gap-2 self-start sm:self-auto max-w-full">
                  <div
                    ref={filterGroupRef}
                    className={`relative flex items-center gap-1 p-1 rounded-full ${pillSurfaceClass} overflow-x-auto no-scrollbar max-w-full`}
                  >
                    {filterThumb.ready && (
                      <span
                        aria-hidden="true"
                        className={`liquid-sliding-thumb pointer-events-none absolute top-1 bottom-1 left-0 rounded-full z-0 ${
                          isDarkSurface ? 'bg-white shadow-sm' : 'bg-[#1D1D1F] shadow-sm'
                        }`}
                        style={{
                          width: `${filterThumb.width}px`,
                          transform: `translateX(${filterThumb.left}px)`,
                        }}
                      />
                    )}
                    {(
                      [
                        { id: 'all', label: `Semua`, count: baseItemsForTab.length },
                        { id: 'reading', label: `Dibaca`, count: readingItems.length },
                        { id: 'finished', label: `Selesai`, count: finishedItems.length },
                      ] as const
                    ).map((tab) => {
                      const active = filter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          ref={(el) => {
                            filterBtnRefs.current[tab.id] = el;
                          }}
                          type="button"
                          onClick={() => onFilterChange(tab.id)}
                          className={`relative z-10 liquid-press min-h-[34px] px-3.5 py-1 rounded-full text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                            active
                              ? !filterThumb.ready
                                ? isDarkSurface
                                  ? 'bg-white text-zinc-950 font-bold shadow-sm'
                                  : 'bg-[#1D1D1F] text-white font-bold shadow-sm'
                                : isDarkSurface
                                  ? 'text-zinc-950 font-bold'
                                  : 'text-white font-bold'
                              : isDarkSurface
                                ? `text-white/90 hover:text-white font-semibold ${customTextLegible}`
                                : isCustomWallpaper
                                  ? `text-[#1C1917] hover:text-black font-semibold ${customTextLegible}`
                                  : 'text-[#5B5349] hover:text-[#1D1D1F] font-semibold'
                          }`}
                        >
                          {tab.label} {tab.count}
                        </button>
                      );
                    })}
                  </div>

                  {/* Sort & Grid Density Popover Trigger */}
                  <div ref={sortMenuRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setSortMenuOpen((v) => !v)}
                      aria-expanded={sortMenuOpen}
                      aria-haspopup="menu"
                      title="Urutkan & Ukuran Grid"
                      aria-label="Urutkan & Ukuran Grid"
                      className={`liquid-press h-[42px] w-[42px] rounded-full ${pillSurfaceClass} flex items-center justify-center cursor-pointer transition-all ${
                        sortMenuOpen || sortBy !== 'recent' || gridDensity !== 'normal'
                          ? accentTextColor
                          : ''
                      }`}
                    >
                      <ArrowUpDown className="w-[17px] h-[17px]" strokeWidth={2.5} />
                    </button>

                    {sortMenuOpen && (
                      <div
                        role="menu"
                        className={`liquid-modal-panel absolute right-0 top-[calc(100%+0.5rem)] z-40 w-56 rounded-2xl border p-3 shadow-2xl space-y-3 ${
                          isDarkSurface
                            ? 'bg-[#1A1A20]/94 backdrop-blur-2xl border-white/14 text-zinc-100'
                            : 'bg-[#FDFBF7]/96 backdrop-blur-2xl border-[#D8D0C0] text-[#1D1D1F]'
                        }`}
                      >
                        <div>
                          <p
                            className={`text-[10px] font-bold uppercase tracking-wider px-1.5 mb-1.5 ${
                              isDarkSurface ? 'text-zinc-400' : 'text-[#6E665B]'
                            }`}
                          >
                            Urutkan
                          </p>
                          <div className="space-y-0.5">
                            {(
                              [
                                { id: 'recent', label: 'Terbaru Dibaca' },
                                { id: 'title', label: 'Judul (A–Z)' },
                                { id: 'progress', label: 'Progres Baca' },
                                { id: 'format', label: 'Format File' },
                              ] as Array<{ id: LibrarySort; label: string }>
                            ).map((opt) => {
                              const active = sortBy === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  role="menuitemradio"
                                  aria-checked={active}
                                  onClick={() => handleChangeSort(opt.id)}
                                  className={`w-full px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                                    active
                                      ? isDarkSurface
                                        ? 'bg-[#D96B27]/22 text-[#FF9D5C]'
                                        : 'bg-[#D96B27]/14 text-[#C25B1C]'
                                      : isDarkSurface
                                        ? 'hover:bg-white/10 text-zinc-200'
                                        : 'hover:bg-black/6 text-[#1D1D1F]'
                                  }`}
                                >
                                  <span>{opt.label}</span>
                                  {active && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div
                          className={`border-t pt-2.5 ${
                            isDarkSurface ? 'border-white/10' : 'border-[#E5DEC9]'
                          }`}
                        >
                          <p
                            className={`text-[10px] font-bold uppercase tracking-wider px-1.5 mb-1.5 flex items-center gap-1 ${
                              isDarkSurface ? 'text-zinc-400' : 'text-[#6E665B]'
                            }`}
                          >
                            <LayoutGrid className="w-3 h-3" strokeWidth={2.5} />
                            <span>Ukuran Grid</span>
                          </p>
                          <div
                            className={`grid grid-cols-3 gap-1 p-1 rounded-xl ${
                              isDarkSurface ? 'bg-white/[0.06]' : 'bg-[#EFECE3]'
                            }`}
                          >
                            {(
                              [
                                { id: 'compact', label: 'Rapat' },
                                { id: 'normal', label: 'Normal' },
                                { id: 'large', label: 'Besar' },
                              ] as Array<{ id: GridDensity; label: string }>
                            ).map((opt) => {
                              const active = gridDensity === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => handleChangeGridDensity(opt.id)}
                                  className={`py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                    active
                                      ? isDarkSurface
                                        ? 'bg-white text-zinc-950 shadow-sm'
                                        : 'bg-[#1D1D1F] text-white shadow-sm'
                                      : isDarkSurface
                                        ? 'text-zinc-300 hover:text-white'
                                        : 'text-[#5B5349] hover:text-[#1D1D1F]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Continue Reading Highlight Card */}
          {showContinueReading && continueReadingItem && (() => {
            const pc = Math.max(1, continueReadingItem.pageCount || 1);
            const lp = Math.min(pc - 1, Math.max(0, continueReadingItem.lastPage || 0));
            const pct = Math.round(((lp + 1) / pc) * 100);
            const unitLabel = continueReadingItem.kind === 'ebook' ? 'Bab' : 'Hal.';
            return (
              <section className="liquid-card-enter">
                <button
                  type="button"
                  onClick={() => onOpenComic(continueReadingItem.id)}
                  className={`liquid-sheen liquid-sheen-hover liquid-press w-full text-left rounded-[24px] p-3 sm:p-3.5 ${pillSurfaceClass} flex items-center gap-3.5 sm:gap-4 group cursor-pointer`}
                >
                  <div className="w-12 h-[68px] sm:w-14 sm:h-20 rounded-xl overflow-hidden bg-[#EAE3D2] shrink-0 shadow-md ring-1 ring-black/10">
                    {continueReadingItem.coverThumb ? (
                      <img
                        src={continueReadingItem.coverThumb}
                        alt={continueReadingItem.title}
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-cover ${
                          appearance.reduceColor ? 'grayscale contrast-105' : ''
                        }`}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <BookOpen className="w-5 h-5 text-[#8A8073]" strokeWidth={2.4} />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-extrabold uppercase tracking-wider ${accentTextColor} ${customTextLegible}`}
                      >
                        Lanjutkan Baca
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase font-mono opacity-80 ${mutedTextColor} ${customTextLegible}`}
                      >
                        {continueReadingItem.format || 'CBZ'}
                      </span>
                    </div>
                    <h2
                      className={`text-sm sm:text-base font-extrabold tracking-tight leading-snug truncate ${titleTextColor} ${customTextLegible}`}
                    >
                      {continueReadingItem.title}
                    </h2>
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`flex-1 h-1.5 rounded-full overflow-hidden max-w-[220px] ${
                          isDarkSurface ? 'bg-white/20' : 'bg-black/12'
                        }`}
                      >
                        <div
                          className="h-full rounded-full bg-[#D96B27] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span
                        className={`text-[11px] font-bold tabular-nums shrink-0 ${mutedTextColor} ${customTextLegible}`}
                      >
                        {unitLabel} {lp + 1}/{pc} · {pct}%
                      </span>
                    </div>
                  </div>

                  <span className="min-h-[38px] px-3.5 sm:px-4 rounded-full bg-[#D96B27] group-hover:bg-[#C25B1C] text-white text-xs font-bold flex items-center gap-1.5 shadow-md shrink-0 transition-colors">
                    <Play className="w-3.5 h-3.5 fill-white" strokeWidth={2.5} />
                    <span className="hidden sm:inline">Lanjut</span>
                  </span>
                </button>
              </section>
            );
          })()}

          {/* Horizontal Favorites Highlight Strip (Apple Photos "Memories / Favorites" Strip) */}
          {showFavoritesStrip && (
            <section className="space-y-2.5 liquid-card-enter">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectNav('favorites')}
                  className={`inline-flex items-center gap-1.5 group cursor-pointer ${titleTextColor} ${
                    isCustomWallpaper
                      ? isDarkCustomWallpaper
                        ? 'drop-shadow-[0_1px_8px_rgba(0,0,0,0.65)]'
                        : 'drop-shadow-[0_1px_6px_rgba(255,255,255,0.85)]'
                      : ''
                  }`}
                >
                  <Heart
                    className="w-4 h-4 text-rose-500 fill-rose-500 shrink-0"
                    strokeWidth={2.5}
                  />
                  <span className="text-base sm:text-lg font-extrabold tracking-tight">
                    Favorit
                  </span>
                  <span className={`text-xs font-bold tabular-nums ml-0.5 ${mutedTextColor}`}>
                    {favoriteItems.length}
                  </span>
                  <ChevronRight
                    className={`w-4 h-4 transition-transform group-hover:translate-x-0.5 ${mutedTextColor}`}
                    strokeWidth={2.7}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectNav('favorites')}
                  className={`text-xs font-bold whitespace-nowrap cursor-pointer hover:underline ${
                    isCustomWallpaper
                      ? isDarkCustomWallpaper
                        ? 'text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]'
                        : 'text-[#111113] drop-shadow-[0_1px_6px_rgba(255,255,255,0.85)]'
                      : accentTextColor
                  }`}
                >
                  Lihat Semua
                </button>
              </div>

              <div className="flex gap-3 sm:gap-3.5 overflow-x-auto no-scrollbar pb-1 -mx-3.5 px-3.5 sm:mx-0 sm:px-0 snap-x">
                {favoriteItems.slice(0, 12).map((fav) => (
                  <div
                    key={`fav-strip:${fav.id}`}
                    {...makeLongPressHandlers([fav.id])}
                    onClick={() => {
                      if (consumeLongPressClick()) return;
                      onOpenComic(fav.id);
                    }}
                    style={{ WebkitTouchCallout: 'none' }}
                    className="snap-start shrink-0 w-[112px] sm:w-[132px] group cursor-pointer select-none"
                  >
                    <div className="comic-cover-card aspect-[2/3] w-full relative bg-[#EAE3D2]">
                      {fav.coverThumb ? (
                        <img
                          src={fav.coverThumb}
                          alt={fav.title}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-cover transition-[filter] duration-200 ${
                            appearance.reduceColor ? 'grayscale contrast-105' : ''
                          }`}
                        />
                      ) : (
                        <div className="w-full h-full bg-[#EAE3D2] flex flex-col items-center justify-center p-2.5 text-center">
                          <BookOpen className="w-6 h-6 text-[#8A8073] mb-1" strokeWidth={2.4} />
                          <span className="text-[10px] font-bold text-[#1D1D1F] line-clamp-2">
                            {fav.title}
                          </span>
                        </div>
                      )}
                      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/25 to-transparent pointer-events-none" />

                      {/* Love Button */}
                      <button
                        type="button"
                        onClick={(e) => handleHeartClick(fav.id, e)}
                        title="Hapus dari Favorit"
                        aria-label="Hapus dari Favorit"
                        className={`absolute top-2 right-2 z-20 w-7 h-7 rounded-full bg-rose-500/95 text-white border border-white/60 shadow-md flex items-center justify-center active:scale-90 transition-transform cursor-pointer ${
                          poppingHeartId === fav.id ? 'heart-pop' : ''
                        }`}
                      >
                        <Heart className="w-3.5 h-3.5 fill-white text-white" strokeWidth={2.5} />
                      </button>

                      <p className="absolute bottom-2 left-2.5 right-2.5 z-10 text-[11px] font-bold text-white leading-tight line-clamp-2 drop-shadow-sm">
                        {fav.title}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Main Grid Header (only when Favorit strip is visible so grid has clear separation) */}
          {showFavoritesStrip && (
            <div className="flex items-center justify-between pt-1">
              <h2
                className={`text-base sm:text-lg font-extrabold tracking-tight ${titleTextColor} ${
                  isCustomWallpaper
                    ? isDarkCustomWallpaper
                      ? 'drop-shadow-[0_1px_8px_rgba(0,0,0,0.65)]'
                      : 'drop-shadow-[0_1px_6px_rgba(255,255,255,0.85)]'
                    : ''
                }`}
              >
                Semua Buku
              </h2>
            </div>
          )}

          {/* Main Apple Photos Grid */}
          <div
            key={`grid:${activeNav}:${activeSeriesName || 'root'}:${filter}:${sortBy}:${gridDensity}`}
            className={`grid ${gridDensityClass} pb-4`}
          >
            {/* Add Book Card (shown only on Library root when not in select mode) */}
            {activeNav === 'library' && !activeSeriesName && !selectMode && (
              <button
                type="button"
                onClick={handleOpenPicker}
                className={`${addCardClass} !rounded-[20px] aspect-[2/3] p-4 sm:p-5 flex flex-col items-center justify-center text-center group cursor-pointer`}
              >
                <div
                  className={`w-13 h-13 sm:w-14 sm:h-14 rounded-full flex items-center justify-center mb-2.5 sm:mb-3 transition-transform group-hover:scale-105 ${
                    isDarkSurface
                      ? 'bg-white/18 text-white border border-white/25 group-hover:bg-[#D96B27] group-hover:text-white'
                      : 'bg-[#EFECE3]/90 text-[#1D1D1F] group-hover:bg-[#D96B27] group-hover:text-white'
                  }`}
                >
                  <Plus className="w-7 h-7" strokeWidth={2.8} />
                </div>
                <span className={`text-sm sm:text-base font-extrabold ${titleTextColor} ${customTextLegible} mb-1`}>
                  Tambah Buku
                </span>
                <span className={`text-[11px] sm:text-xs font-semibold ${mutedTextColor} ${customTextLegible} leading-relaxed`}>
                  CBZ, CBR, PDF, EPUB, MOBI, TXT
                </span>
              </button>
            )}

            {/* Series Folder Cards + Individual Book Cards */}
            {shelfEntries.map((entry, idx) => {
              const cardStaggerStyle: React.CSSProperties = {
                WebkitTouchCallout: 'none',
                animationDelay: `${Math.min(idx, 10) * 28}ms`,
              };
              if (entry.type === 'series') {
                const leadBook = entry.items[0];
                const finishedInSeries = entry.items.filter(
                  (it) => (it.pageCount || 1) > 1 && (it.lastPage || 0) >= it.pageCount - 1
                ).length;
                const allSeriesSelected = entry.items.every((it) => selectedIds.has(it.id));
                const someSeriesSelected = entry.items.some((it) => selectedIds.has(it.id));

                return (
                  <div
                    key={`series:${entry.name}`}
                    {...makeLongPressHandlers(entry.items.map((it) => it.id))}
                    onClick={() => {
                      if (consumeLongPressClick()) return;
                      if (selectMode) toggleSelectSeries(entry.items);
                      else setActiveSeriesName(entry.name);
                    }}
                    style={cardStaggerStyle}
                    className="liquid-card-enter group flex flex-col min-w-0 cursor-pointer select-none"
                  >
                    <div className="relative aspect-[2/3] w-full">
                      {/* Apple Photos Stacked Album Depth */}
                      <div
                        className={`absolute -top-1.5 inset-x-3 bottom-2 rounded-[20px] rotate-2 shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:rotate-3 ${
                          isDarkTheme ? 'bg-zinc-700/80' : 'bg-[#D8D0C0]'
                        }`}
                      />
                      <div
                        className={`comic-cover-card relative w-full h-full bg-[#EAE3D2] transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          selectMode && allSeriesSelected
                            ? 'ring-3 ring-[#D96B27] liquid-select-pop'
                            : selectMode && someSeriesSelected
                              ? 'ring-2 ring-[#D96B27]/65'
                              : ''
                        }`}
                      >
                        {leadBook?.coverThumb ? (
                          <img
                            src={leadBook.coverThumb}
                            alt={entry.name}
                            referrerPolicy="no-referrer"
                            className={`w-full h-full object-cover transition-[filter] duration-200 ${
                              appearance.reduceColor ? 'grayscale contrast-105' : ''
                            }`}
                          />
                        ) : (
                          <div className="w-full h-full bg-[#EAE3D2] flex flex-col items-center justify-center p-4 text-center">
                            <FolderOpen
                              className="w-10 h-10 text-[#D96B27] mb-2"
                              strokeWidth={2.4}
                            />
                            <span className="text-xs font-bold text-[#1D1D1F] line-clamp-2">
                              {entry.name}
                            </span>
                          </div>
                        )}

                        <div
                          className={`absolute inset-x-0 bottom-0 pointer-events-none ${
                            isCustomWallpaper
                              ? 'h-24 bg-gradient-to-t from-black/88 via-black/48 to-transparent'
                              : 'h-20 bg-gradient-to-t from-black/75 via-black/15 to-transparent'
                          }`}
                        />

                        {selectMode ? (
                          <div
                            className={`absolute top-2.5 left-2.5 z-20 w-7 h-7 rounded-full border-2 flex items-center justify-center shadow-md transition-colors ${
                              allSeriesSelected
                                ? 'bg-[#D96B27] border-white text-white'
                                : someSeriesSelected
                                  ? 'bg-[#D96B27]/75 border-white text-white'
                                  : 'bg-white/90 border-black/30'
                            }`}
                          >
                            {(allSeriesSelected || someSeriesSelected) && (
                              <Check className="w-4 h-4" strokeWidth={3} />
                            )}
                          </div>
                        ) : (
                          <div className="absolute top-2.5 left-2.5 z-20 px-2.5 py-1 rounded-full photos-badge-blur text-white text-[10px] font-bold shadow-md flex items-center gap-1">
                            <Folder className="w-3 h-3" strokeWidth={2.6} />
                            <span>{entry.items.length} Buku</span>
                          </div>
                        )}

                        <div className="absolute bottom-2.5 left-3 right-3 z-20 text-white">
                          {isCustomWallpaper ? (
                            <>
                              <h3 className="text-[13px] sm:text-sm font-extrabold leading-tight line-clamp-2 drop-shadow-sm">
                                {entry.name}
                              </h3>
                              <p className="text-[10.5px] font-medium text-white/80 mt-0.5 truncate tabular-nums">
                                {finishedInSeries}/{entry.items.length} selesai · {formatRelativeDate(entry.updatedAt)}
                              </p>
                            </>
                          ) : (
                            <p className="text-[11px] font-bold opacity-95 truncate">
                              {finishedInSeries}/{entry.items.length} Selesai
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {!isCustomWallpaper && (
                      <div className="pt-2.5 px-1 min-w-0">
                        <h3
                          className={`text-[13px] sm:text-sm font-bold ${titleTextColor} leading-snug truncate group-hover:text-[#D96B27] transition-colors`}
                        >
                          {entry.name}
                        </h3>
                        <p
                          className={`text-[11px] font-semibold ${mutedTextColor} mt-0.5 flex items-center justify-between gap-1 tabular-nums`}
                        >
                          <span>Folder Seri · {entry.items.length}</span>
                          <span className="truncate">{formatRelativeDate(entry.updatedAt)}</span>
                        </p>
                      </div>
                    )}
                  </div>
                );
              }

              const item = entry.item;
              const isSelected = selectedIds.has(item.id);
              const isFav = Boolean(item.isFavorite);
              const pageCount = item.pageCount || 1;
              const lastPage = Math.min(pageCount - 1, Math.max(0, item.lastPage || 0));
              const isFinished = pageCount > 1 && lastPage >= pageCount - 1;
              const progressPct =
                pageCount > 1 ? Math.round(((lastPage + 1) / pageCount) * 100) : 100;

              const needsRelink = Boolean(item.needsFileRelink && !item.fileBlob && !item.isSample);
              const badgeText = needsRelink
                ? 'Tautkan Ulang'
                : isFinished
                  ? 'Selesai'
                  : lastPage > 0
                    ? `Hal. ${lastPage + 1}/${pageCount}`
                    : `${pageCount} Hal`;

              const badgeColor = needsRelink
                ? 'bg-amber-600/95 text-white border border-white/25'
                : appearance.reduceColor
                  ? 'photos-badge-blur text-white'
                  : isFinished
                    ? 'bg-emerald-600/90 text-white border border-white/25'
                    : lastPage > 0
                      ? 'bg-[#D96B27]/95 text-white border border-white/25'
                      : 'photos-badge-blur text-white';

              return (
                <div
                  key={item.id}
                  {...makeLongPressHandlers([item.id])}
                  style={cardStaggerStyle}
                  className="liquid-card-enter group flex flex-col min-w-0 select-none"
                >
                  <div
                    onClick={() => {
                      if (consumeLongPressClick()) return;
                      if (selectMode) toggleSelectBook(item.id);
                      else onOpenComic(item.id);
                    }}
                    className={`comic-cover-card aspect-[2/3] w-full cursor-pointer relative bg-[#EAE3D2] transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      selectMode && isSelected ? 'ring-3 ring-[#D96B27] liquid-select-pop' : ''
                    }`}
                  >
                    {item.coverThumb ? (
                      <img
                        src={item.coverThumb}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-cover transition-[filter] duration-200 ${
                          appearance.reduceColor ? 'grayscale contrast-105' : ''
                        } ${needsRelink ? 'opacity-80' : ''}`}
                      />
                    ) : (
                      <div
                        className={`w-full h-full bg-[#EAE3D2] flex flex-col items-center justify-center pt-10 pb-10 px-3 text-center ${
                          appearance.reduceColor ? 'grayscale' : ''
                        }`}
                      >
                        <BookOpen className="w-9 h-9 text-[#8A8073] mb-1.5 shrink-0" strokeWidth={2.4} />
                        <span className="text-xs sm:text-sm font-bold text-[#1D1D1F] line-clamp-3 break-words">
                          {item.title}
                        </span>
                      </div>
                    )}

                    {/* Smooth bottom scrim: deeper unified poster scrim on custom wallpaper */}
                    <div
                      className={`absolute inset-x-0 bottom-0 pointer-events-none ${
                        isCustomWallpaper
                          ? 'h-24 bg-gradient-to-t from-black/88 via-black/48 to-transparent'
                          : 'h-14 bg-gradient-to-t from-black/45 via-black/15 to-transparent'
                      }`}
                    />

                    {/* Dim tint when selected */}
                    {selectMode && isSelected && (
                      <div className="absolute inset-0 bg-[#D96B27]/20 z-10 pointer-events-none" />
                    )}

                    {/* Top-Left: Status Pill or Selection Checkbox */}
                    {selectMode ? (
                      <div
                        className={`absolute top-2.5 left-2.5 z-20 w-7 h-7 rounded-full border-2 flex items-center justify-center shadow-md transition-colors ${
                          isSelected
                            ? 'bg-[#D96B27] border-white text-white'
                            : 'bg-white/90 border-black/30'
                        }`}
                      >
                        {isSelected && <Check className="w-4 h-4" strokeWidth={3} />}
                      </div>
                    ) : (
                      <div
                        className={`absolute top-2.5 left-2.5 z-20 px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide shadow-md backdrop-blur-md max-w-[calc(100%-3.5rem)] truncate flex items-center gap-1 ${badgeColor}`}
                      >
                        {needsRelink && <Link2 className="w-3 h-3 shrink-0" strokeWidth={2.6} />}
                        <span className="truncate">{badgeText}</span>
                      </div>
                    )}

                    {/* Top-Right: Compact Edit Info Button (hidden in selectMode) */}
                    {!selectMode && (
                      <div className="absolute top-2.5 right-2.5 z-20 opacity-95 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:focus-within:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => startEditBook(item, e)}
                          title="Edit Info Buku"
                          aria-label="Edit Info Buku"
                          className="w-8 h-8 rounded-full bg-white/90 hover:bg-white active:scale-90 text-[#1D1D1F] shadow-md backdrop-blur-md border border-white/60 flex items-center justify-center transition-transform cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={2.6} />
                        </button>
                      </div>
                    )}

                    {/* Unified Apple Photos Poster Title Overlay on Custom Wallpaper */}
                    {isCustomWallpaper ? (
                      <div
                        className={`absolute bottom-2.5 left-3 z-20 min-w-0 ${
                          !selectMode ? 'right-11' : 'right-3'
                        }`}
                      >
                        <h3 className="text-[13px] sm:text-sm font-extrabold text-white leading-tight line-clamp-2 drop-shadow-sm">
                          {item.title}
                        </h3>
                        <p className="text-[10.5px] font-medium text-white/80 mt-0.5 truncate tabular-nums">
                          <span className="uppercase font-mono font-bold text-white/90">
                            {item.format || 'CBZ'}
                          </span>
                          {' · '}
                          {item.kind === 'ebook' ? `${pageCount} bab` : `${pageCount} hal`}
                        </p>
                      </div>
                    ) : (
                      /* Bottom-Left: Subtle Frosted Format Pill (standard themes) */
                      <div className="absolute bottom-2.5 left-2.5 z-20 px-2 py-0.5 rounded-full photos-badge-blur text-[10px] font-mono font-bold text-white uppercase tracking-wide">
                        {item.format || 'CBZ'}
                      </div>
                    )}

                    {/* Bottom-Right: Always-Visible Bold Love / Heart Button */}
                    {!selectMode && (
                      <button
                        type="button"
                        onClick={(e) => handleHeartClick(item.id, e)}
                        title={isFav ? 'Hapus dari Favorit' : 'Tambahkan ke Favorit'}
                        aria-label={isFav ? 'Hapus dari Favorit' : 'Tambahkan ke Favorit'}
                        aria-pressed={isFav}
                        className={`absolute bottom-2.5 right-2.5 z-20 w-8 h-8 rounded-full flex items-center justify-center shadow-md active:scale-90 transition-all cursor-pointer ${
                          isFav
                            ? 'bg-rose-500 text-white border border-white/75'
                            : 'photos-badge-blur text-white/95 hover:bg-rose-500/85 hover:border-white/70'
                        } ${poppingHeartId === item.id ? 'heart-pop' : ''}`}
                      >
                        <Heart
                          className={`w-4 h-4 ${isFav ? 'fill-white text-white' : 'text-white'}`}
                          strokeWidth={2.5}
                        />
                      </button>
                    )}

                    {/* Ultra-thin Reading Progress Bar */}
                    {(lastPage > 0 || isFinished) && (
                      <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-black/25 z-20">
                        <div
                          className={`h-full transition-all ${
                            appearance.reduceColor ? 'bg-zinc-900' : 'bg-[#D96B27]'
                          }`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Clean Unboxed Metadata (standard themes only; custom wallpaper uses unified poster overlay) */}
                  {!isCustomWallpaper && (
                    <div className="pt-2 px-1 min-w-0">
                      <h3
                        onClick={() => {
                          if (consumeLongPressClick()) return;
                          if (selectMode) toggleSelectBook(item.id);
                          else onOpenComic(item.id);
                        }}
                        className={`text-[13px] sm:text-sm font-bold ${titleTextColor} leading-snug truncate group-hover:text-[#D96B27] transition-colors cursor-pointer`}
                      >
                        {item.title}
                      </h3>
                      <p
                        className={`text-[11px] font-semibold ${mutedTextColor} mt-0.5 flex items-center justify-between gap-1 tabular-nums`}
                      >
                        <span className="truncate">
                          {item.series?.trim() && !activeSeriesName ? `${item.series} · ` : ''}
                          {item.kind === 'ebook' ? `${pageCount} bab` : `${pageCount} hal`}
                        </span>
                        <span className="shrink-0">{formatRelativeDate(item.updatedAt)}</span>
                      </p>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Empty Favorites Panel State */}
            {activeNav === 'favorites' && favoriteItems.length === 0 && (
              <div
                className={`col-span-full rounded-[28px] ${pillSurfaceClass} p-7 sm:p-12 flex flex-col items-center justify-center text-center gap-3`}
              >
                <div className="w-16 h-16 rounded-full bg-rose-500/12 text-rose-500 flex items-center justify-center mb-1">
                  <Heart className="w-8 h-8" strokeWidth={2.5} />
                </div>
                <h3 className={`text-lg sm:text-xl font-extrabold tracking-tight ${titleTextColor} ${customTextLegible}`}>
                  Belum ada buku favorit
                </h3>
                <p className={`text-xs sm:text-sm font-medium max-w-sm leading-relaxed ${mutedTextColor} ${customTextLegible}`}>
                  Ketuk ikon hati di pojok kanan bawah sampul buku untuk menandai bacaan kesukaanmu agar mudah ditemukan di sini.
                </p>
                <button
                  type="button"
                  onClick={() => handleSelectNav('library')}
                  className="mt-2 min-h-[44px] px-6 py-2.5 rounded-full bg-[#D96B27] hover:bg-[#C25B1C] active:scale-95 text-white text-xs sm:text-sm font-bold shadow-md transition-all cursor-pointer"
                >
                  Jelajahi Rak Buku
                </button>
              </div>
            )}

            {/* Empty Series Panel State */}
            {activeNav === 'series' && activeItems.length > 0 && seriesCount === 0 && shelfEntries.length === 0 && (
              <div
                className={`col-span-full rounded-[28px] ${pillSurfaceClass} p-7 sm:p-10 text-center`}
              >
                <p className={`text-sm font-bold ${titleTextColor} ${customTextLegible}`}>Tidak ada seri ditemukan</p>
              </div>
            )}

            {/* Empty Library CTA */}
            {activeNav === 'library' && activeItems.length === 0 && (
              <div
                className={`col-span-full sm:col-span-2 md:col-span-3 lg:col-span-4 rounded-[28px] ${surfaceClass} p-5 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 sm:gap-6`}
              >
                <div className="max-w-md">
                  <span className={`inline-block text-xs font-bold ${accentTextColor} ${customTextLegible} mb-1`}>
                    {trashedItems.length > 0 ? 'Semua Buku Ada di Sampah' : 'Rak Masih Kosong'}
                  </span>
                  <h3 className={`text-lg sm:text-2xl font-extrabold tracking-tight ${titleTextColor} ${customTextLegible} mb-1.5`}>
                    {trashedItems.length > 0
                      ? 'Buka sampah untuk memulihkan buku'
                      : 'Mulai isi meja bacamu'}
                  </h3>
                  <p
                    className={`text-xs sm:text-sm font-medium ${mutedTextColor} ${customTextLegible} leading-relaxed`}
                  >
                    {trashedItems.length > 0 ? (
                      <>
                        Ada <strong>{trashedItems.length} buku</strong> tersimpan di panel Sampah.
                        Kamu bisa memulihkannya kapan saja atau menambahkan buku baru.
                      </>
                    ) : (
                      <>
                        Unggah komik atau e-book (<strong>.CBZ</strong>, <strong>.CBR</strong>,{' '}
                        <strong>.PDF</strong>, <strong>.EPUB</strong>, <strong>.MOBI</strong>,{' '}
                        <strong>.FB2</strong>, <strong>.TXT</strong>) dari perangkatmu, atau muat
                        komik sampel 6 halaman.
                      </>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {trashedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTrashOpen(true)}
                      className="min-h-[44px] px-5 py-2.5 bg-[#1D1D1F] hover:bg-[#333336] active:scale-95 text-white text-xs sm:text-sm font-bold rounded-full shadow-md transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={2.5} />
                      <span>Buka Sampah ({trashedItems.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onLoadSample}
                    className="min-h-[44px] px-5 py-2.5 bg-[#D96B27] hover:bg-[#C25B1C] active:scale-95 text-white text-xs sm:text-sm font-bold rounded-full shadow-md transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" strokeWidth={2.5} />
                    <span>Muat Komik Sampel</span>
                  </button>
                </div>
              </div>
            )}

            {/* Empty Search / Filter Feedback */}
            {baseItemsForTab.length > 0 && shelfEntries.length === 0 && (
              <div
                className={`col-span-full rounded-[24px] ${pillSurfaceClass} p-7 text-center flex flex-col items-center gap-2`}
              >
                <Search className={`w-7 h-7 ${mutedTextColor}`} strokeWidth={2.4} />
                <p className={`text-sm font-bold ${titleTextColor} ${customTextLegible}`}>Tidak ada buku yang cocok</p>
                <button
                  type="button"
                  onClick={() => {
                    onSearchChange('');
                    onFilterChange('all');
                  }}
                  className="mt-1 min-h-[38px] px-4 py-1.5 rounded-full bg-[#D96B27] text-white text-xs font-bold cursor-pointer"
                >
                  Reset Filter
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Apple Photos Floating Bottom Pill Dock */}
      {!selectMode && (
        <div className="fixed bottom-[max(0.875rem,env(safe-area-inset-bottom))] inset-x-0 z-35 flex justify-center px-3 pointer-events-none">
          <nav
            ref={dockNavRef}
            aria-label="Navigasi Rak Buku"
            className={`pointer-events-auto liquid-dock-enter liquid-sheen liquid-sheen-hover relative rounded-full p-1.5 flex items-center gap-1 max-w-full ${pillSurfaceClass}`}
          >
          {dockThumb.ready && (
            <span
              aria-hidden="true"
              className={`liquid-sliding-thumb pointer-events-none absolute top-1.5 bottom-1.5 left-0 rounded-full z-0 ${
                activeNav === 'favorites'
                  ? 'bg-rose-500 shadow-sm'
                  : activeNav === 'series'
                    ? 'bg-[#D96B27] shadow-sm'
                    : isDarkSurface
                      ? 'bg-white shadow-sm'
                      : 'bg-[#1D1D1F] shadow-sm'
              }`}
              style={{
                width: `${dockThumb.width}px`,
                transform: `translateX(${dockThumb.left}px)`,
              }}
            />
          )}

          <button
            ref={(el) => {
              dockBtnRefs.current.library = el;
            }}
            type="button"
            onClick={() => handleSelectNav('library')}
            className={`relative z-10 liquid-press min-h-[44px] px-3.5 sm:px-5 rounded-full flex items-center gap-1.5 sm:gap-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
              activeNav === 'library'
                ? !dockThumb.ready
                  ? isDarkSurface
                    ? 'bg-white text-zinc-950 shadow-sm'
                    : 'bg-[#1D1D1F] text-white shadow-sm'
                  : isDarkSurface
                    ? 'text-zinc-950'
                    : 'text-white'
                : isDarkSurface
                  ? `text-white hover:bg-white/12 ${customTextLegible}`
                  : `text-[#111113] hover:bg-black/6 ${customTextLegible}`
            }`}
          >
            <BookOpen className="w-[18px] h-[18px] shrink-0" strokeWidth={2.5} />
            <span className="max-[375px]:hidden">Rak Buku</span>
          </button>

          <button
            ref={(el) => {
              dockBtnRefs.current.favorites = el;
            }}
            type="button"
            onClick={() => handleSelectNav('favorites')}
            className={`relative z-10 liquid-press min-h-[44px] px-3.5 sm:px-5 rounded-full flex items-center gap-1.5 sm:gap-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
              activeNav === 'favorites'
                ? !dockThumb.ready
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'text-white'
                : isDarkSurface
                  ? `text-white hover:bg-white/12 ${customTextLegible}`
                  : `text-[#111113] hover:bg-black/6 ${customTextLegible}`
            }`}
          >
            <Heart
              className={`w-[18px] h-[18px] shrink-0 transition-transform duration-300 ${
                activeNav === 'favorites'
                  ? 'fill-white text-white scale-105'
                  : favoriteItems.length > 0
                    ? 'fill-rose-500 text-rose-500'
                    : ''
              }`}
              strokeWidth={2.5}
            />
            <span className="max-[375px]:hidden">Favorit</span>
            {favoriteItems.length > 0 && (
              <span
                className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold tabular-nums flex items-center justify-center transition-colors ${
                  activeNav === 'favorites'
                    ? 'bg-white/25 text-white'
                    : isDarkSurface
                      ? 'bg-rose-500/80 text-white'
                      : 'bg-rose-500/20 text-rose-700'
                }`}
              >
                {favoriteItems.length}
              </span>
            )}
          </button>

          <button
            ref={(el) => {
              dockBtnRefs.current.series = el;
            }}
            type="button"
            onClick={() => handleSelectNav('series')}
            className={`relative z-10 liquid-press min-h-[44px] px-3.5 sm:px-5 rounded-full flex items-center gap-1.5 sm:gap-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
              activeNav === 'series'
                ? !dockThumb.ready
                  ? 'bg-[#D96B27] text-white shadow-sm'
                  : 'text-white'
                : isDarkSurface
                  ? `text-white hover:bg-white/12 ${customTextLegible}`
                  : `text-[#111113] hover:bg-black/6 ${customTextLegible}`
            }`}
          >
            {activeNav === 'series' ? (
              <FolderOpen className="w-[18px] h-[18px] shrink-0" strokeWidth={2.5} />
            ) : (
              <Folder className="w-[18px] h-[18px] shrink-0" strokeWidth={2.5} />
            )}
            <span className="max-[375px]:hidden">Seri</span>
          </button>

          <button
            type="button"
            onClick={() => setTrashOpen(true)}
            title="Buka Panel Sampah"
            className={`relative z-10 liquid-press min-h-[44px] px-3.5 sm:px-5 rounded-full flex items-center gap-1.5 sm:gap-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
              trashedItems.length > 0
                ? isDarkSurface
                  ? `text-red-300 hover:bg-red-500/25 ${customTextLegible}`
                  : `text-red-700 hover:bg-red-500/15 ${customTextLegible}`
                : isDarkSurface
                  ? `text-white hover:bg-white/12 ${customTextLegible}`
                  : `text-[#111113] hover:bg-black/6 ${customTextLegible}`
            }`}
          >
            <Trash2 className="w-[18px] h-[18px] shrink-0" strokeWidth={2.5} />
            <span className="max-[420px]:hidden">Sampah</span>
            {trashedItems.length > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-extrabold tabular-nums flex items-center justify-center">
                {trashedItems.length}
              </span>
            )}
          </button>
          </nav>
        </div>
      )}

      {/* Floating Multi-Select Action Bar (replaces pill dock in selectMode) */}
      {selectMode && (
        <div className="fixed bottom-[max(0.875rem,env(safe-area-inset-bottom))] inset-x-0 z-35 flex flex-col items-center gap-2 px-3 pointer-events-none">
          {bulkSeriesOpen && (
            <div
              className={`pointer-events-auto liquid-modal-panel w-full max-w-sm rounded-2xl border p-3.5 shadow-2xl space-y-2.5 ${
                isDarkSurface
                  ? 'bg-[#1A1A20]/94 backdrop-blur-2xl border-white/14 text-zinc-100'
                  : 'bg-[#FDFBF7]/96 backdrop-blur-2xl border-[#D8D0C0] text-[#1D1D1F]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold">
                  Masukkan {activeSelectedIds.length} buku ke seri
                </span>
                <button
                  type="button"
                  onClick={() => setBulkSeriesOpen(false)}
                  aria-label="Tutup panel seri"
                  className="p-1 rounded-full opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={2.7} />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={bulkSeriesDraft}
                  onChange={(e) => setBulkSeriesDraft(e.target.value)}
                  placeholder="Nama seri baru..."
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && bulkSeriesDraft.trim()) {
                      void handleBulkAssignSeries(bulkSeriesDraft.trim());
                    }
                  }}
                  className={`flex-1 min-w-0 px-3 py-1.5 rounded-xl border text-xs font-medium focus:outline-none focus:border-[#D96B27] ${
                    isDarkSurface
                      ? 'bg-white/[0.08] border-white/14 text-zinc-100 placeholder-zinc-500'
                      : 'bg-white border-[#CFC7B6] text-[#1D1D1F]'
                  }`}
                />
                <button
                  type="button"
                  disabled={!bulkSeriesDraft.trim()}
                  onClick={() => void handleBulkAssignSeries(bulkSeriesDraft.trim())}
                  className="min-h-[32px] px-3 rounded-xl bg-[#D96B27] hover:bg-[#C25B1C] disabled:opacity-40 text-white text-xs font-bold cursor-pointer shrink-0"
                >
                  Simpan
                </button>
              </div>
              {existingSeriesList.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {existingSeriesList.slice(0, 8).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void handleBulkAssignSeries(s)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${
                        isDarkSurface
                          ? 'bg-white/[0.08] border-white/14 text-zinc-200 hover:border-[#D96B27]'
                          : 'bg-[#F7F4EC] border-[#DFD7C5] text-[#5B5349] hover:border-[#D96B27]'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => void handleBulkAssignSeries('')}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${
                      isDarkSurface
                        ? 'bg-white/[0.04] border-white/10 text-zinc-400 hover:text-white'
                        : 'bg-white border-[#E5DEC9] text-[#6E665B]'
                    }`}
                  >
                    Tanpa Seri
                  </button>
                </div>
              )}
            </div>
          )}

          <div
            className={`pointer-events-auto liquid-dock-enter relative w-full sm:w-auto rounded-full px-3 py-2 flex items-center justify-between gap-2 ${
              isDarkSurface
                ? 'photos-glass-pill-dark text-white'
                : 'bg-[#1D1D1F]/92 text-white border border-white/20 backdrop-blur-2xl shadow-2xl'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs sm:text-sm font-extrabold whitespace-nowrap tabular-nums pl-1">
                {activeSelectedIds.length}
                <span className="hidden sm:inline"> dipilih</span>
              </span>
              <button
                type="button"
                onClick={handleToggleSelectAllVisible}
                className="min-h-[34px] px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors"
              >
                {allVisibleSelected ? 'Batal' : 'Semua'}
              </button>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                disabled={activeSelectedIds.length === 0}
                onClick={() => setBulkSeriesOpen((v) => !v)}
                title="Masukkan ke Seri"
                aria-label="Masukkan ke Seri"
                className={`min-h-[36px] min-w-[36px] px-2.5 sm:px-3 py-1.5 rounded-full disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  bulkSeriesOpen
                    ? 'bg-[#D96B27]'
                    : 'bg-white/15 hover:bg-white/25'
                }`}
              >
                <FolderPlus className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                <span className="hidden md:inline">Seri</span>
              </button>

              <button
                type="button"
                disabled={activeSelectedIds.length === 0}
                onClick={() => void handleBulkToggleProgress()}
                title={allSelectedFinished ? 'Reset Progres Baca' : 'Tandai Selesai'}
                aria-label={allSelectedFinished ? 'Reset Progres Baca' : 'Tandai Selesai'}
                className="min-h-[36px] min-w-[36px] px-2.5 sm:px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                {allSelectedFinished ? (
                  <RotateCcw className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                )}
                <span className="hidden md:inline">
                  {allSelectedFinished ? 'Reset' : 'Selesai'}
                </span>
              </button>

              <button
                type="button"
                disabled={activeSelectedIds.length === 0}
                onClick={() => void handleBulkToggleFavorite()}
                title={allSelectedFavorited ? 'Hapus dari Favorit' : 'Tambahkan ke Favorit'}
                aria-label={allSelectedFavorited ? 'Hapus dari Favorit' : 'Tambahkan ke Favorit'}
                className="min-h-[36px] min-w-[36px] px-2.5 sm:px-3 py-1.5 rounded-full bg-rose-500 hover:bg-rose-600 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Heart
                  className={`w-4 h-4 shrink-0 ${allSelectedFavorited ? '' : 'fill-white'}`}
                  strokeWidth={2.5}
                />
                <span className="hidden md:inline">
                  {allSelectedFavorited ? 'Batal' : 'Favorit'}
                </span>
              </button>

              <button
                type="button"
                disabled={activeSelectedIds.length === 0}
                onClick={() => void handleBulkMoveToTrash()}
                title="Pindah ke Sampah"
                aria-label="Pindah ke Sampah"
                className="min-h-[36px] min-w-[36px] px-2.5 sm:px-3 py-1.5 rounded-full bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Trash2 className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                <span className="hidden md:inline">Sampah</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBulkSeriesOpen(false);
                  exitSelectMode();
                }}
                aria-label="Tutup mode pilih"
                className="min-h-[36px] min-w-[36px] p-1.5 rounded-full hover:bg-white/15 text-zinc-200 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={2.7} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Title, Series & Custom Cover Modal */}
      {editingItem && (
        <div
          className="liquid-modal-backdrop fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingItem(null)}
        >
          <div
            className={`liquid-modal-panel border rounded-[28px] max-w-sm w-full p-6 shadow-2xl ${
              isDarkSurface
                ? 'bg-[#1A1A20]/94 backdrop-blur-2xl border-white/14 text-zinc-100'
                : 'bg-[#FDFBF7] border-[#D8D0C0] text-[#1D1D1F]'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-[#E07A38]" strokeWidth={2.6} />
                <h3 className="text-lg font-extrabold tracking-tight">Edit Info Buku</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className={`p-2 rounded-full cursor-pointer ${
                  isDarkSurface
                    ? 'hover:bg-white/10 text-zinc-400 hover:text-zinc-100'
                    : 'hover:bg-[#E8E2D5] text-[#6E665B]'
                }`}
              >
                <X className="w-4 h-4" strokeWidth={2.7} />
              </button>
            </div>

            <div className="space-y-3.5 mb-5">
              {/* Compact Custom Cover Row */}
              <div className="flex items-center gap-3">
                <div
                  className={`w-12 h-[68px] rounded-xl overflow-hidden shrink-0 border flex items-center justify-center ${
                    isDarkSurface
                      ? 'bg-white/[0.08] border-white/15'
                      : 'bg-[#EAE3D2] border-[#D8D0C0]'
                  }`}
                >
                  {editCoverPreview ? (
                    <img
                      src={editCoverPreview}
                      alt="Sampul"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <BookOpen className="w-5 h-5 opacity-45" strokeWidth={2.3} />
                  )}
                </div>
                <div className="flex flex-col gap-1.5 min-w-0">
                  <span
                    className={`text-[11px] font-bold ${
                      isDarkSurface ? 'text-zinc-400' : 'text-[#6E665B]'
                    }`}
                  >
                    Sampul Buku
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => coverInputRef.current?.click()}
                      className={`min-h-[30px] px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 cursor-pointer border ${
                        isDarkSurface
                          ? 'bg-white/10 hover:bg-white/18 border-white/15 text-zinc-100'
                          : 'bg-white hover:bg-[#F7F4EC] border-[#D8D0C0] text-[#1D1D1F]'
                      }`}
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-[#E07A38]" strokeWidth={2.5} />
                      <span>Ganti</span>
                    </button>
                    {editCoverPreview && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditCoverPreview(null);
                          setEditCoverChanged(true);
                        }}
                        className={`min-h-[30px] px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                          isDarkSurface
                            ? 'hover:bg-white/10 text-zinc-400 hover:text-red-300'
                            : 'hover:bg-red-50 text-[#6E665B] hover:text-red-600'
                        }`}
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handlePickCustomCover}
                  />
                </div>
              </div>

              <div>
                <label
                  className={`block text-[11px] font-bold mb-1 ${
                    isDarkSurface ? 'text-zinc-400' : 'text-[#6E665B]'
                  }`}
                >
                  Judul Buku
                </label>
                <input
                  type="text"
                  autoFocus
                  value={editTitleText}
                  onChange={(e) => setEditTitleText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitEditBook();
                    if (e.key === 'Escape') setEditingItem(null);
                  }}
                  className={`w-full px-3.5 py-2.5 border focus:border-[#D96B27] focus:outline-none rounded-2xl text-sm font-medium ${
                    isDarkSurface
                      ? 'bg-white/[0.08] border-white/15 text-zinc-100 placeholder-zinc-500'
                      : 'bg-white border-[#CFC7B6] text-[#1D1D1F]'
                  }`}
                />
              </div>

              <div>
                <label
                  className={`block text-[11px] font-bold mb-1 ${
                    isDarkSurface ? 'text-zinc-400' : 'text-[#6E665B]'
                  }`}
                >
                  Nama Seri / Folder (Opsional)
                </label>
                <input
                  type="text"
                  value={editSeriesText}
                  onChange={(e) => setEditSeriesText(e.target.value)}
                  placeholder="Contoh: One Piece, Laskar Pelangi..."
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitEditBook();
                    if (e.key === 'Escape') setEditingItem(null);
                  }}
                  className={`w-full px-3.5 py-2.5 border focus:border-[#D96B27] focus:outline-none rounded-2xl text-sm font-medium ${
                    isDarkSurface
                      ? 'bg-white/[0.08] border-white/15 text-zinc-100 placeholder-zinc-500'
                      : 'bg-white border-[#CFC7B6] text-[#1D1D1F]'
                  }`}
                />

                {(guessedEditSeries || existingSeriesList.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {guessedEditSeries &&
                      guessedEditSeries.toLowerCase() !== editSeriesText.trim().toLowerCase() && (
                        <button
                          type="button"
                          onClick={() => setEditSeriesText(guessedEditSeries)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                            isDarkSurface
                              ? 'bg-[#D96B27]/22 hover:bg-[#D96B27]/32 text-[#FF9D5C]'
                              : 'bg-[#D96B27]/12 hover:bg-[#D96B27]/20 text-[#C25B1C]'
                          }`}
                        >
                          + Pakai: {guessedEditSeries}
                        </button>
                      )}
                    {existingSeriesList.slice(0, 5).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setEditSeriesText(s)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${
                          editSeriesText.trim() === s
                            ? isDarkSurface
                              ? 'bg-white text-zinc-950 border-white'
                              : 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                            : isDarkSurface
                              ? 'bg-white/[0.06] text-zinc-300 border-white/14 hover:border-[#D96B27]'
                              : 'bg-[#F7F4EC] text-[#5B5349] border-[#DFD7C5] hover:border-[#D96B27]'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const id = editingItem.id;
                    setEditingItem(null);
                    void onMoveToTrash([id]);
                  }}
                  title="Pindah ke Sampah"
                  aria-label="Pindah ke Sampah"
                  className={`min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                    isDarkSurface
                      ? 'text-red-400 hover:text-red-300 hover:bg-red-500/15'
                      : 'text-red-600 hover:text-red-700 hover:bg-red-500/10'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={2.4} />
                  <span className="hidden sm:inline">Sampah</span>
                </button>
                {(editingItem.lastPage || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void onSetProgress([editingItem.id], 'reset');
                      setEditingItem(null);
                    }}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                      isDarkSurface
                        ? 'text-zinc-400 hover:text-white hover:bg-white/10'
                        : 'text-[#6E665B] hover:text-[#1D1D1F] hover:bg-[#ECE6D8]'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.4} />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className={`min-h-[40px] px-4 py-2 rounded-full text-xs font-bold cursor-pointer ${
                    isDarkSurface
                      ? 'bg-white/10 hover:bg-white/18 text-zinc-100'
                      : 'bg-[#ECE6D8] hover:bg-[#E2DBD0] text-[#1D1D1F]'
                  }`}
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={commitEditBook}
                  className="min-h-[40px] px-5 py-2 rounded-full text-xs font-bold bg-[#D96B27] hover:bg-[#C25B1C] text-white shadow-sm cursor-pointer"
                >
                  Simpan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Appearance & Wallpaper Modal */}
      <AppearanceModal
        open={appearanceOpen}
        darkMode={isDarkSurface}
        settings={appearance}
        onClose={() => setAppearanceOpen(false)}
        onSelectPreset={onSelectWallpaperPreset}
        onUploadWallpaper={onUploadWallpaper}
        onClearCustomWallpaper={onClearCustomWallpaper}
        onChangeDim={onChangeWallpaperDim}
        onResetDefault={onResetAppearance}
        onToast={onToast}
      />

      {/* Trash Panel Modal */}
      <TrashModal
        open={trashOpen}
        darkMode={isDarkSurface}
        items={trashedItems}
        onClose={() => setTrashOpen(false)}
        onRestore={onRestoreFromTrash}
        onDeletePermanently={onDeletePermanently}
      />

      {/* Backup & Restore Modal */}
      <BackupModal
        open={backupOpen}
        darkMode={isDarkSurface}
        appearance={appearance}
        onClose={() => setBackupOpen(false)}
        onRestored={onBackupRestored}
        onToast={onToast}
      />
    </div>
  );
};
