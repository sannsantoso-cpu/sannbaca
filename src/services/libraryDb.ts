import type {
  BookBookmark,
  CachedTranslationEntry,
  ComicRecord,
  EbookHighlight,
} from '../types/comic';

const DB_NAME = 'BacaanSannLibraryDB';
const DB_VERSION = 2;
const STORE_COMICS = 'comics';
const STORE_TRANSLATIONS = 'translations';
const STORE_BOOKMARKS = 'bookmarks';
const STORE_HIGHLIGHTS = 'highlights';

const memoryComics = new Map<string, ComicRecord>();
const memoryTranslations = new Map<string, CachedTranslationEntry>();
const memoryBookmarks = new Map<string, BookBookmark>();
const memoryHighlights = new Map<string, EbookHighlight>();

function loadImageElement(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function openLibraryDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB tidak tersedia'));
        return;
      }
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        try {
          const db = (event.target as IDBOpenDBRequest).result;
          if (!db.objectStoreNames.contains(STORE_COMICS)) {
            const store = db.createObjectStore(STORE_COMICS, { keyPath: 'id' });
            store.createIndex('updatedAt', 'updatedAt', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_TRANSLATIONS)) {
            const trStore = db.createObjectStore(STORE_TRANSLATIONS, { keyPath: 'key' });
            trStore.createIndex('bookId', 'bookId', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_BOOKMARKS)) {
            const bmStore = db.createObjectStore(STORE_BOOKMARKS, { keyPath: 'id' });
            bmStore.createIndex('bookId', 'bookId', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_HIGHLIGHTS)) {
            const hlStore = db.createObjectStore(STORE_HIGHLIGHTS, { keyPath: 'id' });
            hlStore.createIndex('bookId', 'bookId', { unique: false });
          }
        } catch (err) {
          reject(err);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Gagal membuka IndexedDB'));
    } catch (err) {
      reject(err);
    }
  });
}

export async function createCoverThumbnailDataUrl(imageUrl: string): Promise<string | null> {
  try {
    const img = await loadImageElement(imageUrl);
    if (!img) return null;
    const canvas = document.createElement('canvas');
    const targetW = 320;
    const ratio = img.naturalHeight && img.naturalWidth ? img.naturalHeight / img.naturalWidth : 1.45;
    canvas.width = targetW;
    canvas.height = Math.round(targetW * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  }
}

export async function saveComicToLibrary(record: ComicRecord): Promise<ComicRecord> {
  memoryComics.set(record.id, { ...record });
  try {
    const db = await openLibraryDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_COMICS, 'readwrite');
      tx.objectStore(STORE_COMICS).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    return record;
  }
}

export async function getAllComicsFromLibrary(): Promise<ComicRecord[]> {
  try {
    const db = await openLibraryDB();
    const dbItems = await new Promise<ComicRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_COMICS, 'readonly');
      const req = tx.objectStore(STORE_COMICS).getAll();
      req.onsuccess = () => resolve((req.result as ComicRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    dbItems.forEach((item) => memoryComics.set(item.id, item));
    dbItems.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return dbItems;
  } catch {
    const memList = Array.from(memoryComics.values());
    memList.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return memList;
  }
}

export async function getComicRecordById(id: string): Promise<ComicRecord | null> {
  try {
    const db = await openLibraryDB();
    const rec = await new Promise<ComicRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_COMICS, 'readonly');
      const req = tx.objectStore(STORE_COMICS).get(id);
      req.onsuccess = () => resolve((req.result as ComicRecord) || null);
      req.onerror = () => reject(req.error);
    });
    if (rec) return rec;
  } catch {
    // fallback below
  }
  return memoryComics.get(id) || null;
}

export async function deleteComicFromLibrary(id: string): Promise<void> {
  memoryComics.delete(id);
  for (const [key, val] of memoryTranslations.entries()) {
    if (val.bookId === id) memoryTranslations.delete(key);
  }
  for (const [key, val] of memoryBookmarks.entries()) {
    if (val.bookId === id) memoryBookmarks.delete(key);
  }
  for (const [key, val] of memoryHighlights.entries()) {
    if (val.bookId === id) memoryHighlights.delete(key);
  }

  try {
    const db = await openLibraryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(
        [STORE_COMICS, STORE_TRANSLATIONS, STORE_BOOKMARKS, STORE_HIGHLIGHTS],
        'readwrite'
      );
      tx.objectStore(STORE_COMICS).delete(id);

      const deleteByBookId = (storeName: string) => {
        const store = tx.objectStore(storeName);
        if (!store.indexNames.contains('bookId')) return;
        const req = store.index('bookId').openCursor(IDBKeyRange.only(id));
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
      };

      deleteByBookId(STORE_TRANSLATIONS);
      deleteByBookId(STORE_BOOKMARKS);
      deleteByBookId(STORE_HIGHLIGHTS);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore fallback
  }
}

export async function moveComicsToTrash(ids: string[]): Promise<number> {
  const now = Date.now();
  let count = 0;
  for (const id of ids) {
    const rec = await getComicRecordById(id);
    if (!rec || rec.trashedAt) continue;
    rec.trashedAt = now;
    await saveComicToLibrary(rec);
    count += 1;
  }
  return count;
}

export async function restoreComicsFromTrash(ids: string[]): Promise<number> {
  let count = 0;
  for (const id of ids) {
    const rec = await getComicRecordById(id);
    if (!rec || !rec.trashedAt) continue;
    delete rec.trashedAt;
    await saveComicToLibrary(rec);
    count += 1;
  }
  return count;
}

export async function deleteComicsPermanently(ids: string[]): Promise<number> {
  let count = 0;
  for (const id of ids) {
    await deleteComicFromLibrary(id);
    count += 1;
  }
  return count;
}

export async function toggleComicFavorite(id: string): Promise<boolean> {
  const rec = await getComicRecordById(id);
  if (!rec) return false;
  const nextVal = !rec.isFavorite;
  rec.isFavorite = nextVal;
  await saveComicToLibrary(rec);
  return nextVal;
}

export async function setComicsFavorite(ids: string[], isFavorite: boolean): Promise<number> {
  let count = 0;
  for (const id of ids) {
    const rec = await getComicRecordById(id);
    if (!rec) continue;
    rec.isFavorite = isFavorite;
    await saveComicToLibrary(rec);
    count += 1;
  }
  return count;
}

export async function setComicsSeries(ids: string[], series: string): Promise<number> {
  const cleaned = series.trim();
  let count = 0;
  for (const id of ids) {
    const rec = await getComicRecordById(id);
    if (!rec) continue;
    rec.series = cleaned || undefined;
    await saveComicToLibrary(rec);
    count += 1;
  }
  return count;
}

export async function setComicsProgress(
  ids: string[],
  mode: 'finished' | 'reset'
): Promise<number> {
  const now = Date.now();
  let count = 0;
  for (const id of ids) {
    const rec = await getComicRecordById(id);
    if (!rec) continue;
    if (mode === 'finished') {
      rec.lastPage = Math.max(0, (rec.pageCount || 1) - 1);
    } else {
      rec.lastPage = 0;
    }
    rec.updatedAt = now;
    await saveComicToLibrary(rec);
    count += 1;
  }
  return count;
}

export async function updateComicCover(id: string, coverThumb: string | null): Promise<void> {
  const rec = await getComicRecordById(id);
  if (!rec) return;
  rec.coverThumb = coverThumb;
  await saveComicToLibrary(rec);
}

// ==================== PERSISTENT TRANSLATION CACHE ====================

export async function saveTranslationCache(entry: CachedTranslationEntry): Promise<void> {
  memoryTranslations.set(entry.key, entry);
  try {
    const db = await openLibraryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_TRANSLATIONS, 'readwrite');
      tx.objectStore(STORE_TRANSLATIONS).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // fallback in memory
  }
}

export async function getTranslationsForBook(bookId: string): Promise<CachedTranslationEntry[]> {
  try {
    const db = await openLibraryDB();
    const list = await new Promise<CachedTranslationEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_TRANSLATIONS, 'readonly');
      const req = tx.objectStore(STORE_TRANSLATIONS).index('bookId').getAll(IDBKeyRange.only(bookId));
      req.onsuccess = () => resolve((req.result as CachedTranslationEntry[]) || []);
      req.onerror = () => reject(req.error);
    });
    list.forEach((item) => memoryTranslations.set(item.key, item));
    return list;
  } catch {
    return Array.from(memoryTranslations.values()).filter((item) => item.bookId === bookId);
  }
}

export async function getAllTranslations(): Promise<CachedTranslationEntry[]> {
  try {
    const db = await openLibraryDB();
    return await new Promise<CachedTranslationEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_TRANSLATIONS, 'readonly');
      const req = tx.objectStore(STORE_TRANSLATIONS).getAll();
      req.onsuccess = () => resolve((req.result as CachedTranslationEntry[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return Array.from(memoryTranslations.values());
  }
}

// ==================== BOOKMARKS ====================

export async function saveBookmark(bookmark: BookBookmark): Promise<BookBookmark> {
  memoryBookmarks.set(bookmark.id, bookmark);
  try {
    const db = await openLibraryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
      tx.objectStore(STORE_BOOKMARKS).put(bookmark);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // fallback
  }
  return bookmark;
}

export async function getBookmarksForBook(bookId: string): Promise<BookBookmark[]> {
  try {
    const db = await openLibraryDB();
    const list = await new Promise<BookBookmark[]>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKMARKS, 'readonly');
      const req = tx.objectStore(STORE_BOOKMARKS).index('bookId').getAll(IDBKeyRange.only(bookId));
      req.onsuccess = () => resolve((req.result as BookBookmark[]) || []);
      req.onerror = () => reject(req.error);
    });
    list.forEach((item) => memoryBookmarks.set(item.id, item));
    list.sort((a, b) => a.index - b.index || (a.subPage || 0) - (b.subPage || 0));
    return list;
  } catch {
    return Array.from(memoryBookmarks.values())
      .filter((item) => item.bookId === bookId)
      .sort((a, b) => a.index - b.index || (a.subPage || 0) - (b.subPage || 0));
  }
}

export async function getAllBookmarks(): Promise<BookBookmark[]> {
  try {
    const db = await openLibraryDB();
    return await new Promise<BookBookmark[]>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKMARKS, 'readonly');
      const req = tx.objectStore(STORE_BOOKMARKS).getAll();
      req.onsuccess = () => resolve((req.result as BookBookmark[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return Array.from(memoryBookmarks.values());
  }
}

export async function deleteBookmark(id: string): Promise<void> {
  memoryBookmarks.delete(id);
  try {
    const db = await openLibraryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
      tx.objectStore(STORE_BOOKMARKS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

// ==================== EBOOK HIGHLIGHTS ====================

export async function saveHighlight(highlight: EbookHighlight): Promise<EbookHighlight> {
  memoryHighlights.set(highlight.id, highlight);
  try {
    const db = await openLibraryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HIGHLIGHTS, 'readwrite');
      tx.objectStore(STORE_HIGHLIGHTS).put(highlight);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // fallback
  }
  return highlight;
}

export async function getHighlightsForBook(bookId: string): Promise<EbookHighlight[]> {
  try {
    const db = await openLibraryDB();
    const list = await new Promise<EbookHighlight[]>((resolve, reject) => {
      const tx = db.transaction(STORE_HIGHLIGHTS, 'readonly');
      const req = tx.objectStore(STORE_HIGHLIGHTS).index('bookId').getAll(IDBKeyRange.only(bookId));
      req.onsuccess = () => resolve((req.result as EbookHighlight[]) || []);
      req.onerror = () => reject(req.error);
    });
    list.forEach((item) => memoryHighlights.set(item.id, item));
    list.sort((a, b) => a.chapterIndex - b.chapterIndex || b.createdAt - a.createdAt);
    return list;
  } catch {
    return Array.from(memoryHighlights.values())
      .filter((item) => item.bookId === bookId)
      .sort((a, b) => a.chapterIndex - b.chapterIndex || b.createdAt - a.createdAt);
  }
}

export async function getAllHighlights(): Promise<EbookHighlight[]> {
  try {
    const db = await openLibraryDB();
    return await new Promise<EbookHighlight[]>((resolve, reject) => {
      const tx = db.transaction(STORE_HIGHLIGHTS, 'readonly');
      const req = tx.objectStore(STORE_HIGHLIGHTS).getAll();
      req.onsuccess = () => resolve((req.result as EbookHighlight[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return Array.from(memoryHighlights.values());
  }
}

export async function deleteHighlight(id: string): Promise<void> {
  memoryHighlights.delete(id);
  try {
    const db = await openLibraryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HIGHLIGHTS, 'readwrite');
      tx.objectStore(STORE_HIGHLIGHTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function getLibraryStorageStats(): Promise<{
  comicsCount: number;
  bookmarksCount: number;
  highlightsCount: number;
  translationsCount: number;
}> {
  const [comics, bookmarks, highlights, translations] = await Promise.all([
    getAllComicsFromLibrary(),
    getAllBookmarks(),
    getAllHighlights(),
    getAllTranslations(),
  ]);
  return {
    comicsCount: comics.length,
    bookmarksCount: bookmarks.length,
    highlightsCount: highlights.length,
    translationsCount: translations.length,
  };
}
