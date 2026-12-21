import { useCallback, useEffect, useState } from 'react';
import type { ReaderComfortSettings } from '../types/comic';

export const READER_COMFORT_STORAGE_KEY = 'bacaansann_reader_comfort_v1';

export const DEFAULT_READER_COMFORT: ReaderComfortSettings = {
  brightness: 100,
  warmth: 0,
};

function clampBrightness(val: unknown): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return DEFAULT_READER_COMFORT.brightness;
  return Math.min(115, Math.max(50, Math.round(val)));
}

function clampWarmth(val: unknown): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return DEFAULT_READER_COMFORT.warmth;
  return Math.min(60, Math.max(0, Math.round(val)));
}

export function loadInitialReaderComfort(): ReaderComfortSettings {
  if (typeof window === 'undefined') return DEFAULT_READER_COMFORT;
  try {
    const raw = window.localStorage.getItem(READER_COMFORT_STORAGE_KEY);
    if (!raw) return DEFAULT_READER_COMFORT;
    const parsed = JSON.parse(raw) as Partial<ReaderComfortSettings>;
    return {
      brightness: clampBrightness(parsed.brightness),
      warmth: clampWarmth(parsed.warmth),
    };
  } catch {
    return DEFAULT_READER_COMFORT;
  }
}

export function useReaderComfort() {
  const [comfort, setComfort] = useState<ReaderComfortSettings>(loadInitialReaderComfort);

  useEffect(() => {
    try {
      window.localStorage.setItem(READER_COMFORT_STORAGE_KEY, JSON.stringify(comfort));
    } catch {
      // ignore storage quota errors
    }
  }, [comfort]);

  const setBrightness = useCallback((brightness: number) => {
    setComfort((prev) => ({ ...prev, brightness: clampBrightness(brightness) }));
  }, []);

  const setWarmth = useCallback((warmth: number) => {
    setComfort((prev) => ({ ...prev, warmth: clampWarmth(warmth) }));
  }, []);

  const resetComfort = useCallback(() => {
    setComfort(DEFAULT_READER_COMFORT);
  }, []);

  const replaceComfort = useCallback((next: Partial<ReaderComfortSettings>) => {
    setComfort({
      brightness: clampBrightness(next.brightness),
      warmth: clampWarmth(next.warmth),
    });
  }, []);

  return {
    comfort,
    setBrightness,
    setWarmth,
    resetComfort,
    replaceComfort,
  };
}
