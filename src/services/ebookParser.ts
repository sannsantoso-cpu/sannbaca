import JSZip from 'jszip';
import type { EbookChapter, EbookDocument } from '../types/comic';

type ProgressCallback = (title: string, subtitle: string, percent: number) => void;

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolvePath(baseDir: string, relPath: string): string {
  const cleanRel = relPath.split('#')[0].split('?')[0];
  if (!baseDir) return cleanRel.replace(/^\/+/, '');
  const parts = (baseDir + '/' + cleanRel).split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

function sanitizeAndResolveHtml(
  rawHtml: string,
  resolveAssetUrl?: (src: string) => string | null
): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  // Remove dangerous or non-content tags
  doc
    .querySelectorAll('script, style, iframe, object, embed, link, meta, base, form, input, button')
    .forEach((el) => el.remove());

  // Strip event handlers & javascript: URLs
  const all = doc.body.querySelectorAll('*');
  all.forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if (
        (name === 'href' || name === 'src' || name === 'xlink:href') &&
        /^javascript:/i.test(val)
      ) {
        el.removeAttribute(attr.name);
      }
    }

    if (el.tagName === 'IMG') {
      const src = el.getAttribute('src') || '';
      if (resolveAssetUrl && src && !src.startsWith('data:') && !src.startsWith('blob:')) {
        const resolved = resolveAssetUrl(src);
        if (resolved) {
          el.setAttribute('src', resolved);
        }
      }
      el.setAttribute('loading', 'lazy');
      el.removeAttribute('width');
      el.removeAttribute('height');
    }

    // Handle SVG <image xlink:href="..."> used as EPUB cover wrappers
    if (el.tagName.toLowerCase() === 'image') {
      const href = el.getAttribute('xlink:href') || el.getAttribute('href') || '';
      if (resolveAssetUrl && href && !href.startsWith('data:') && !href.startsWith('blob:')) {
        const resolved = resolveAssetUrl(href);
        if (resolved) {
          const img = doc.createElement('img');
          img.setAttribute('src', resolved);
          img.setAttribute('alt', 'Ilustrasi');
          el.closest('svg')?.replaceWith(img);
        }
      }
    }
  });

  return doc.body.innerHTML.trim();
}

export async function createTypographicCoverDataUrl(
  title: string,
  format: string,
  author?: string
): Promise<string | null> {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const palettes = [
      ['#24211E', '#D96B27', '#FDFBF7'],
      ['#1E293B', '#38BDF8', '#F8FAFC'],
      ['#2B1E1A', '#E07A5F', '#FDFBF7'],
      ['#1B3B2B', '#E9C46A', '#F9F7F1'],
      ['#2D1E3E', '#F4A261', '#FAF8F5'],
    ];
    let hash = 0;
    for (let i = 0; i < title.length; i++) hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
    const [bg, accent, fg] = palettes[hash % palettes.length];

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle spine & frame
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, 0, 22, canvas.height);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, canvas.width - 58, canvas.height - 72);

    ctx.fillStyle = accent;
    ctx.font = 'bold 18px monospace';
    ctx.fillText(format.toUpperCase(), 56, 82);

    // Title wrapping
    ctx.fillStyle = fg;
    ctx.font = 'bold 30px "Plus Jakarta Sans", sans-serif';
    const words = title.split(/\s+/);
    let line = '';
    let y = 175;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > canvas.width - 104 && line) {
        ctx.fillText(line, 56, y);
        line = word;
        y += 38;
        if (y > 390) break;
      } else {
        line = test;
      }
    }
    if (line && y <= 410) ctx.fillText(line, 56, y);

    if (author) {
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(author.slice(0, 28), 56, canvas.height - 74);
    }

    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  }
}

// ==================== EPUB PARSER ====================
export async function parseEPUB(
  file: Blob & { name?: string },
  onProgress: ProgressCallback
): Promise<EbookDocument> {
  onProgress('Membuka Buku EPUB...', file.name || 'EPUB', 10);
  const zip = await JSZip.loadAsync(file);

  const containerEntry = zip.file('META-INF/container.xml');
  if (!containerEntry) {
    throw new Error('File EPUB tidak valid (META-INF/container.xml tidak ditemukan).');
  }

  const containerXml = await containerEntry.async('text');
  const parser = new DOMParser();
  const containerDoc = parser.parseFromString(containerXml, 'application/xml');
  const rootfileEl = containerDoc.querySelector('rootfile');
  const opfPath = rootfileEl?.getAttribute('full-path');
  if (!opfPath) {
    throw new Error('Struktur OPF tidak ditemukan di dalam file EPUB.');
  }

  const opfEntry = zip.file(opfPath);
  if (!opfEntry) {
    throw new Error('File OPF EPUB tidak ditemukan.');
  }

  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
  const opfXml = await opfEntry.async('text');
  const opfDoc = parser.parseFromString(opfXml, 'application/xml');

  const rawTitle =
    opfDoc.querySelector('metadata title, dc\\:title')?.textContent?.trim() ||
    (file.name || 'Buku EPUB').replace(/\.epub$/i, '');
  const rawAuthor = opfDoc.querySelector('metadata creator, dc\\:creator')?.textContent?.trim();

  // Build manifest map
  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>();
  opfDoc.querySelectorAll('manifest > item').forEach((item) => {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    const mediaType = item.getAttribute('media-type') || '';
    const properties = item.getAttribute('properties') || '';
    if (id && href) {
      manifest.set(id, {
        href: resolvePath(opfDir, decodeURIComponent(href)),
        mediaType,
        properties,
      });
    }
  });

  // Extract all embedded images into blob URLs
  onProgress('Menyiapkan Gambar & Tata Letak...', rawTitle, 25);
  const assetMap = new Map<string, string>();
  const assetUrls: string[] = [];

  for (const [, entry] of manifest) {
    if (entry.mediaType.startsWith('image/')) {
      const zipFile = zip.file(entry.href);
      if (zipFile) {
        const blob = await zipFile.async('blob');
        const typedBlob = new Blob([blob], { type: entry.mediaType });
        const url = URL.createObjectURL(typedBlob);
        assetMap.set(entry.href, url);
        assetUrls.push(url);
      }
    }
  }

  // Locate cover image
  let coverUrl: string | null = null;
  const coverMetaId = opfDoc.querySelector('metadata meta[name="cover"]')?.getAttribute('content');
  if (coverMetaId && manifest.has(coverMetaId)) {
    coverUrl = assetMap.get(manifest.get(coverMetaId)!.href) || null;
  }
  if (!coverUrl) {
    for (const [, entry] of manifest) {
      if (entry.properties.includes('cover-image') || /cover/i.test(entry.href)) {
        if (assetMap.has(entry.href)) {
          coverUrl = assetMap.get(entry.href) || null;
          break;
        }
      }
    }
  }
  if (!coverUrl && assetUrls.length > 0) {
    coverUrl = assetUrls[0];
  }

  // Parse NCX or NAV chapter titles
  const tocTitles = new Map<string, string>();
  for (const [, entry] of manifest) {
    if (entry.mediaType === 'application/x-dtbncx+xml' || entry.href.endsWith('.ncx')) {
      const ncxText = await zip.file(entry.href)?.async('text');
      if (ncxText) {
        const ncxDoc = parser.parseFromString(ncxText, 'application/xml');
        const ncxDir = entry.href.includes('/')
          ? entry.href.slice(0, entry.href.lastIndexOf('/'))
          : '';
        ncxDoc.querySelectorAll('navPoint').forEach((np) => {
          const label = np.querySelector('navLabel > text')?.textContent?.trim();
          const src = np.querySelector('content')?.getAttribute('src');
          if (label && src) {
            tocTitles.set(resolvePath(ncxDir, decodeURIComponent(src)), label);
          }
        });
      }
    } else if (entry.properties.includes('nav')) {
      const navText = await zip.file(entry.href)?.async('text');
      if (navText) {
        const navDoc = parser.parseFromString(navText, 'text/html');
        const navDir = entry.href.includes('/')
          ? entry.href.slice(0, entry.href.lastIndexOf('/'))
          : '';
        navDoc.querySelectorAll('nav a[href]').forEach((a) => {
          const label = a.textContent?.trim();
          const href = a.getAttribute('href');
          if (label && href) {
            tocTitles.set(resolvePath(navDir, decodeURIComponent(href)), label);
          }
        });
      }
    }
  }

  // Load spine chapters
  const spineRefs = Array.from(opfDoc.querySelectorAll('spine > itemref'));
  const chapters: EbookChapter[] = [];

  for (let i = 0; i < spineRefs.length; i++) {
    const idref = spineRefs[i].getAttribute('idref');
    if (!idref || !manifest.has(idref)) continue;
    const item = manifest.get(idref)!;
    const chapterFile = zip.file(item.href);
    if (!chapterFile) continue;

    const rawHtml = await chapterFile.async('text');
    const chapterDir = item.href.includes('/')
      ? item.href.slice(0, item.href.lastIndexOf('/'))
      : '';

    const html = sanitizeAndResolveHtml(rawHtml, (src) => {
      const resolved = resolvePath(chapterDir, decodeURIComponent(src));
      return assetMap.get(resolved) || null;
    });

    if (!html) continue;

    const tempDoc = parser.parseFromString(html, 'text/html');
    const heading = tempDoc.querySelector('h1, h2, h3, title')?.textContent?.trim();
    const chapterTitle =
      tocTitles.get(item.href) || heading || `Bagian ${chapters.length + 1}`;

    chapters.push({
      id: `ch_${i}`,
      title: chapterTitle,
      html,
    });

    if (i % 3 === 0 || i === spineRefs.length - 1) {
      onProgress(
        'Memuat Bab EPUB...',
        `Bagian ${i + 1} dari ${spineRefs.length}`,
        30 + Math.round(((i + 1) / spineRefs.length) * 70)
      );
    }
  }

  if (chapters.length === 0) {
    throw new Error('Tidak ada teks atau bab yang dapat dibaca di dalam file EPUB ini.');
  }

  return {
    title: rawTitle,
    author: rawAuthor,
    chapters,
    coverUrl,
    assetUrls,
  };
}

// ==================== FB2 PARSER ====================
export async function parseFB2(
  file: Blob & { name?: string },
  onProgress: ProgressCallback
): Promise<EbookDocument> {
  onProgress('Membuka Buku FB2...', file.name || 'FB2', 20);
  let xmlText = '';
  const lower = (file.name || '').toLowerCase();

  if (lower.endsWith('.zip') || lower.endsWith('.fb2.zip')) {
    const zip = await JSZip.loadAsync(file);
    const fb2Entry = Object.values(zip.files).find(
      (f) => !f.dir && f.name.toLowerCase().endsWith('.fb2')
    );
    if (!fb2Entry) throw new Error('File .fb2 tidak ditemukan di dalam arsip.');
    xmlText = await fb2Entry.async('text');
  } else {
    xmlText = await file.text();
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  const title =
    doc.querySelector('description title-info book-title')?.textContent?.trim() ||
    (file.name || 'Buku FB2').replace(/(\.fb2)?(\.zip)?$/i, '');

  const firstName =
    doc.querySelector('description title-info author first-name')?.textContent?.trim() || '';
  const lastName =
    doc.querySelector('description title-info author last-name')?.textContent?.trim() || '';
  const author = `${firstName} ${lastName}`.trim() || undefined;

  // Binary images
  const binaryMap = new Map<string, string>();
  const assetUrls: string[] = [];
  doc.querySelectorAll('binary').forEach((bin) => {
    const id = bin.getAttribute('id');
    const contentType = bin.getAttribute('content-type') || 'image/jpeg';
    const b64 = (bin.textContent || '').replace(/\s+/g, '');
    if (id && b64) {
      try {
        const byteChars = atob(b64);
        const bytes = new Uint8Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) bytes[i] = byteChars.charCodeAt(i);
        const blob = new Blob([bytes], { type: contentType });
        const url = URL.createObjectURL(blob);
        binaryMap.set(id, url);
        binaryMap.set(`#${id}`, url);
        assetUrls.push(url);
      } catch {
        // skip corrupt binary image
      }
    }
  });

  let coverUrl: string | null = null;
  const coverHref =
    doc.querySelector('description title-info coverpage image')?.getAttribute('l:href') ||
    doc.querySelector('description title-info coverpage image')?.getAttribute('xlink:href') ||
    doc.querySelector('description title-info coverpage image')?.getAttribute('href');
  if (coverHref && binaryMap.has(coverHref)) {
    coverUrl = binaryMap.get(coverHref) || null;
  }

  onProgress('Menyiapkan Bab FB2...', title, 65);

  const renderFb2Node = (node: Element): string => {
    const tag = node.tagName.toLowerCase();
    if (tag === 'title') {
      return `<h2>${escapeHtml(node.textContent?.trim() || '')}</h2>`;
    }
    if (tag === 'subtitle') {
      return `<h3>${escapeHtml(node.textContent?.trim() || '')}</h3>`;
    }
    if (tag === 'p') {
      let inner = '';
      node.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          inner += escapeHtml(child.textContent || '');
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          const el = child as Element;
          const ctag = el.tagName.toLowerCase();
          const txt = escapeHtml(el.textContent || '');
          if (ctag === 'emphasis') inner += `<em>${txt}</em>`;
          else if (ctag === 'strong') inner += `<strong>${txt}</strong>`;
          else inner += txt;
        }
      });
      return `<p>${inner}</p>`;
    }
    if (tag === 'empty-line') return '<br />';
    if (tag === 'epigraph' || tag === 'cite') {
      const inner = Array.from(node.children).map(renderFb2Node).join('');
      return `<blockquote>${inner}</blockquote>`;
    }
    if (tag === 'poem' || tag === 'stanza') {
      return `<div class="my-4 italic">${Array.from(node.children).map(renderFb2Node).join('')}</div>`;
    }
    if (tag === 'v') return `<p class="mb-1">${escapeHtml(node.textContent || '')}</p>`;
    if (tag === 'image') {
      const href =
        node.getAttribute('l:href') ||
        node.getAttribute('xlink:href') ||
        node.getAttribute('href') ||
        '';
      const url = binaryMap.get(href);
      return url ? `<img src="${url}" alt="Ilustrasi" />` : '';
    }
    if (tag === 'section') {
      return Array.from(node.children).map(renderFb2Node).join('');
    }
    return `<p>${escapeHtml(node.textContent || '')}</p>`;
  };

  const body = doc.querySelector('body');
  const sections = body ? Array.from(body.querySelectorAll(':scope > section')) : [];
  const chapters: EbookChapter[] = [];

  if (sections.length > 0) {
    sections.forEach((sec, idx) => {
      const secTitle =
        sec.querySelector(':scope > title')?.textContent?.trim() || `Bab ${idx + 1}`;
      const html = renderFb2Node(sec);
      if (html.trim()) {
        chapters.push({ id: `fb2_${idx}`, title: secTitle, html });
      }
    });
  } else if (body) {
    const html = Array.from(body.children).map(renderFb2Node).join('');
    chapters.push({ id: 'fb2_0', title, html });
  }

  if (chapters.length === 0) {
    throw new Error('Isi buku FB2 kosong atau tidak terbaca.');
  }

  return { title, author, chapters, coverUrl, assetUrls };
}

// ==================== MOBI / AZW / AZW3 / PRC PARSER ====================
function decompressPalmDOC(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < input.length) {
    const byte = input[i++];
    if (byte === 0) {
      out.push(0);
    } else if (byte >= 1 && byte <= 8) {
      for (let j = 0; j < byte && i < input.length; j++) {
        out.push(input[i++]);
      }
    } else if (byte >= 0x09 && byte <= 0x7f) {
      out.push(byte);
    } else if (byte >= 0x80 && byte <= 0xbf) {
      if (i >= input.length) break;
      const next = input[i++];
      const pair = ((byte << 8) | next) & 0x3fff;
      const dist = pair >> 3;
      const len = (pair & 0x07) + 3;
      for (let j = 0; j < len; j++) {
        const pos = out.length - dist;
        out.push(pos >= 0 && pos < out.length ? out[pos] : 0x20);
      }
    } else {
      out.push(0x20);
      out.push(byte ^ 0x80);
    }
  }
  return new Uint8Array(out);
}

export async function parseMOBI(
  file: Blob & { name?: string },
  onProgress: ProgressCallback
): Promise<EbookDocument> {
  onProgress('Membuka Buku Kindle (MOBI/AZW)...', file.name || 'MOBI', 15);
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  if (bytes.length < 78) {
    throw new Error('File MOBI/AZW terlalu kecil atau rusak.');
  }

  const numRecords = view.getUint16(76, false);
  if (numRecords < 2 || 78 + numRecords * 8 > bytes.length) {
    throw new Error('Header PalmDB pada file MOBI/AZW tidak valid.');
  }

  const recordOffsets: number[] = [];
  for (let i = 0; i < numRecords; i++) {
    recordOffsets.push(view.getUint32(78 + i * 8, false));
  }

  const getRecord = (idx: number): Uint8Array => {
    const start = recordOffsets[idx];
    const end = idx + 1 < recordOffsets.length ? recordOffsets[idx + 1] : bytes.length;
    return bytes.slice(start, end);
  };

  const rec0 = getRecord(0);
  if (rec0.length < 16) throw new Error('Header PalmDOC tidak valid.');
  const r0View = new DataView(rec0.buffer, rec0.byteOffset, rec0.byteLength);

  const compression = r0View.getUint16(0, false);
  const textRecordCount = r0View.getUint16(8, false);
  const encryptionType = r0View.getUint16(12, false);

  if (encryptionType !== 0) {
    throw new Error('File MOBI/AZW ini dilindungi DRM sehingga tidak dapat dibuka.');
  }
  if (compression === 17480) {
    throw new Error(
      'File MOBI menggunakan kompresi HuffCDic. Konversi ke EPUB/CBZ atau gunakan MOBI PalmDOC standar.'
    );
  }
  if (compression !== 1 && compression !== 2) {
    throw new Error(`Kompresi MOBI tidak dikenal (${compression}).`);
  }

  let title = (file.name || 'Buku Kindle').replace(/\.(mobi|azw3?|prc)$/i, '');
  let author: string | undefined;
  let encoding = 'utf-8';
  let firstImageRecord = -1;
  let coverOffset = -1;

  // Parse MOBI header if present
  if (rec0.length >= 132 && new TextDecoder().decode(rec0.slice(16, 20)) === 'MOBI') {
    const mobiHeaderLen = r0View.getUint32(20, false);
    const textEncoding = r0View.getUint32(28, false);
    if (textEncoding === 1252) encoding = 'windows-1252';
    const fullTitleOffset = r0View.getUint32(84, false);
    const fullTitleLen = r0View.getUint32(88, false);
    if (fullTitleOffset > 0 && fullTitleOffset + fullTitleLen <= rec0.length) {
      const decodedTitle = new TextDecoder(encoding)
        .decode(rec0.slice(fullTitleOffset, fullTitleOffset + fullTitleLen))
        .trim();
      if (decodedTitle) title = decodedTitle;
    }
    if (rec0.length >= 112) {
      firstImageRecord = r0View.getUint32(108, false);
    }

    const exthFlags = rec0.length >= 132 ? r0View.getUint32(128, false) : 0;
    const exthStart = 16 + mobiHeaderLen;
    if ((exthFlags & 0x40) !== 0 && exthStart + 12 <= rec0.length) {
      const magic = new TextDecoder().decode(rec0.slice(exthStart, exthStart + 4));
      if (magic === 'EXTH') {
        const exthCount = r0View.getUint32(exthStart + 8, false);
        let pos = exthStart + 12;
        for (let i = 0; i < exthCount && pos + 8 <= rec0.length; i++) {
          const recType = r0View.getUint32(pos, false);
          const recLen = r0View.getUint32(pos + 4, false);
          if (recLen < 8 || pos + recLen > rec0.length) break;
          const payload = rec0.slice(pos + 8, pos + recLen);
          if (recType === 100 && !author) {
            author = new TextDecoder(encoding).decode(payload).trim();
          } else if (recType === 503) {
            const updatedTitle = new TextDecoder(encoding).decode(payload).trim();
            if (updatedTitle) title = updatedTitle;
          } else if (recType === 201 && payload.length >= 4) {
            coverOffset = new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0, false);
          }
          pos += recLen;
        }
      }
    }
  }

  onProgress('Mendekode Teks MOBI/AZW...', title, 45);

  const chunks: Uint8Array[] = [];
  let totalLen = 0;
  for (let i = 1; i <= textRecordCount && i < numRecords; i++) {
    const raw = getRecord(i);
    const decoded = compression === 2 ? decompressPalmDOC(raw) : raw;
    chunks.push(decoded);
    totalLen += decoded.length;
  }

  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  let htmlString = new TextDecoder(encoding, { fatal: false }).decode(merged);

  // Extract embedded image records
  const imageUrls: string[] = [];
  if (firstImageRecord > 0 && firstImageRecord < numRecords) {
    for (let idx = firstImageRecord; idx < numRecords; idx++) {
      const rec = getRecord(idx);
      if (rec.length < 4) {
        imageUrls.push('');
        continue;
      }
      let mime = '';
      if (rec[0] === 0xff && rec[1] === 0xd8) mime = 'image/jpeg';
      else if (rec[0] === 0x89 && rec[1] === 0x50) mime = 'image/png';
      else if (rec[0] === 0x47 && rec[1] === 0x49) mime = 'image/gif';
      if (mime) {
        imageUrls.push(URL.createObjectURL(new Blob([new Uint8Array(rec)], { type: mime })));
      } else {
        imageUrls.push('');
      }
    }
  }

  const validImageUrls = imageUrls.filter(Boolean);
  const coverUrl =
    coverOffset >= 0 && imageUrls[coverOffset]
      ? imageUrls[coverOffset]
      : validImageUrls[0] || null;

  // Replace <img recindex="N">
  htmlString = htmlString.replace(/recindex=["']?(\d+)["']?/gi, (_, numStr) => {
    const idx = Math.max(0, Number(numStr) - 1);
    const url = imageUrls[idx];
    return url ? `src="${url}"` : '';
  });

  onProgress('Menyusun Bab...', title, 80);

  // Split by <mbp:pagebreak> or fallback chunks
  const rawParts = htmlString
    .split(/<mbp:pagebreak\s*\/?>/i)
    .map((p) => sanitizeAndResolveHtml(p))
    .filter(Boolean);

  const chapters: EbookChapter[] =
    rawParts.length > 0
      ? rawParts.map((html, idx) => {
          const doc = new DOMParser().parseFromString(html, 'text/html');
          const h = doc.querySelector('h1, h2, h3')?.textContent?.trim();
          return {
            id: `mobi_${idx}`,
            title: h || `Bagian ${idx + 1}`,
            html,
          };
        })
      : [{ id: 'mobi_0', title, html: sanitizeAndResolveHtml(htmlString) }];

  return {
    title,
    author,
    chapters,
    coverUrl,
    assetUrls: validImageUrls,
  };
}

// ==================== TXT / MARKDOWN / HTML / RTF PARSER ====================
export async function parseTextBook(
  file: Blob & { name?: string },
  format: 'TXT' | 'MD' | 'HTML' | 'RTF',
  onProgress: ProgressCallback
): Promise<EbookDocument> {
  onProgress(`Membuka Buku ${format}...`, file.name || format, 35);
  const title = (file.name || `Buku ${format}`).replace(/\.(txt|md|markdown|html?|rtf)$/i, '');
  const rawText = await file.text();

  if (format === 'HTML') {
    const doc = new DOMParser().parseFromString(rawText, 'text/html');
    const docTitle = doc.querySelector('title')?.textContent?.trim() || title;
    const clean = sanitizeAndResolveHtml(rawText);
    return {
      title: docTitle,
      chapters: [{ id: 'html_0', title: docTitle, html: clean || `<p>${escapeHtml(rawText)}</p>` }],
      coverUrl: null,
      assetUrls: [],
    };
  }

  if (format === 'MD') {
    const lines = rawText.replace(/\r\n/g, '\n').split('\n');
    const chapters: EbookChapter[] = [];
    let currentTitle = title;
    let buffer: string[] = [];

    const flush = () => {
      const mdBody = buffer.join('\n').trim();
      if (!mdBody) return;
      const html = markdownToHtml(mdBody);
      chapters.push({
        id: `md_${chapters.length}`,
        title: currentTitle,
        html,
      });
      buffer = [];
    };

    for (const line of lines) {
      const h1Match = line.match(/^#\s+(.+)$/);
      if (h1Match && buffer.length > 0) {
        flush();
        currentTitle = h1Match[1].trim();
      } else if (h1Match && chapters.length === 0 && buffer.length === 0) {
        currentTitle = h1Match[1].trim();
      }
      buffer.push(line);
    }
    flush();

    return {
      title,
      chapters:
        chapters.length > 0
          ? chapters
          : [{ id: 'md_0', title, html: markdownToHtml(rawText) }],
      coverUrl: null,
      assetUrls: [],
    };
  }

  if (format === 'RTF') {
    const plain = stripRtf(rawText);
    return buildChaptersFromPlainText(title, plain);
  }

  return buildChaptersFromPlainText(title, rawText);
}

function markdownToHtml(md: string): string {
  const escaped = escapeHtml(md);
  const blocks = escaped.split(/\n{2,}/);
  return blocks
    .map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return '';
      if (trimmed.startsWith('### ')) return `<h3>${inlineMd(trimmed.slice(4))}</h3>`;
      if (trimmed.startsWith('## ')) return `<h2>${inlineMd(trimmed.slice(3))}</h2>`;
      if (trimmed.startsWith('# ')) return `<h1>${inlineMd(trimmed.slice(2))}</h1>`;
      if (trimmed.startsWith('&gt; ')) {
        return `<blockquote>${inlineMd(trimmed.replace(/^&gt;\s?/gm, ''))}</blockquote>`;
      }
      if (/^[-*]\s+/.test(trimmed)) {
        const items = trimmed
          .split('\n')
          .map((l) => `<li>${inlineMd(l.replace(/^[-*]\s+/, ''))}</li>`)
          .join('');
        return `<ul>${items}</ul>`;
      }
      if (/^---+$/.test(trimmed)) return '<hr />';
      return `<p>${inlineMd(trimmed).replace(/\n/g, '<br />')}</p>`;
    })
    .join('\n');
}

function inlineMd(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function stripRtf(rtf: string): string {
  // Strip header groups like fonttbl, colortbl, stylesheet, info
  let text = rtf.replace(/\{\\(fonttbl|colortbl|stylesheet|info|pict|object)[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, '');
  text = text.replace(/\\par\b\s?/g, '\n\n');
  text = text.replace(/\\line\b\s?/g, '\n');
  text = text.replace(/\\tab\b\s?/g, '\t');
  text = text.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  text = text.replace(/\\u(-?\d+)\??/g, (_, code) => {
    const n = Number(code);
    return String.fromCharCode(n < 0 ? n + 65536 : n);
  });
  text = text.replace(/\\[a-zA-Z]+-?\d*\s?/g, '');
  text = text.replace(/[{}]/g, '');
  return text.trim();
}

function buildChaptersFromPlainText(title: string, text: string): EbookDocument {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  const paragraphs = normalized.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  const chapters: EbookChapter[] = [];
  const PARAS_PER_CHAPTER = 45;

  for (let i = 0; i < paragraphs.length; i += PARAS_PER_CHAPTER) {
    const slice = paragraphs.slice(i, i + PARAS_PER_CHAPTER);
    const firstLine = slice[0].trim();
    const looksLikeHeading =
      /^(bab|chapter|bagian|prolog|epilog)\b/i.test(firstLine) && firstLine.length < 70;
    const chTitle = looksLikeHeading
      ? firstLine
      : chapters.length === 0
        ? title
        : `Bagian ${chapters.length + 1}`;
    const html = slice
      .map((p, idx) =>
        idx === 0 && looksLikeHeading
          ? `<h2>${escapeHtml(p.trim())}</h2>`
          : `<p>${escapeHtml(p.trim()).replace(/\n/g, '<br />')}</p>`
      )
      .join('\n');
    chapters.push({ id: `txt_${chapters.length}`, title: chTitle, html });
  }

  if (chapters.length === 0) {
    chapters.push({ id: 'txt_0', title, html: `<p>${escapeHtml(normalized)}</p>` });
  }

  return { title, chapters, coverUrl: null, assetUrls: [] };
}
