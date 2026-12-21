import { useCallback, useEffect, useState } from 'react';
import type { AppearanceSettings, WallpaperPreset } from '../types/comic';

const STORAGE_KEY = 'bacaansann_appearance_v1';

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  wallpaperPreset: 'warm-paper',
  customWallpaperUrl: null,
  wallpaperDim: 0,
  reduceColor: false,
};

function loadInitialSettings(): AppearanceSettings {
  if (typeof window === 'undefined') return DEFAULT_APPEARANCE_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    const validPresets: WallpaperPreset[] = [
      'warm-paper',
      'ivory-paper',
      'crisp-white',
      'pastel-glass',
      'dark-slate',
      'custom',
    ];
    const preset = validPresets.includes(parsed.wallpaperPreset as WallpaperPreset)
      ? (parsed.wallpaperPreset as WallpaperPreset)
      : 'warm-paper';

    const customUrl =
      typeof parsed.customWallpaperUrl === 'string' && parsed.customWallpaperUrl.startsWith('data:')
        ? parsed.customWallpaperUrl
        : null;

    return {
      wallpaperPreset: preset === 'custom' && !customUrl ? 'warm-paper' : preset,
      customWallpaperUrl: customUrl,
      wallpaperDim:
        typeof parsed.wallpaperDim === 'number' && !Number.isNaN(parsed.wallpaperDim)
          ? Math.min(75, Math.max(0, parsed.wallpaperDim))
          : DEFAULT_APPEARANCE_SETTINGS.wallpaperDim,
      reduceColor: Boolean(parsed.reduceColor),
    };
  } catch {
    return DEFAULT_APPEARANCE_SETTINGS;
  }
}

export async function processCustomWallpaperFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Silakan pilih file gambar (JPG, PNG, WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar wallpaper.'));
      el.src = objectUrl;
    });

    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 800) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas tidak tersedia di perangkat ini.');
    }

    ctx.fillStyle = '#F7F4EC';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    // Keep within safe localStorage limits (~1.8MB data URL max)
    if (dataUrl.length > 1_800_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.65);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function useAppearanceSettings(onError?: (message: string) => void) {
  const [settings, setSettings] = useState<AppearanceSettings>(loadInitialSettings);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      onError?.(
        'Ukuran gambar wallpaper terlalu besar untuk penyimpanan browser. Coba pilih gambar lain yang lebih ringan.'
      );
    }
  }, [settings, onError]);

  const setWallpaperPreset = useCallback((wallpaperPreset: WallpaperPreset) => {
    setSettings((prev) => ({
      ...prev,
      wallpaperPreset:
        wallpaperPreset === 'custom' && !prev.customWallpaperUrl ? prev.wallpaperPreset : wallpaperPreset,
    }));
  }, []);

  const setCustomWallpaper = useCallback((customWallpaperUrl: string) => {
    setSettings((prev) => ({
      ...prev,
      customWallpaperUrl,
      wallpaperPreset: 'custom',
    }));
  }, []);

  const clearCustomWallpaper = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      customWallpaperUrl: null,
      wallpaperPreset: prev.wallpaperPreset === 'custom' ? 'warm-paper' : prev.wallpaperPreset,
    }));
  }, []);

  const setWallpaperDim = useCallback((wallpaperDim: number) => {
    setSettings((prev) => ({
      ...prev,
      wallpaperDim: Math.min(75, Math.max(0, wallpaperDim)),
    }));
  }, []);

  const setReduceColor = useCallback((reduceColor: boolean) => {
    setSettings((prev) => ({ ...prev, reduceColor }));
  }, []);

  const toggleReduceColor = useCallback(() => {
    setSettings((prev) => ({ ...prev, reduceColor: !prev.reduceColor }));
  }, []);

  const resetAppearance = useCallback(() => {
    setSettings(DEFAULT_APPEARANCE_SETTINGS);
  }, []);

  const replaceAppearance = useCallback((next: Partial<AppearanceSettings>) => {
    const validPresets: WallpaperPreset[] = [
      'warm-paper',
      'ivory-paper',
      'crisp-white',
      'pastel-glass',
      'dark-slate',
      'custom',
    ];
    const preset = validPresets.includes(next.wallpaperPreset as WallpaperPreset)
      ? (next.wallpaperPreset as WallpaperPreset)
      : DEFAULT_APPEARANCE_SETTINGS.wallpaperPreset;
    const customUrl =
      typeof next.customWallpaperUrl === 'string' && next.customWallpaperUrl.startsWith('data:')
        ? next.customWallpaperUrl
        : null;
    setSettings({
      wallpaperPreset: preset === 'custom' && !customUrl ? 'warm-paper' : preset,
      customWallpaperUrl: customUrl,
      wallpaperDim:
        typeof next.wallpaperDim === 'number' && !Number.isNaN(next.wallpaperDim)
          ? Math.min(75, Math.max(0, next.wallpaperDim))
          : DEFAULT_APPEARANCE_SETTINGS.wallpaperDim,
      reduceColor: Boolean(next.reduceColor),
    });
  }, []);

  return {
    settings,
    setWallpaperPreset,
    setCustomWallpaper,
    clearCustomWallpaper,
    setWallpaperDim,
    setReduceColor,
    toggleReduceColor,
    resetAppearance,
    replaceAppearance,
  };
}
