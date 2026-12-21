export type ViewMode = 'single' | 'double' | 'webtoon';
export type ReadDirection = 'ltr' | 'rtl';
export type FitMode = 'height' | 'width' | 'original';
export type LibraryFilter = 'all' | 'reading' | 'finished';
export type LibrarySort = 'recent' | 'title' | 'progress' | 'format';
export type GridDensity = 'compact' | 'normal' | 'large';

export type BookKind = 'comic' | 'ebook';
export type EbookTheme = 'paper' | 'light' | 'dark' | 'amoled';
export type EbookLayoutMode = 'paginated' | 'scroll';
export type EbookFontFamily = 'serif' | 'sans';

export type WallpaperPreset =
  | 'warm-paper'
  | 'ivory-paper'
  | 'crisp-white'
  | 'pastel-glass'
  | 'dark-slate'
  | 'custom';

export interface AppearanceSettings {
  wallpaperPreset: WallpaperPreset;
  customWallpaperUrl: string | null;
  wallpaperDim: number;
  reduceColor: boolean;
}

export type TranslationTextKind = 'dialogue' | 'narration' | 'sfx';

export interface TranslatedRegion {
  original: string;
  translated: string;
  kind: TranslationTextKind;
  box_2d: [number, number, number, number];
}

export interface TranslateLanguageOption {
  code: string;
  label: string;
  apiName: string;
}

export interface ComicPage {
  name: string;
  url: string;
}

export interface EbookChapter {
  id: string;
  title: string;
  html: string;
}

export interface EbookDocument {
  title: string;
  author?: string;
  chapters: EbookChapter[];
  coverUrl?: string | null;
  assetUrls: string[];
}

export interface ComicRecord {
  id: string;
  title: string;
  author?: string;
  series?: string;
  format: string;
  kind?: BookKind;
  pageCount: number;
  lastPage: number;
  coverThumb: string | null;
  fileBlob?: Blob;
  isSample?: boolean;
  isFavorite?: boolean;
  needsFileRelink?: boolean;
  trashedAt?: number;
  updatedAt: number;
}

export type HighlightColor = 'amber' | 'emerald' | 'sky' | 'rose';

export interface CachedTranslationEntry {
  key: string; // `${bookId}:${kind}:${index}:${langCode}`
  bookId: string;
  kind: BookKind;
  index: number;
  langCode: string;
  regions?: TranslatedRegion[];
  html?: string;
  updatedAt: number;
}

export interface BookBookmark {
  id: string;
  bookId: string;
  kind: BookKind;
  index: number;
  subPage?: number;
  label: string;
  note?: string;
  createdAt: number;
}

export interface EbookHighlight {
  id: string;
  bookId: string;
  chapterIndex: number;
  quote: string;
  note?: string;
  color: HighlightColor;
  createdAt: number;
}

export interface ReaderComfortSettings {
  brightness: number; // 50..115 (%)
  warmth: number; // 0..60 (%)
}

export interface BackupComicEntry {
  id: string;
  title: string;
  author?: string;
  series?: string;
  format: string;
  kind?: BookKind;
  pageCount: number;
  lastPage: number;
  coverThumb: string | null;
  isSample?: boolean;
  isFavorite?: boolean;
  trashedAt?: number;
  updatedAt: number;
  embeddedFileDataUrl?: string | null;
  embeddedFileName?: string;
  embeddedFileType?: string;
}

export interface LibraryBackupPayload {
  app: 'SannBaca';
  version: 1;
  exportedAt: number;
  appearance: AppearanceSettings;
  readerComfort: ReaderComfortSettings;
  comics: BackupComicEntry[];
  translations: CachedTranslationEntry[];
  bookmarks: BookBookmark[];
  highlights: EbookHighlight[];
}

export interface ToastMessage {
  id: string;
  message: string;
  type: 'info' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export interface LoadingState {
  visible: boolean;
  title: string;
  subtitle: string;
  percent: number;
}
