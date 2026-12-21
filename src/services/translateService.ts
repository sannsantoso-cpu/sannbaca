import type { TranslateLanguageOption, TranslatedRegion } from '../types/comic';

export const TRANSLATE_LANGUAGES: TranslateLanguageOption[] = [
  { code: 'id', label: 'Indonesia', apiName: 'Indonesian' },
  { code: 'en', label: 'English', apiName: 'English' },
  { code: 'ms', label: 'Melayu', apiName: 'Malay' },
  { code: 'ja', label: 'Jepang', apiName: 'Japanese' },
  { code: 'ko', label: 'Korea', apiName: 'Korean' },
  { code: 'zh', label: 'Mandarin', apiName: 'Simplified Chinese' },
  { code: 'ar', label: 'Arab', apiName: 'Arabic' },
  { code: 'es', label: 'Spanyol', apiName: 'Spanish' },
];

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function imageUrlToBase64(
  url: string
): Promise<{ base64: string; mimeType: string }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Gagal memuat gambar halaman untuk dipindai.'));
    el.src = url;
  });

  const maxDim = 1024;
  const nw = img.naturalWidth || img.width || 800;
  const nh = img.naturalHeight || img.height || 1200;
  const scale = Math.min(1, maxDim / Math.max(nw, nh));
  const width = Math.max(1, Math.round(nw * scale));
  const height = Math.max(1, Math.round(nh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas tidak tersedia di perangkat ini.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
  const commaIdx = dataUrl.indexOf(',');
  return {
    base64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
    mimeType: 'image/jpeg',
  };
}

export async function translateComicPageImage(
  pageUrl: string,
  targetLangApiName: string,
  signal?: AbortSignal,
  mode: 'fast' | 'accurate' = 'fast'
): Promise<TranslatedRegion[]> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Fitur terjemahan otomatis membutuhkan koneksi internet.');
  }

  const { base64, mimeType } = await imageUrlToBase64(pageUrl);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/translate-comic`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: base64,
        mimeType,
        targetLang: targetLangApiName,
        mode,
      }),
      signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new Error('Tidak dapat terhubung ke server terjemahan. Pastikan koneksi aktif.');
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Server terjemahan tidak merespons dengan format JSON.');
  }

  const payload = (await response.json()) as {
    regions?: TranslatedRegion[];
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || `Gagal menerjemahkan halaman (${response.status}).`);
  }

  return Array.isArray(payload.regions) ? payload.regions : [];
}

export async function translateChapterHtml(
  html: string,
  targetLangApiName: string,
  signal?: AbortSignal
): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Fitur terjemahan otomatis membutuhkan koneksi internet.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return html;

  const candidates = Array.from(
    root.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption')
  ).filter((el) => {
    // Skip elements that contain nested block candidates so we don't double-replace
    if (el.querySelector('p, h1, h2, h3, h4, h5, h6, blockquote')) return false;
    return (el.textContent || '').trim().length > 0;
  });

  if (candidates.length === 0) {
    const fallbackText = (root.textContent || '').trim();
    if (!fallbackText) return html;
    const translated = await requestTextTranslations([fallbackText], targetLangApiName, signal);
    return `<p>${escapeHtml(translated[0] || fallbackText)}</p>`;
  }

  // Translate in batches of 75 blocks to handle long chapters cleanly
  const batchSize = 75;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const texts = batch.map((el) => (el.textContent || '').trim());
    const translated = await requestTextTranslations(texts, targetLangApiName, signal);
    batch.forEach((el, idx) => {
      if (translated[idx]) {
        el.textContent = translated[idx];
      }
    });
  }

  return root.innerHTML;
}

async function requestTextTranslations(
  segments: string[],
  targetLangApiName: string,
  signal?: AbortSignal
): Promise<string[]> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/translate-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        segments,
        targetLang: targetLangApiName,
      }),
      signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new Error('Tidak dapat terhubung ke server terjemahan. Pastikan koneksi aktif.');
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Server terjemahan tidak merespons dengan format JSON.');
  }

  const payload = (await response.json()) as {
    translations?: string[];
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || `Gagal menerjemahkan teks (${response.status}).`);
  }

  return Array.isArray(payload.translations) ? payload.translations : segments;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
