import { useCallback, useState } from 'react';

const STORAGE_KEY = 'sannbaca_reading_stats_v1';

interface ReadingStatsState {
  lastReadDate: string | null; // YYYY-MM-DD local
  streak: number;
}

function getLocalDateKey(offsetDays = 0): string {
  const d = new Date();
  if (offsetDays !== 0) {
    d.setDate(d.getDate() + offsetDays);
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function loadStats(): ReadingStatsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { lastReadDate: null, streak: 0 };
    const parsed = JSON.parse(raw) as Partial<ReadingStatsState>;
    const last = typeof parsed.lastReadDate === 'string' ? parsed.lastReadDate : null;
    const rawStreak = typeof parsed.streak === 'number' && parsed.streak > 0 ? parsed.streak : 0;
    const today = getLocalDateKey(0);
    const yesterday = getLocalDateKey(-1);
    if (last !== today && last !== yesterday) {
      return { lastReadDate: last, streak: 0 };
    }
    return { lastReadDate: last, streak: rawStreak };
  } catch {
    return { lastReadDate: null, streak: 0 };
  }
}

export function useReadingStats() {
  const [stats, setStats] = useState<ReadingStatsState>(() => loadStats());

  const recordReadingActivity = useCallback(() => {
    const today = getLocalDateKey(0);
    const yesterday = getLocalDateKey(-1);

    setStats((prev) => {
      if (prev.lastReadDate === today && prev.streak > 0) return prev;
      const nextStreak = prev.lastReadDate === yesterday ? prev.streak + 1 : 1;
      const next: ReadingStatsState = { lastReadDate: today, streak: nextStreak };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  return { streak: stats.streak, recordReadingActivity };
}
