import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createExtractorFromData } from 'node-unrar-js/esm/index.esm.js';
import { Archive } from 'libarchive.js';
import {
  parseEPUB,
  parseFB2,
  parseMOBI,
  parseTextBook,
} from './ebookParser';
import type { ComicPage, EbookDocument } from '../types/comic';

export const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;

type ProgressCallback = (title: string, subtitle: string, percent: number) => void;

export type ExtractedBookResult =
  | { kind: 'comic'; format: string; title: string; pages: ComicPage[] }
  | { kind: 'ebook'; format: string; title: string; author?: string; ebook: EbookDocument };

let cachedUnrarWasm: ArrayBuffer | null = null;
let libarchiveInitialized = false;

async function getUnrarWasmBinary(): Promise<ArrayBuffer> {
  if (cachedUnrarWasm) return cachedUnrarWasm;
  const res = await fetch('/wasm/unrar.wasm');
  if (!res.ok) {
    throw new Error('Gagal memuat modul unrar.wasm lokal.');
  }
  cachedUnrarWasm = await res.arrayBuffer();
  return cachedUnrarWasm;
}

function ensureLibarchiveInit() {
  if (!libarchiveInitialized) {
    Archive.init({
      workerUrl: '/libarchive/worker-bundle.js',
    });
    libarchiveInitialized = true;
  }
}

function naturalSort(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

function getMimeType(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
    avif: 'image/avif',
  };
  return map[ext] || 'image/jpeg';
}

export type DetectedFormat =
  | 'zip'
  | 'epub'
  | 'rar'
  | 'pdf'
  | '7z'
  | 'tar'
  | 'fb2'
  | 'mobi'
  | 'azw'
  | 'azw3'
  | 'prc'
  | 'txt'
  | 'md'
  | 'html'
  | 'rtf'
  | 'image'
  | 'unknown';

export async function detectBookFormat(file: Blob & { name?: string }): Promise<DetectedFormat> {
  const lower = (file.name || '').toLowerCase();

  // Check explicit text/ebook extensions first when unambiguous
  if (lower.endsWith('.epub')) return 'epub';
  if (lower.endsWith('.fb2') || lower.endsWith('.fb2.zip')) return 'fb2';
  if (lower.endsWith('.azw3')) return 'azw3';
  if (lower.endsWith('.azw')) return 'azw';
  if (lower.endsWith('.mobi')) return 'mobi';
  if (lower.endsWith('.prc')) return 'prc';
  if (lower.endsWith('.txt')) return 'txt';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'md';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.rtf')) return 'rtf';
  if (IMAGE_EXT_REGEX.test(lower)) return 'image';

  // Inspect magic bytes (handles misnamed .cbr that are actually ZIP/7z, etc.)
  const slice = file.slice(0, 68);
  const buffer = await slice.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // ZIP / CBZ / EPUB: PK\x03\x04 or PK\x05\x06 or PK\x07\x08
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return 'zip';
  }
  // RAR4 / RAR5: Rar!\x1A\x07
  if (bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21) {
    return 'rar';
  }
  // PDF: %PDF
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'pdf';
  }
  // 7Z: 37 7A BC AF 27 1C
  if (bytes[0] === 0x37 && bytes[1] === 0x7a && bytes[2] === 0xbc && bytes[3] === 0xaf) {
    return '7z';
  }
  // MOBI/PalmDOC header at offset 60: BOOKMOBI or TEXtREAd
  if (bytes.length >= 68) {
    const palmType = new TextDecoder().decode(bytes.slice(60, 68));
    if (palmType === 'BOOKMOBI' || palmType === 'TEXtREAd') {
      return 'mobi';
    }
  }
  // TAR: ustar at 257
  if (file.size > 265) {
    const tarSig = new TextDecoder().decode(await file.slice(257, 262).arrayBuffer());
    if (tarSig === 'ustar') return 'tar';
  }
  // RTF: {\rtf
  const headText = new TextDecoder().decode(bytes.slice(0, 32)).trimStart();
  if (headText.startsWith('{\\rtf')) return 'rtf';
  if (headText.startsWith('<?xml') && headText.includes('FictionBook')) return 'fb2';
  if (/^<(?:!doctype\s+html|html)/i.test(headText)) return 'html';

  // Fallback to extension
  if (lower.endsWith('.cbz') || lower.endsWith('.zip')) return 'zip';
  if (lower.endsWith('.cbr') || lower.endsWith('.rar')) return 'rar';
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.cb7') || lower.endsWith('.7z')) return '7z';
  if (lower.endsWith('.cbt') || lower.endsWith('.tar')) return 'tar';

  return 'unknown';
}

async function extractCBZ(file: Blob & { name?: string }, onProgress: ProgressCallback): Promise<ComicPage[]> {
  onProgress('Mengekstrak Arsip CBZ...', file.name || 'Komik', 10);
  const zip = await JSZip.loadAsync(file);
  const imageEntries: JSZip.JSZipObject[] = [];

  zip.forEach((relativePath, zipEntry) => {
    if (!zipEntry.dir && !relativePath.startsWith('__MACOSX/') && IMAGE_EXT_REGEX.test(relativePath)) {
      imageEntries.push(zipEntry);
    }
  });

  if (imageEntries.length === 0) {
    throw new Error('Tidak ditemukan file gambar di dalam arsip CBZ/ZIP ini.');
  }

  imageEntries.sort(naturalSort);

  const extracted: ComicPage[] = [];
  for (let i = 0; i < imageEntries.length; i++) {
    const entry = imageEntries[i];
    const blob = await entry.async('blob');
    const typedBlob = new Blob([blob], { type: getMimeType(entry.name) });
    extracted.push({
      name: entry.name,
      url: URL.createObjectURL(typedBlob),
    });

    if (i % 4 === 0 || i === imageEntries.length - 1) {
      const pct = 15 + Math.round(((i + 1) / imageEntries.length) * 85);
      onProgress('Mengekstrak Arsip CBZ...', `Halaman ${i + 1} dari ${imageEntries.length}`, pct);
    }
  }

  return extracted;
}

async function extractRARWithNodeUnrar(
  file: Blob & { name?: string },
  onProgress: ProgressCallback
): Promise<ComicPage[]> {
  onProgress('Memuat Mesin CBR (UnRAR)...', file.name || 'CBR', 15);
  const [wasmBinary, data] = await Promise.all([getUnrarWasmBinary(), file.arrayBuffer()]);

  onProgress('Mengekstrak Arsip CBR...', 'Membaca daftar halaman RAR', 35);
  const extractor = await createExtractorFromData({ wasmBinary, data });
  const { files } = extractor.extract({
    files: (header) =>
      !header.flags.directory &&
      !header.name.startsWith('__MACOSX/') &&
      IMAGE_EXT_REGEX.test(header.name),
  });

  const entries: Array<{ name: string; bytes: Uint8Array }> = [];
  for (const item of files) {
    if (item.extraction) {
      entries.push({
        name: item.fileHeader.name,
        bytes: item.extraction,
      });
    }
  }

  if (entries.length === 0) {
    throw new Error('Tidak ditemukan file gambar di dalam arsip CBR/RAR ini.');
  }

  entries.sort(naturalSort);

  return entries.map((item, idx) => {
    const pct = 45 + Math.round(((idx + 1) / entries.length) * 55);
    onProgress('Menyiapkan Halaman CBR...', `Halaman ${idx + 1} dari ${entries.length}`, pct);
    const copy = new Uint8Array(item.bytes);
    const blob = new Blob([copy], { type: getMimeType(item.name) });
    return {
      name: item.name,
      url: URL.createObjectURL(blob),
    };
  });
}

async function extractWithLibarchive(
  file: Blob & { name?: string },
  label: string,
  onProgress: ProgressCallback
): Promise<ComicPage[]> {
  onProgress(`Memuat Ekstraktor ${label}...`, file.name || label, 20);
  ensureLibarchiveInit();

  const fileObj =
    file instanceof File
      ? file
      : new File([file], file.name || `archive.${label.toLowerCase()}`, {
          type: 'application/octet-stream',
        });

  const archive = await Archive.open(fileObj);
  onProgress(`Mengekstrak ${label}...`, 'Membaca isi arsip', 45);
  const obj = await archive.extractFiles();

  const flatFiles: Array<{ name: string; fileObj: File }> = [];
  function traverse(node: Record<string, unknown>, pathPrefix = '') {
    for (const key in node) {
      if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
      const val = node[key];
      const currentPath = pathPrefix ? `${pathPrefix}/${key}` : key;
      if (val instanceof File) {
        if (!currentPath.startsWith('__MACOSX/') && IMAGE_EXT_REGEX.test(val.name)) {
          flatFiles.push({ name: currentPath, fileObj: val });
        }
      } else if (val && typeof val === 'object') {
        traverse(val as Record<string, unknown>, currentPath);
      }
    }
  }
  traverse(obj as Record<string, unknown>);
  await archive.close().catch(() => {});

  if (flatFiles.length === 0) {
    throw new Error(`Tidak ditemukan file gambar di dalam arsip ${label} ini.`);
  }

  flatFiles.sort(naturalSort);

  return flatFiles.map((item, idx) => {
    const pct = 50 + Math.round(((idx + 1) / flatFiles.length) * 50);
    onProgress(`Menyiapkan Halaman ${label}...`, `Halaman ${idx + 1} dari ${flatFiles.length}`, pct);
    return {
      name: item.name,
      url: URL.createObjectURL(item.fileObj),
    };
  });
}

async function extractCBR(file: Blob & { name?: string }, onProgress: ProgressCallback): Promise<ComicPage[]> {
  try {
    return await extractRARWithNodeUnrar(file, onProgress);
  } catch (primaryErr) {
    try {
      return await extractWithLibarchive(file, 'CBR', onProgress);
    } catch {
      throw primaryErr instanceof Error
        ? primaryErr
        : new Error('Gagal mengekstrak file CBR/RAR. Pastikan file tidak rusak atau terenkripsi.');
    }
  }
}

async function extractTARNative(file: Blob & { name?: string }, onProgress: ProgressCallback): Promise<ComicPage[]> {
  onProgress('Mengekstrak Arsip CBT/TAR...', file.name || 'CBT', 25);
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const entries: Array<{ name: string; bytes: Uint8Array }> = [];
  let offset = 0;

  while (offset + 512 <= bytes.length) {
    const header = bytes.slice(offset, offset + 512);
    if (header.every((b) => b === 0)) break;

    const rawName = new TextDecoder().decode(header.slice(0, 100)).replace(/\0.*$/, '');
    const prefix = new TextDecoder().decode(header.slice(345, 500)).replace(/\0.*$/, '');
    const fullName = prefix ? `${prefix}/${rawName}` : rawName;
    const sizeStr = new TextDecoder().decode(header.slice(124, 136)).replace(/\0.*$/, '').trim();
    const size = parseInt(sizeStr, 8) || 0;
    const typeFlag = header[156];

    offset += 512;
    if ((typeFlag === 0 || typeFlag === 48) && size > 0 && IMAGE_EXT_REGEX.test(fullName) && !fullName.startsWith('__MACOSX/')) {
      entries.push({
        name: fullName,
        bytes: bytes.slice(offset, offset + size),
      });
    }
    offset += Math.ceil(size / 512) * 512;
  }

  if (entries.length === 0) {
    return await extractWithLibarchive(file, 'CBT', onProgress);
  }

  entries.sort(naturalSort);
  return entries.map((item, idx) => {
    onProgress('Menyiapkan Halaman CBT...', `Halaman ${idx + 1} dari ${entries.length}`, 50 + Math.round(((idx + 1) / entries.length) * 50));
    return {
      name: item.name,
      url: URL.createObjectURL(new Blob([new Uint8Array(item.bytes)], { type: getMimeType(item.name) })),
    };
  });
}

async function extractPDF(file: Blob & { name?: string }, onProgress: ProgressCallback): Promise<ComicPage[]> {
  onProgress('Membuka PDF...', file.name || 'Buku', 5);
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

  const pdf = await pdfjsLib.getDocument({
    data: await file.arrayBuffer(),
  }).promise;

  const pages: ComicPage[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(1800 / base.width, 2800 / base.height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (blob) {
      pages.push({ name: `page-${n}.jpg`, url: URL.createObjectURL(blob) });
    }
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
    onProgress('Menyiapkan Halaman PDF...', `Halaman ${n} dari ${pdf.numPages}`, Math.round((n / pdf.numPages) * 100));
  }
  await pdf.cleanup();
  return pages;
}

export async function extractBookContent(
  file: Blob & { name?: string },
  onProgress: ProgressCallback
): Promise<ExtractedBookResult> {
  const format = await detectBookFormat(file);
  const rawName = file.name || 'Buku';
  const cleanTitle = rawName.replace(
    /\.(cbz|cbr|cb7|cbt|zip|rar|7z|tar|pdf|epub|fb2|mobi|azw3?|prc|txt|md|markdown|html?|rtf)$/i,
    ''
  );

  // Check if a ZIP is actually an EPUB or FB2.zip
  if (format === 'zip') {
    const zip = await JSZip.loadAsync(file);
    if (zip.file('META-INF/container.xml')) {
      const ebook = await parseEPUB(file, onProgress);
      return { kind: 'ebook', format: 'EPUB', title: ebook.title || cleanTitle, author: ebook.author, ebook };
    }
    const fb2Inside = Object.values(zip.files).find((f) => !f.dir && f.name.toLowerCase().endsWith('.fb2'));
    if (fb2Inside) {
      const ebook = await parseFB2(file, onProgress);
      return { kind: 'ebook', format: 'FB2', title: ebook.title || cleanTitle, author: ebook.author, ebook };
    }
    const pages = await extractCBZ(file, onProgress);
    return { kind: 'comic', format: 'CBZ', title: cleanTitle, pages };
  }

  if (format === 'epub') {
    const ebook = await parseEPUB(file, onProgress);
    return { kind: 'ebook', format: 'EPUB', title: ebook.title || cleanTitle, author: ebook.author, ebook };
  }
  if (format === 'fb2') {
    const ebook = await parseFB2(file, onProgress);
    return { kind: 'ebook', format: 'FB2', title: ebook.title || cleanTitle, author: ebook.author, ebook };
  }
  if (format === 'mobi' || format === 'azw' || format === 'azw3' || format === 'prc') {
    const ebook = await parseMOBI(file, onProgress);
    return {
      kind: 'ebook',
      format: format.toUpperCase(),
      title: ebook.title || cleanTitle,
      author: ebook.author,
      ebook,
    };
  }
  if (format === 'txt' || format === 'md' || format === 'html' || format === 'rtf') {
    const fmt = format.toUpperCase() as 'TXT' | 'MD' | 'HTML' | 'RTF';
    const ebook = await parseTextBook(file, fmt, onProgress);
    return { kind: 'ebook', format: fmt, title: ebook.title || cleanTitle, ebook };
  }

  if (format === 'rar') {
    return { kind: 'comic', format: 'CBR', title: cleanTitle, pages: await extractCBR(file, onProgress) };
  }
  if (format === '7z') {
    return {
      kind: 'comic',
      format: 'CB7',
      title: cleanTitle,
      pages: await extractWithLibarchive(file, 'CB7', onProgress),
    };
  }
  if (format === 'tar') {
    return { kind: 'comic', format: 'CBT', title: cleanTitle, pages: await extractTARNative(file, onProgress) };
  }
  if (format === 'pdf') {
    return { kind: 'comic', format: 'PDF', title: cleanTitle, pages: await extractPDF(file, onProgress) };
  }
  if (format === 'image') {
    return {
      kind: 'comic',
      format: 'IMG',
      title: cleanTitle,
      pages: [{ name: rawName, url: URL.createObjectURL(file) }],
    };
  }

  throw new Error(
    'Format file tidak dikenali. Mendukung CBZ, CBR, CB7, CBT, PDF, EPUB, MOBI, AZW/AZW3, FB2, TXT, MD, HTML, RTF, dan gambar.'
  );
}

export async function packImagesToCbz(files: File[]): Promise<File> {
  const zip = new JSZip();
  files.forEach((f) => zip.file(f.name, f));
  const blob = await zip.generateAsync({ type: 'blob' });
  const title = files[0].name.replace(IMAGE_EXT_REGEX, '');
  return new File([blob], `${title}.cbz`);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
) {
  const words = text.split(' ');
  let line = '';
  for (let n = 0; n < words.length; n++) {
    const testLine = line + words[n] + ' ';
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && n > 0) {
      ctx.fillText(line, x, y);
      line = words[n] + ' ';
      y += lineHeight;
    } else {
      line = testLine;
    }
  }
  ctx.fillText(line, x, y);
}

export async function buildSampleComicPages(onProgress: ProgressCallback): Promise<ComicPage[]> {
  onProgress('Membuat Komik Sampel...', 'Menggambar 6 halaman ilustrasi di Canvas', 25);

  const scenes = [
    {
      bg: '#1e1b4b',
      accent: '#f59e0b',
      title: 'SAMPUL: NEBULA DRIFTER',
      caption: 'EDISI #01 — BACAANSANN ORIGINAL',
      bubble: 'Geser sudut halaman dengan jari atau kursor untuk membuka buku!',
      planetColor: '#ec4899',
    },
    {
      bg: '#0f172a',
      accent: '#38bdf8',
      title: 'HALAMAN 02: SEKTOR ORION',
      caption: 'KAPAL PENJELAJAH TIBA DI STASIUN PERBATASAN.',
      bubble: 'Sensor mendeteksi sinyal kuno dari balik sabuk asteroid...',
      planetColor: '#22c55e',
    },
    {
      bg: '#172554',
      accent: '#a855f7',
      title: 'HALAMAN 03: GERBANG KRISTAL',
      caption: 'CAHAYA UNGU MENYELIMUTI ANJUNGAN KEMUDI.',
      bubble: 'Kapten, inti reaktor mulai beresonansi dengan gerbang itu!',
      planetColor: '#f97316',
    },
    {
      bg: '#18181b',
      accent: '#10b981',
      title: 'HALAMAN 04: ARSIP TERLUPAKAN',
      caption: 'DI DALAM MENARA OBSERVASI BINTANG.',
      bubble: 'Setiap lembar catatan ini menyimpan peta menuju dunia baru.',
      planetColor: '#eab308',
    },
    {
      bg: '#27272a',
      accent: '#fb7185',
      title: 'HALAMAN 05: LOMPATAN WARP',
      caption: 'KOORDINAT TERKUNCI. MESIN SIAP MELUNCUR.',
      bubble: 'Pegang erat—kita melintasi cakrawala sekarang!',
      planetColor: '#06b6d4',
    },
    {
      bg: '#1c1917',
      accent: '#D96B27',
      title: 'HALAMAN 06: BERSAMBUNG...',
      caption: 'TERIMA KASIH SUDAH MEMBACA DI BACAANSANN',
      bubble: 'Ketuk tombol Library di kiri atas untuk kembali ke rak jurnal!',
      planetColor: '#a855f7',
    },
  ];

  const generatedPages: ComicPage[] = [];

  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i];
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#FDFBF7';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = s.bg;
    ctx.fillRect(34, 34, canvas.width - 68, canvas.height - 68);

    for (let st = 0; st < 85; st++) {
      ctx.fillStyle = st % 3 === 0 ? '#ffffff' : 'rgba(255,255,255,0.5)';
      const sx = 50 + ((st * 173 + i * 97) % (canvas.width - 100));
      const sy = 50 + ((st * 293 + i * 61) % (canvas.height - 100));
      ctx.beginPath();
      ctx.arc(sx, sy, (st % 3) + 1.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = s.planetColor;
    ctx.beginPath();
    ctx.arc(620 - i * 45, 430 + i * 25, 165, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.ellipse(620 - i * 45, 430 + i * 25, 250, 56, -0.25, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = s.accent;
    ctx.fillRect(60, 62, canvas.width - 120, 74);
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 6;
    ctx.strokeRect(60, 62, canvas.width - 120, 74);

    ctx.fillStyle = '#09090b';
    ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(s.title, 84, 110);

    ctx.fillStyle = 'rgba(9, 9, 11, 0.88)';
    ctx.fillRect(60, 162, canvas.width - 120, 60);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(60, 162, canvas.width - 120, 60);

    ctx.fillStyle = '#f4f4f5';
    ctx.font = 'bold 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(s.caption, 84, 200);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(76, 860, canvas.width - 152, 230, 34);
    ctx.fill();
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 7;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(270, 860);
    ctx.lineTo(330, 770);
    ctx.lineTo(380, 860);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#09090b';
    ctx.font = 'bold 32px "Plus Jakarta Sans", sans-serif';
    wrapCanvasText(ctx, s.bubble, 114, 935, canvas.width - 228, 44);

    ctx.fillStyle = '#09090b';
    ctx.fillRect(canvas.width - 230, canvas.height - 135, 165, 64);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(`HAL ${i + 1}/6`, canvas.width - 208, canvas.height - 94);

    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
    if (blob) {
      generatedPages.push({
        name: `halaman_${String(i + 1).padStart(2, '0')}.jpg`,
        url: URL.createObjectURL(blob),
      });
    }
    onProgress('Membuat Komik Sampel...', `Halaman ${i + 1} dari ${scenes.length}`, 25 + Math.round(((i + 1) / scenes.length) * 75));
  }

  return generatedPages;
}
