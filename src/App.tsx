import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Info, Loader2, X } from 'lucide-react';
import { LibraryView } from './components/LibraryView';
import { ReaderView } from './components/ReaderView';
import { EbookReaderView } from './components/EbookReaderView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { useAppearanceSettings } from './hooks/useAppearanceSettings';
import { useReaderComfort } from './hooks/useReaderComfort';
import { useReadingStats } from './hooks/useReadingStats';
import {
  buildSampleComicPages,
  extractBookContent,
  IMAGE_EXT_REGEX,
  packImagesToCbz,
} from './services/archiveExtractor';
import { createTypographicCoverDataUrl } from './services/ebookParser';
import {
  createCoverThumbnailDataUrl,
  deleteComicsPermanently,
  getAllComicsFromLibrary,
  getComicRecordById,
  moveComicsToTrash,
  restoreComicsFromTrash,
  saveComicToLibrary,
  setComicsFavorite,
  setComicsProgress,
  setComicsSeries,
  toggleComicFavorite,
  updateComicCover,
} from './services/libraryDb';
import { inferSeriesName, type BackupRestoreResult } from './services/backupService';
import type {
  ComicPage,
  ComicRecord,
  EbookDocument,
  LibraryFilter,
  LoadingState,
  ToastMessage,
} from './types/comic';

export default function App() {
  const [libraryItems, setLibraryItems] = useState<ComicRecord[]>([]);
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [search, setSearch] = useState('');
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [activeTitle, setActiveTitle] = useState('');
  const [activePages, setActivePages] = useState<ComicPage[]>([]);
  const [activeEbook, setActiveEbook] = useState<EbookDocument | null>(null);
  const [initialPage, setInitialPage] = useState(0);
  const [ebookThemeBg, setEbookThemeBg] = useState('#F7F4EC');
  const [customTopColor, setCustomTopColor] = useState('#141519');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [loading, setLoading] = useState<LoadingState>({
    visible: false,
    title: 'Membuka Arsip...',
    subtitle: 'Menyiapkan halaman',
    percent: 0,
  });
  const [splashPhase, setSplashPhase] = useState<'showing' | 'fading' | 'done'>('showing');
  const [splashBgColor, setSplashBgColor] = useState('#FCD6BA');
  const [libraryReady, setLibraryReady] = useState(false);
  const [minSplashDone, setMinSplashDone] = useState(false);

  const activeBookIdRef = useRef<string | null>(null);
  activeBookIdRef.current = activeBookId;
  const activePagesRef = useRef<ComicPage[]>([]);
  activePagesRef.current = activePages;
  const activeEbookRef = useRef<EbookDocument | null>(null);
  activeEbookRef.current = activeEbook;
  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const relinkTargetIdRef = useRef<string | null>(null);

  const showToast = useCallback(
    (
      message: string,
      type: 'info' | 'error' = 'error',
      action?: { actionLabel: string; onAction: () => void }
    ) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [
        ...prev,
        {
          id,
          message,
          type,
          actionLabel: action?.actionLabel,
          onAction: action?.onAction,
        },
      ]);
      window.setTimeout(
        () => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        },
        action ? 6800 : 4800
      );
    },
    []
  );

  const handleAppearanceError = useCallback(
    (msg: string) => {
      showToast(msg, 'error');
    },
    [showToast]
  );

  const {
    settings: appearance,
    setWallpaperPreset,
    setCustomWallpaper,
    clearCustomWallpaper,
    setWallpaperDim,
    toggleReduceColor,
    resetAppearance,
    replaceAppearance,
  } = useAppearanceSettings(handleAppearanceError);

  const {
    comfort,
    setBrightness,
    setWarmth,
    resetComfort,
    replaceComfort,
  } = useReaderComfort();

  const { streak: readingStreak, recordReadingActivity } = useReadingStats();

  const setProgress = useCallback((title: string, subtitle: string, percent: number) => {
    setLoading({ visible: true, title, subtitle, percent });
  }, []);

  // Sample dominant top-edge color of custom wallpaper so browser status bar matches seamlessly
  useEffect(() => {
    const url = appearance.customWallpaperUrl;
    if (appearance.wallpaperPreset !== 'custom' || !url) {
      setCustomTopColor('#141519');
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      try {
        const w = 16;
        const h = 16;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const topData = ctx.getImageData(0, 0, w, 3).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (let i = 0; i < topData.length; i += 4) {
          r += topData[i];
          g += topData[i + 1];
          b += topData[i + 2];
          count += 1;
        }
        if (count > 0) {
          const toHex = (n: number) =>
            Math.max(0, Math.min(255, Math.round(n / count)))
              .toString(16)
              .padStart(2, '0');
          setCustomTopColor(`#${toHex(r)}${toHex(g)}${toHex(b)}`);
        }
      } catch {
        setCustomTopColor('#141519');
      }
    };
    img.onerror = () => {
      if (!cancelled) setCustomTopColor('#141519');
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [appearance.wallpaperPreset, appearance.customWallpaperUrl]);

  const isCustomLibraryBg =
    !activeBookId &&
    appearance.wallpaperPreset === 'custom' &&
    Boolean(appearance.customWallpaperUrl);

  const activeBgColor = activeBookId
    ? activeEbook
      ? ebookThemeBg
      : '#09090b'
    : appearance.wallpaperPreset === 'dark-slate'
      ? '#151518'
      : appearance.wallpaperPreset === 'ivory-paper'
        ? '#EFE6D5'
        : appearance.wallpaperPreset === 'crisp-white'
          ? '#FAFAFA'
          : appearance.wallpaperPreset === 'pastel-glass'
            ? '#e9eefb'
            : appearance.wallpaperPreset === 'custom'
              ? customTopColor
              : '#F7F4EC';

  const bgLayerClass = activeBookId
    ? ''
    : isCustomLibraryBg
      ? ''
      : appearance.wallpaperPreset === 'ivory-paper'
        ? 'wallpaper-ivory-paper'
        : appearance.wallpaperPreset === 'crisp-white'
          ? 'wallpaper-crisp-white'
          : appearance.wallpaperPreset === 'pastel-glass'
            ? 'library-glass-bg'
            : appearance.wallpaperPreset === 'dark-slate'
              ? 'wallpaper-dark-slate'
              : 'wallpaper-warm-paper';

  const bgLayerStyle: React.CSSProperties = isCustomLibraryBg && appearance.customWallpaperUrl
    ? {
        backgroundColor: customTopColor,
        backgroundImage: `url(${appearance.customWallpaperUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center center',
        backgroundRepeat: 'no-repeat',
      }
    : activeBookId
      ? { backgroundColor: activeBgColor }
      : { backgroundColor: activeBgColor };

  // Sync browser/WebView theme-color and root fallback color immediately (single visual layer prevents resize seams/slices)
  const effectiveThemeColor = splashPhase === 'showing' ? splashBgColor : activeBgColor;
  useLayoutEffect(() => {
    document.documentElement.style.backgroundColor = effectiveThemeColor;
    document.body.style.backgroundColor = effectiveThemeColor;
    document.documentElement.style.backgroundImage = '';
    document.body.style.backgroundImage = '';

    // Replace meta node so Android Chrome immediately repaints status/navigation bar color
    document.querySelectorAll('meta[name="theme-color"]').forEach((el) => el.remove());
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = effectiveThemeColor;
    document.head.appendChild(meta);
  }, [effectiveThemeColor]);

  const refreshLibrary = useCallback(async () => {
    const items = await getAllComicsFromLibrary();
    setLibraryItems(items);
  }, []);

  const trashAutoCleanedRef = useRef(false);
  useEffect(() => {
    const minTimer = window.setTimeout(() => {
      setMinSplashDone(true);
    }, 1050);

    const init = async () => {
      try {
        const items = await getAllComicsFromLibrary();
        if (!trashAutoCleanedRef.current) {
          trashAutoCleanedRef.current = true;
          const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
          const now = Date.now();
          const expiredIds = items
            .filter((it) => Boolean(it.trashedAt) && now - (it.trashedAt || 0) >= THIRTY_DAYS_MS)
            .map((it) => it.id);
          if (expiredIds.length > 0) {
            await deleteComicsPermanently(expiredIds);
            const fresh = await getAllComicsFromLibrary();
            setLibraryItems(fresh);
            showToast(
              `${expiredIds.length} buku di Sampah dihapus otomatis (>30 hari).`,
              'info'
            );
            return;
          }
        }
        setLibraryItems(items);
      } finally {
        setLibraryReady(true);
      }
    };
    void init();

    return () => window.clearTimeout(minTimer);
  }, [showToast]);

  useEffect(() => {
    if (splashPhase !== 'showing' || !libraryReady || !minSplashDone) return;
    setSplashPhase('fading');
    const doneTimer = window.setTimeout(() => {
      setSplashPhase('done');
    }, 520);
    return () => window.clearTimeout(doneTimer);
  }, [libraryReady, minSplashDone, splashPhase]);

  const handleSplashImageLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    try {
      const img = e.currentTarget;
      const canvas = document.createElement('canvas');
      canvas.width = 4;
      canvas.height = 4;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, 4, 4);
      const px = ctx.getImageData(0, 0, 1, 1).data;
      const toHex = (n: number) =>
        Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
      setSplashBgColor(`#${toHex(px[0])}${toHex(px[1])}${toHex(px[2])}`);
    } catch {
      // keep fallback warm peach background
    }
  }, []);

  const cleanupActiveMedia = useCallback(
    (pagesToRevoke: ComicPage[], ebookToRevoke: EbookDocument | null) => {
      pagesToRevoke.forEach((p) => {
        if (p.url && p.url.startsWith('blob:')) {
          URL.revokeObjectURL(p.url);
        }
      });
      if (ebookToRevoke) {
        ebookToRevoke.assetUrls.forEach((url) => {
          if (url && url.startsWith('blob:')) {
            URL.revokeObjectURL(url);
          }
        });
      }
    },
    []
  );

  const handleLoadSample = useCallback(
    async (existingId?: string, resumePage = 0, customTitle?: string) => {
      cleanupActiveMedia(activePagesRef.current, activeEbookRef.current);
      try {
        const generatedPages = await buildSampleComicPages(setProgress);
        const sampleTitle = customTitle || 'Chronicles of the Nebula Drifter #01 (Sampel)';
        const bookId = existingId || 'sample_nebula_drifter_01';
        const existingRec = existingId ? await getComicRecordById(existingId) : null;
        const coverThumb = generatedPages[0]
          ? await createCoverThumbnailDataUrl(generatedPages[0].url)
          : null;

        await saveComicToLibrary({
          id: bookId,
          title: sampleTitle,
          series: existingRec?.series,
          format: 'CBZ',
          kind: 'comic',
          pageCount: generatedPages.length,
          lastPage: resumePage,
          coverThumb,
          isSample: true,
          needsFileRelink: false,
          updatedAt: Date.now(),
        });

        await refreshLibrary();
        setActiveBookId(bookId);
        setActiveTitle(sampleTitle);
        setActiveEbook(null);
        setActivePages(generatedPages);
        setInitialPage(Math.min(generatedPages.length - 1, Math.max(0, resumePage)));
        showToast('Tersimpan di Library! Geser tepi halaman untuk efek 3D Page Peel.', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal membuat komik sampel.', 'error');
      } finally {
        setLoading((prev) => ({ ...prev, visible: false }));
      }
    },
    [cleanupActiveMedia, refreshLibrary, setProgress, showToast]
  );

  const handleFileLoad = useCallback(
    async (file: File, openImmediately = true) => {
      if (openImmediately) cleanupActiveMedia(activePagesRef.current, activeEbookRef.current);
      try {
        const result = await extractBookContent(file, setProgress);
        const bookId = `book_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        if (result.kind === 'comic') {
          const coverThumb = result.pages[0]
            ? await createCoverThumbnailDataUrl(result.pages[0].url)
            : null;

          await saveComicToLibrary({
            id: bookId,
            title: result.title,
            format: result.format,
            kind: 'comic',
            pageCount: result.pages.length,
            lastPage: 0,
            coverThumb,
            fileBlob: file,
            needsFileRelink: false,
            updatedAt: Date.now(),
          });

          await refreshLibrary();

          if (openImmediately) {
            setActiveBookId(bookId);
            setActiveTitle(result.title);
            setActiveEbook(null);
            setActivePages(result.pages);
            setInitialPage(0);
          } else {
            cleanupActiveMedia(result.pages, null);
          }
        } else {
          let coverThumb: string | null = null;
          if (result.ebook.coverUrl) {
            coverThumb = await createCoverThumbnailDataUrl(result.ebook.coverUrl);
          }
          if (!coverThumb) {
            coverThumb = await createTypographicCoverDataUrl(
              result.title,
              result.format,
              result.author
            );
          }

          await saveComicToLibrary({
            id: bookId,
            title: result.title,
            author: result.author,
            format: result.format,
            kind: 'ebook',
            pageCount: result.ebook.chapters.length,
            lastPage: 0,
            coverThumb,
            fileBlob: file,
            needsFileRelink: false,
            updatedAt: Date.now(),
          });

          await refreshLibrary();

          if (openImmediately) {
            setActiveBookId(bookId);
            setActiveTitle(result.title);
            setActivePages([]);
            setActiveEbook(result.ebook);
            setInitialPage(0);
          } else {
            cleanupActiveMedia([], result.ebook);
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal membuka file buku.', 'error');
      } finally {
        setLoading((prev) => ({ ...prev, visible: false }));
      }
    },
    [cleanupActiveMedia, refreshLibrary, setProgress, showToast]
  );

  const handleAddFiles = useCallback(
    async (fileList: FileList) => {
      const files = Array.from(fileList || []);
      if (files.length === 0) return;

      if (files.every((f) => IMAGE_EXT_REGEX.test(f.name))) {
        const packed = await packImagesToCbz(files);
        await handleFileLoad(packed, true);
        return;
      }

      if (files.length === 1) {
        await handleFileLoad(files[0], true);
        return;
      }

      for (const file of files) {
        await handleFileLoad(file, false);
      }
      showToast(`${files.length} buku berhasil ditambahkan ke Library!`, 'info');
    },
    [handleFileLoad, showToast]
  );

  const openBookRecordWithBlob = useCallback(
    async (record: ComicRecord) => {
      if (!record.fileBlob) return;
      cleanupActiveMedia(activePagesRef.current, activeEbookRef.current);
      try {
        const result = await extractBookContent(record.fileBlob, setProgress);
        record.updatedAt = Date.now();
        record.needsFileRelink = false;
        await saveComicToLibrary(record);
        recordReadingActivity();

        setActiveBookId(record.id);
        setActiveTitle(record.title);
        if (result.kind === 'comic') {
          setActiveEbook(null);
          setActivePages(result.pages);
          setInitialPage(Math.min(result.pages.length - 1, Math.max(0, record.lastPage || 0)));
        } else {
          setActivePages([]);
          setActiveEbook(result.ebook);
          setInitialPage(
            Math.min(result.ebook.chapters.length - 1, Math.max(0, record.lastPage || 0))
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal membuka buku.', 'error');
      } finally {
        setLoading((prev) => ({ ...prev, visible: false }));
      }
    },
    [cleanupActiveMedia, recordReadingActivity, setProgress, showToast]
  );

  const handleOpenComic = useCallback(
    async (id: string) => {
      const record = await getComicRecordById(id);
      if (!record) {
        showToast('Buku tidak ditemukan di Library.', 'error');
        return;
      }

      if (record.isSample && !record.fileBlob) {
        await handleLoadSample(record.id, record.lastPage || 0, record.title);
        return;
      }

      if (!record.fileBlob) {
        relinkTargetIdRef.current = record.id;
        showToast(
          `Pilih file asli "${record.title}" untuk menautkan ulang (bookmark & progres tetap aman).`,
          'info'
        );
        relinkInputRef.current?.click();
        return;
      }

      await openBookRecordWithBlob(record);
    },
    [handleLoadSample, openBookRecordWithBlob, showToast]
  );

  const handleRelinkFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetId = relinkTargetIdRef.current;
    relinkTargetIdRef.current = null;
    if (!file || !targetId) return;

    const record = await getComicRecordById(targetId);
    if (!record) return;
    record.fileBlob = file;
    record.needsFileRelink = false;
    await saveComicToLibrary(record);
    await refreshLibrary();
    await openBookRecordWithBlob(record);
  };

  const handleUpdateBookMeta = useCallback(
    async (
      id: string,
      newTitle: string,
      newSeries: string,
      customCoverThumb?: string | null
    ) => {
      const record = await getComicRecordById(id);
      if (!record) return;
      record.title = newTitle;
      record.series = newSeries || undefined;
      if (customCoverThumb !== undefined) {
        record.coverThumb = customCoverThumb;
      }
      await saveComicToLibrary(record);
      await refreshLibrary();
      showToast('Informasi buku diperbarui.', 'info');
    },
    [refreshLibrary, showToast]
  );

  const handleSetSeries = useCallback(
    async (ids: string[], series: string) => {
      if (ids.length === 0) return;
      const count = await setComicsSeries(ids, series);
      await refreshLibrary();
      if (count > 0) {
        showToast(
          series.trim()
            ? `${count} buku dipindah ke seri "${series.trim()}".`
            : `${count} buku dikeluarkan dari seri.`,
          'info'
        );
      }
    },
    [refreshLibrary, showToast]
  );

  const handleSetProgress = useCallback(
    async (ids: string[], mode: 'finished' | 'reset') => {
      if (ids.length === 0) return;
      const count = await setComicsProgress(ids, mode);
      await refreshLibrary();
      if (count > 0) {
        showToast(
          mode === 'finished'
            ? count === 1
              ? 'Buku ditandai selesai.'
              : `${count} buku ditandai selesai.`
            : count === 1
              ? 'Progres baca direset.'
              : `Progres baca ${count} buku direset.`,
          'info'
        );
      }
    },
    [refreshLibrary, showToast]
  );

  const handleUpdateBookCover = useCallback(
    async (id: string, coverThumb: string | null) => {
      await updateComicCover(id, coverThumb);
      await refreshLibrary();
      showToast(coverThumb ? 'Sampul buku diperbarui.' : 'Sampul buku dihapus.', 'info');
    },
    [refreshLibrary, showToast]
  );

  const handleMoveToTrash = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const movedIds = [...ids];
      const moved = await moveComicsToTrash(movedIds);
      await refreshLibrary();
      if (moved > 0) {
        showToast(
          moved === 1
            ? 'Buku dipindahkan ke Sampah.'
            : `${moved} buku dipindahkan ke Sampah.`,
          'info',
          {
            actionLabel: 'Urungkan',
            onAction: () => {
              void restoreComicsFromTrash(movedIds).then(async () => {
                await refreshLibrary();
                showToast(
                  movedIds.length === 1
                    ? 'Buku dikembalikan ke Rak Buku.'
                    : `${movedIds.length} buku dikembalikan ke Rak Buku.`,
                  'info'
                );
              });
            },
          }
        );
      }
    },
    [refreshLibrary, showToast]
  );

  const handleRestoreFromTrash = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const restored = await restoreComicsFromTrash(ids);
      await refreshLibrary();
      if (restored > 0) {
        showToast(
          restored === 1
            ? 'Buku dipulihkan ke Rak Buku.'
            : `${restored} buku dipulihkan ke Rak Buku.`,
          'info'
        );
      }
    },
    [refreshLibrary, showToast]
  );

  const handleDeletePermanently = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const deleted = await deleteComicsPermanently(ids);
      await refreshLibrary();
      if (deleted > 0) {
        showToast(
          deleted === 1
            ? 'Buku dihapus permanen.'
            : `${deleted} buku dihapus permanen.`,
          'info'
        );
      }
    },
    [refreshLibrary, showToast]
  );

  const handleToggleFavorite = useCallback(
    async (id: string) => {
      const nextState = await toggleComicFavorite(id);
      await refreshLibrary();
      showToast(
        nextState ? 'Ditambahkan ke Favorit.' : 'Dihapus dari Favorit.',
        'info'
      );
    },
    [refreshLibrary, showToast]
  );

  const handleSetFavorites = useCallback(
    async (ids: string[], isFavorite: boolean) => {
      if (ids.length === 0) return;
      const count = await setComicsFavorite(ids, isFavorite);
      await refreshLibrary();
      if (count > 0) {
        showToast(
          isFavorite
            ? `${count} buku ditambahkan ke Favorit.`
            : `${count} buku dihapus dari Favorit.`,
          'info'
        );
      }
    },
    [refreshLibrary, showToast]
  );

  const handleProgressChange = useCallback(
    async (pageIndex: number) => {
      const id = activeBookIdRef.current;
      if (!id) return;
      const record = await getComicRecordById(id);
      if (!record) return;
      record.lastPage = pageIndex;
      record.updatedAt = Date.now();
      await saveComicToLibrary(record);
      recordReadingActivity();
    },
    [recordReadingActivity]
  );

  // Resolve next volume in the same series for seamless continuation
  const nextSeriesBook = useMemo(() => {
    if (!activeBookId) return null;
    const activeItems = libraryItems.filter((it) => !it.trashedAt);
    const current = activeItems.find((it) => it.id === activeBookId);
    if (!current) return null;

    const inferredCounts = new Map<string, number>();
    activeItems.forEach((it) => {
      if (it.series?.trim()) return;
      const g = inferSeriesName(it.title);
      if (g.length >= 3) {
        inferredCounts.set(g.toLowerCase(), (inferredCounts.get(g.toLowerCase()) || 0) + 1);
      }
    });

    const resolveSeries = (it: ComicRecord): string | null => {
      const exp = it.series?.trim();
      if (exp) return exp.toLowerCase();
      const g = inferSeriesName(it.title);
      if (g.length >= 3 && (inferredCounts.get(g.toLowerCase()) || 0) >= 2) {
        return g.toLowerCase();
      }
      return null;
    };

    const currentSeries = resolveSeries(current);
    if (!currentSeries) return null;

    const sameSeries = activeItems
      .filter((it) => resolveSeries(it) === currentSeries)
      .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));

    const idx = sameSeries.findIndex((it) => it.id === current.id);
    if (idx < 0 || idx >= sameSeries.length - 1) return null;
    const next = sameSeries[idx + 1];
    return { id: next.id, title: next.title };
  }, [activeBookId, libraryItems]);

  const handleOpenNextSeriesBook = useCallback(() => {
    if (!nextSeriesBook) return;
    void handleOpenComic(nextSeriesBook.id);
  }, [handleOpenComic, nextSeriesBook]);

  const handleCloseReader = useCallback(async () => {
    cleanupActiveMedia(activePagesRef.current, activeEbookRef.current);
    setActiveBookId(null);
    setActivePages([]);
    setActiveEbook(null);
    await refreshLibrary();
  }, [cleanupActiveMedia, refreshLibrary]);

  const handleCloseReaderRef = useRef<() => void>(() => {});
  handleCloseReaderRef.current = handleCloseReader;

  useEffect(() => {
    const onBack = (e: Event) => {
      if (activeBookIdRef.current) {
        e.preventDefault();
        handleCloseReaderRef.current();
      }
    };
    window.addEventListener('sannbaca:back', onBack);
    return () => window.removeEventListener('sannbaca:back', onBack);
  }, []);

  const handleBackupRestored = useCallback(
    async (result: BackupRestoreResult) => {
      if (result.appearance) {
        replaceAppearance(result.appearance);
      }
      if (result.readerComfort) {
        replaceComfort(result.readerComfort);
      }
      await refreshLibrary();
    },
    [refreshLibrary, replaceAppearance, replaceComfort]
  );

  return (
    <>
      <div
        className={`app-bg-layer ${bgLayerClass}`}
        style={bgLayerStyle}
        aria-hidden="true"
      />
      <div className="app-shell flex flex-col overflow-hidden select-none">
      {activeBookId && activeEbook ? (
        <EbookReaderView
          bookId={activeBookId}
          ebook={activeEbook}
          initialChapter={initialPage}
          reduceColor={appearance.reduceColor}
          comfort={comfort}
          nextBook={nextSeriesBook}
          onOpenNextBook={handleOpenNextSeriesBook}
          onChangeBrightness={setBrightness}
          onChangeWarmth={setWarmth}
          onResetComfort={resetComfort}
          onToggleReduceColor={toggleReduceColor}
          onChapterChange={handleProgressChange}
          onThemeBgChange={setEbookThemeBg}
          onClose={handleCloseReader}
          onToast={showToast}
        />
      ) : activeBookId && activePages.length > 0 ? (
        <ReaderView
          bookId={activeBookId}
          title={activeTitle}
          pages={activePages}
          initialPage={initialPage}
          reduceColor={appearance.reduceColor}
          comfort={comfort}
          nextBook={nextSeriesBook}
          onOpenNextBook={handleOpenNextSeriesBook}
          onChangeBrightness={setBrightness}
          onChangeWarmth={setWarmth}
          onResetComfort={resetComfort}
          onToggleReduceColor={toggleReduceColor}
          onPageChange={handleProgressChange}
          onClose={handleCloseReader}
          onToast={showToast}
        />
      ) : (
        <LibraryView
          items={libraryItems}
          filter={filter}
          search={search}
          appearance={appearance}
          readingStreak={readingStreak}
          onFilterChange={setFilter}
          onSearchChange={setSearch}
          onAddFiles={handleAddFiles}
          onOpenComic={handleOpenComic}
          onUpdateBookMeta={handleUpdateBookMeta}
          onUpdateBookCover={handleUpdateBookCover}
          onSetSeries={handleSetSeries}
          onSetProgress={handleSetProgress}
          onMoveToTrash={handleMoveToTrash}
          onRestoreFromTrash={handleRestoreFromTrash}
          onDeletePermanently={handleDeletePermanently}
          onToggleFavorite={handleToggleFavorite}
          onSetFavorites={handleSetFavorites}
          onLoadSample={() => handleLoadSample()}
          onSelectWallpaperPreset={setWallpaperPreset}
          onUploadWallpaper={setCustomWallpaper}
          onClearCustomWallpaper={clearCustomWallpaper}
          onChangeWallpaperDim={setWallpaperDim}
          onToggleReduceColor={toggleReduceColor}
          onResetAppearance={resetAppearance}
          onBackupRestored={handleBackupRestored}
          onToast={showToast}
        />
      )}

      {/* Hidden File Relink Input for Metadata-Restored Large Books */}
      <input
        ref={relinkInputRef}
        type="file"
        accept=".cbz,.cbr,.cb7,.cbt,.zip,.rar,.7z,.tar,.pdf,.epub,.fb2,.mobi,.azw,.azw3,.prc,.txt,.md,.markdown,.html,.htm,.rtf,*/*"
        className="hidden"
        onChange={handleRelinkFilePicked}
      />

      {/* Loading Overlay */}
      {loading.visible && (
        <div className="fixed inset-0 z-50 bg-[#09090b]/90 backdrop-blur-md flex flex-col items-center justify-center p-6">
          <div className="w-full max-w-sm bg-[#121215] border border-zinc-800 rounded-3xl p-6 shadow-2xl flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#D96B27]/20 text-[#D96B27] flex items-center justify-center mb-4 animate-pulse">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
            <h3 className="text-base font-semibold text-zinc-100 mb-1">{loading.title}</h3>
            <p className="text-xs text-zinc-400 mb-4 truncate w-full">{loading.subtitle}</p>
            <div className="w-full bg-zinc-800 h-2 rounded-full overflow-hidden">
              <div
                className="bg-[#D96B27] h-full transition-all duration-200 rounded-full"
                style={{ width: `${loading.percent}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      <div className="fixed top-[max(1rem,env(safe-area-inset-top))] right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 sm:max-w-md pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`liquid-modal-panel pointer-events-auto flex items-center gap-3 p-3 sm:p-3.5 rounded-2xl border backdrop-blur-xl shadow-2xl transition-all duration-300 ${
              t.type === 'error'
                ? 'bg-red-950/95 border-red-800 text-red-200'
                : 'bg-[#1D1D22]/92 border-white/15 text-[#FDFBF7]'
            }`}
          >
            {t.type === 'error' ? (
              <AlertCircle className="w-5 h-5 shrink-0 text-red-400" />
            ) : (
              <Info className="w-5 h-5 shrink-0 text-[#D96B27]" />
            )}
            <div className="text-xs sm:text-sm leading-snug flex-1">{t.message}</div>
            {t.actionLabel && t.onAction && (
              <button
                type="button"
                onClick={() => {
                  const fn = t.onAction;
                  setToasts((prev) => prev.filter((item) => item.id !== t.id));
                  fn?.();
                }}
                className="min-h-[32px] px-3 py-1 rounded-full bg-[#D96B27] hover:bg-[#ea7c38] active:scale-95 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-all"
              >
                {t.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              aria-label="Tutup notifikasi"
              className="text-current opacity-70 hover:opacity-100 p-1 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      <OfflineIndicator hasBottomToolbar={Boolean(activeBookId)} />

      {/* Initial App Launch Splash Screen */}
      {splashPhase !== 'done' && (
        <div
          aria-hidden="true"
          style={{ backgroundColor: splashBgColor }}
          className={`fixed inset-0 z-[100] flex items-center justify-center overflow-hidden select-none transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            splashPhase === 'fading' ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
          }`}
        >
          <img
            src="/assets/aistudio/Gemini_Generated_Image_587217a5.jpg"
            alt="SannBaca"
            draggable={false}
            onLoad={handleSplashImageLoad}
            className="w-full h-full object-contain pointer-events-none select-none"
          />
        </div>
      )}
      </div>
    </>
  );
}
