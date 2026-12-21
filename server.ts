import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function createAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function clampBox(box: unknown): [number, number, number, number] {
  if (!Array.isArray(box) || box.length < 4) return [100, 100, 220, 400];
  const ymin = Math.max(0, Math.min(980, Number(box[0]) || 0));
  const xmin = Math.max(0, Math.min(980, Number(box[1]) || 0));
  const ymax = Math.max(ymin + 15, Math.min(1000, Number(box[2]) || ymin + 40));
  const xmax = Math.max(xmin + 15, Math.min(1000, Number(box[3]) || xmin + 80));
  return [ymin, xmin, ymax, xmax];
}

function formatApiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err || 'Terjadi kesalahan saat menerjemahkan.');
  const lower = msg.toLowerCase();
  if (lower.includes('403') || lower.includes('permission_denied') || lower.includes('api_key_invalid')) {
    return {
      status: 403,
      message: 'API key Gemini belum diatur atau tidak valid. Periksa menu Settings > Secrets.',
    };
  }
  if (lower.includes('429') || lower.includes('resource_exhausted')) {
    return {
      status: 429,
      message: 'Kuota terjemahan sementara penuh. Silakan tunggu sebentar lalu coba lagi.',
    };
  }
  return { status: 500, message: msg };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '14mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/translate-comic', async (req, res) => {
    const ai = createAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum tersedia di server. Periksa Settings > Secrets.',
      });
      return;
    }

    const { imageBase64, mimeType, targetLang, mode } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      targetLang?: string;
      mode?: 'fast' | 'accurate';
    };

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'Data gambar halaman tidak valid.' });
      return;
    }

    const safeMime =
      typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
    const langLabel =
      typeof targetLang === 'string' && targetLang.trim() ? targetLang.trim() : 'Indonesian';
    const useAccurate = mode === 'accurate';

    try {
      const interaction = await ai.interactions.create({
        model: useAccurate ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite',
        store: false,
        system_instruction:
          `Comic visual OCR translator. Detect speech bubbles, narration boxes, signs, and key SFX, read original text, and translate naturally into ${langLabel}. ` +
          `Return one entry per bubble with normalized [ymin, xmin, ymax, xmax] (0-1000). Return [] if no readable text.`,
        input: [
          {
            type: 'image',
            mime_type: safeMime,
            data: imageBase64,
          },
          {
            type: 'text',
            text: `Translate all comic text bubbles/boxes/SFX to ${langLabel}.`,
          },
        ],
        generation_config: {
          thinking_level: useAccurate ? 'low' : 'minimal',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              regions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    original: {
                      type: 'string',
                      description: 'Original detected text inside the bubble or box.',
                    },
                    translated: {
                      type: 'string',
                      description: `Natural translation in ${langLabel}.`,
                    },
                    kind: {
                      type: 'string',
                      enum: ['dialogue', 'narration', 'sfx'],
                      description: 'Type of comic text region.',
                    },
                    box_2d: {
                      type: 'array',
                      items: { type: 'number' },
                      description:
                        'Normalized bounding box [ymin, xmin, ymax, xmax] from 0 to 1000.',
                    },
                  },
                  required: ['original', 'translated', 'kind', 'box_2d'],
                },
              },
            },
            required: ['regions'],
          },
        },
      });

      const raw = interaction.output_text?.trim() || '{"regions":[]}';
      const parsed = JSON.parse(raw) as {
        regions?: Array<{
          original?: string;
          translated?: string;
          kind?: string;
          box_2d?: unknown;
        }>;
      };

      const regions = (parsed.regions || [])
        .filter((r) => typeof r.translated === 'string' && r.translated.trim().length > 0)
        .map((r) => ({
          original: String(r.original || '').trim(),
          translated: String(r.translated || '').trim(),
          kind:
            r.kind === 'narration' || r.kind === 'sfx' ? r.kind : ('dialogue' as const),
          box_2d: clampBox(r.box_2d),
        }));

      res.json({ regions });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/translate-text', async (req, res) => {
    const ai = createAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum tersedia di server. Periksa Settings > Secrets.',
      });
      return;
    }

    const { segments, targetLang } = req.body as {
      segments?: string[];
      targetLang?: string;
    };

    if (!Array.isArray(segments) || segments.length === 0) {
      res.status(400).json({ error: 'Teks bab tidak ditemukan.' });
      return;
    }

    const safeSegments = segments.slice(0, 120).map((s) => String(s || ''));
    const langLabel =
      typeof targetLang === 'string' && targetLang.trim() ? targetLang.trim() : 'Indonesian';

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        store: false,
        system_instruction:
          `Literary translator. Translate each string in the array naturally into ${langLabel}, keeping exact order and count.`,
        input: JSON.stringify({ targetLang: langLabel, segments: safeSegments }),
        generation_config: {
          thinking_level: 'minimal',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              translations: {
                type: 'array',
                items: { type: 'string' },
                description: `Translated strings in the exact same order and count as input segments.`,
              },
            },
            required: ['translations'],
          },
        },
      });

      const raw = interaction.output_text?.trim() || '{"translations":[]}';
      const parsed = JSON.parse(raw) as { translations?: unknown[] };
      const translations = safeSegments.map((orig, idx) => {
        const val = parsed.translations?.[idx];
        return typeof val === 'string' && val.trim() ? val.trim() : orig;
      });

      res.json({ translations });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('App build not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`BacaanSann server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
