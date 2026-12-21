import { DEFAULT_APPEARANCE_SETTINGS } from '../hooks/useAppearanceSettings';
import { loadInitialReaderComfort } from '../hooks/useReaderComfort';
import {
  getAllBookmarks,
  getAllComicsFromLibrary,
  getAllHighlights,
  getAllTranslations,
  getComicRecordById,
  saveBookmark,
  saveComicToLibrary,
  saveHighlight,
  saveTranslationCache,
} from './libraryDb';
import type {
  AppearanceSettings,
  BackupComicEntry,
  ComicRecord,
  LibraryBackupPayload,
  ReaderComfortSettings,
} from '../types/comic';

const MAX_EMBED_FILE_BYTES = 8 * 1024 * 1024; // 8 MB per file to prevent JSON OOM

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Gagal membaca data file.'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string, fallbackMime = 'application/octet-stream'): Blob {
  const parts = dataUrl.split(',');
  const header = parts[0] || '';
  const base64 = parts[1] || '';
  const mimeMatch = header.match(/data:([^;]+);base64/);
  const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function inferSeriesName(title: string): string {
  if (!title) return '';
  let clean = title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(ch(apter)?|vol(ume)?|ep(isode)?|bagian|part|bab|issue|#)\s*\.?\s*\d+(\.\d+)?.*$/i, '')
    .replace(/[-_–—:]\s*\d+(\.\d+)?\s*$/g, '')
    .replace(/\s+\d+(\.\d+)?\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  clean = clean.replace(/[-_–—:]+$/g, '').trim();
  return clean;
}

export interface BackupExportStats {
  filename: string;
  comicsCount: number;
  embeddedFilesCount: number;
  metadataOnlyCount: number;
  bookmarksCount: number;
  highlightsCount: number;
  translationsCount: number;
}

export async function exportLibraryBackup(
  appearance: AppearanceSettings,
  options: { includeSmallFiles: boolean }
): Promise<BackupExportStats> {
  const [comics, translations, bookmarks, highlights] = await Promise.all([
    getAllComicsFromLibrary(),
    getAllTranslations(),
    getAllBookmarks(),
    getAllHighlights(),
  ]);

  let embeddedFilesCount = 0;
  let metadataOnlyCount = 0;

  const backupComics: BackupComicEntry[] = [];
  for (const c of comics) {
    let embeddedFileDataUrl: string | null = null;
    let embeddedFileName: string | undefined;
    let embeddedFileType: string | undefined;

    if (c.isSample) {
      embeddedFilesCount += 1;
    } else if (options.includeSmallFiles && c.fileBlob && c.fileBlob.size <= MAX_EMBED_FILE_BYTES) {
      try {
        embeddedFileDataUrl = await blobToDataUrl(c.fileBlob);
        embeddedFileName = c.fileBlob instanceof File ? c.fileBlob.name : `${c.title}.${c.format.toLowerCase()}`;
        embeddedFileType = c.fileBlob.type || 'application/octet-stream';
        embeddedFilesCount += 1;
      } catch {
        metadataOnlyCount += 1;
      }
    } else {
      metadataOnlyCount += 1;
    }

    backupComics.push({
      id: c.id,
      title: c.title,
      author: c.author,
      series: c.series,
      format: c.format,
      kind: c.kind,
      pageCount: c.pageCount,
      lastPage: c.lastPage,
      coverThumb: c.coverThumb,
      isSample: c.isSample,
      isFavorite: c.isFavorite,
      trashedAt: c.trashedAt,
      updatedAt: c.updatedAt,
      embeddedFileDataUrl,
      embeddedFileName,
      embeddedFileType,
    });
  }

  const readerComfort = loadInitialReaderComfort();
  const payload: LibraryBackupPayload = {
    app: 'SannBaca',
    version: 1,
    exportedAt: Date.now(),
    appearance,
    readerComfort,
    comics: backupComics,
    translations,
    bookmarks,
    highlights,
  };

  const json = JSON.stringify(payload);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `SannBaca_Backup_${dateStr}.json`;

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);

  return {
    filename,
    comicsCount: backupComics.length,
    embeddedFilesCount,
    metadataOnlyCount,
    bookmarksCount: bookmarks.length,
    highlightsCount: highlights.length,
    translationsCount: translations.length,
  };
}

export interface BackupRestoreResult {
  comicsRestored: number;
  bookmarksRestored: number;
  highlightsRestored: number;
  translationsRestored: number;
  missingFilesCount: number;
  appearance?: AppearanceSettings;
  readerComfort?: ReaderComfortSettings;
}

export async function importLibraryBackup(file: File): Promise<BackupRestoreResult> {
  const raw = await file.text();
  let parsed: Partial<LibraryBackupPayload>;
  try {
    parsed = JSON.parse(raw) as Partial<LibraryBackupPayload>;
  } catch {
    throw new Error('File cadangan tidak valid atau rusak (bukan JSON SannBaca).');
  }

  if (parsed.app !== 'SannBaca' || !Array.isArray(parsed.comics)) {
    throw new Error('Format file cadangan tidak dikenali. Pilih file backup dari SannBaca.');
  }

  let comicsRestored = 0;
  let missingFilesCount = 0;

  for (const entry of parsed.comics) {
    if (!entry?.id || !entry?.title) continue;
    const existing = await getComicRecordById(entry.id);

    let fileBlob: Blob | undefined = existing?.fileBlob;
    if (!fileBlob && entry.embeddedFileDataUrl && entry.embeddedFileDataUrl.startsWith('data:')) {
      try {
        const rawBlob = dataUrlToBlob(entry.embeddedFileDataUrl, entry.embeddedFileType);
        const name = entry.embeddedFileName || `${entry.title}.${(entry.format || 'cbz').toLowerCase()}`;
        fileBlob = new File([rawBlob], name, { type: rawBlob.type });
      } catch {
        fileBlob = undefined;
      }
    }

    const needsFileRelink = !entry.isSample && !fileBlob;
    if (needsFileRelink) missingFilesCount += 1;

    const merged: ComicRecord = {
      id: entry.id,
      title: entry.title,
      author: entry.author,
      series: entry.series,
      format: entry.format || 'CBZ',
      kind: entry.kind,
      pageCount: entry.pageCount || 1,
      lastPage: entry.lastPage || 0,
      coverThumb: entry.coverThumb ?? existing?.coverThumb ?? null,
      fileBlob,
      isSample: entry.isSample,
      isFavorite: entry.isFavorite ?? existing?.isFavorite,
      needsFileRelink,
      trashedAt: entry.trashedAt,
      updatedAt: Math.max(entry.updatedAt || 0, existing?.updatedAt || 0) || Date.now(),
    };

    await saveComicToLibrary(merged);
    comicsRestored += 1;
  }

  let translationsRestored = 0;
  if (Array.isArray(parsed.translations)) {
    for (const tr of parsed.translations) {
      if (tr?.key && tr?.bookId) {
        await saveTranslationCache(tr);
        translationsRestored += 1;
      }
    }
  }

  let bookmarksRestored = 0;
  if (Array.isArray(parsed.bookmarks)) {
    for (const bm of parsed.bookmarks) {
      if (bm?.id && bm?.bookId) {
        await saveBookmark(bm);
        bookmarksRestored += 1;
      }
    }
  }

  let highlightsRestored = 0;
  if (Array.isArray(parsed.highlights)) {
    for (const hl of parsed.highlights) {
      if (hl?.id && hl?.bookId && hl?.quote) {
        await saveHighlight(hl);
        highlightsRestored += 1;
      }
    }
  }

  return {
    comicsRestored,
    bookmarksRestored,
    highlightsRestored,
    translationsRestored,
    missingFilesCount,
    appearance: parsed.appearance || DEFAULT_APPEARANCE_SETTINGS,
    readerComfort: parsed.readerComfort,
  };
}
