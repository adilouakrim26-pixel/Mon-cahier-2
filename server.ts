import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_ADMIN_EMAILS = ['siiirawdiii@gmail.com', 'adilouakrim26@gmail.com'];
const envAdmins = (process.env.ADMIN_EMAILS || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
const ADMIN_EMAILS = new Set([...DEFAULT_ADMIN_EMAILS, ...envAdmins]);

// Lightweight in-memory sliding-window rate limiter (zero external deps)
const rateBuckets = new Map<string, number[]>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(key) || [];
  const active = prev.filter((ts) => now - ts < windowMs);
  if (active.length >= maxRequests) {
    rateBuckets.set(key, active);
    return false;
  }
  active.push(now);
  rateBuckets.set(key, active);
  if (rateBuckets.size > 2000) {
    for (const [k, vals] of rateBuckets.entries()) {
      const kept = vals.filter((ts) => now - ts < windowMs);
      if (kept.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, kept);
    }
  }
  return true;
}

const PDF_FETCH_TIMEOUT_MS = 15_000;

let firebaseProjectId = 'gen-lang-client-0908229091';
try {
  const cfgRaw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
  const cfg = JSON.parse(cfgRaw) as { projectId?: string };
  if (typeof cfg.projectId === 'string' && cfg.projectId.trim()) {
    firebaseProjectId = cfg.projectId.trim();
  }
} catch {
  // Keep default configured projectId
}

// Cached Google public X.509 certs for zero-dependency Firebase ID token verification
let cachedCerts: { keys: Record<string, string>; expiresAtMs: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCerts.expiresAtMs) {
    return cachedCerts.keys;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Impossible de vérifier la session Firebase.');
  }
  const keys = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 3600) : 300;
  cachedCerts = { keys, expiresAtMs: now + maxAgeSec * 1000 };
  return keys;
}

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const rem = padded.length % 4;
  return Buffer.from(rem === 0 ? padded : padded + '='.repeat(4 - rem), 'base64');
}

interface VerifiedUserClaims {
  uid: string;
  email: string;
}

async function verifyFirebaseUserToken(req: Request): Promise<VerifiedUserClaims | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

    const certs = await getFirebasePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const validSig = verifier.verify(certPem, base64UrlToBuffer(parts[2]));
    if (!validSig) return null;

    const payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      exp?: number;
      iat?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== firebaseProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (typeof payload.sub !== 'string' || !payload.sub) return null;

    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    return { uid: payload.sub, email: payload.email_verified ? email : '' };
  } catch {
    return null;
  }
}

async function verifyFirebaseAdminToken(req: Request): Promise<VerifiedUserClaims | null> {
  const user = await verifyFirebaseUserToken(req);
  if (!user || !user.email || !ADMIN_EMAILS.has(user.email)) return null;
  return user;
}

function isAllowedPdfHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'drive.google.com' ||
    host === 'docs.google.com' ||
    host === 'drive.usercontent.google.com' ||
    host.endsWith('.googleusercontent.com') ||
    host === 'firebasestorage.googleapis.com' ||
    host === 'storage.googleapis.com' ||
    host.endsWith('.um6ss.ma')
  );
}

function extractDriveFileId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase();
  if (host !== 'drive.google.com' && host !== 'docs.google.com') return null;
  const pathMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (pathMatch?.[1]) return pathMatch[1];
  const idParam = parsed.searchParams.get('id');
  if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) return idParam;
  return null;
}

const MAX_PROXY_PDF_BYTES = 25 * 1024 * 1024;

function bufferHasPdfHeader(buf: Buffer): number {
  const scanLimit = Math.min(buf.length - 5, 1024);
  for (let i = 0; i <= scanLimit; i++) {
    if (
      buf[i] === 0x25 &&
      buf[i + 1] === 0x50 &&
      buf[i + 2] === 0x44 &&
      buf[i + 3] === 0x46 &&
      buf[i + 4] === 0x2d
    ) {
      return i;
    }
  }
  return -1;
}

const QCU_RESPONSE_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      questionType: { type: 'string', enum: ['QCU'] },
      difficulty: { type: 'string', enum: ['Facile', 'Moyen', 'Difficile'] },
      prompt: { type: 'string' },
      options: {
        type: 'array',
        items: { type: 'string' },
        minItems: 4,
        maxItems: 4,
      },
      correctIndices: {
        type: 'array',
        items: { type: 'integer' },
        minItems: 1,
        maxItems: 1,
      },
      explanation: { type: 'string' },
    },
    required: ['questionType', 'difficulty', 'prompt', 'options', 'correctIndices', 'explanation'],
    additionalProperties: false,
  },
} as const;

function sanitizeShortText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function isQuotaError(err: unknown): boolean {
  const status = (err as { status?: number; code?: number })?.status;
  const code = (err as { code?: string | number })?.code;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    status === 429 ||
    code === 429 ||
    code === 'RESOURCE_EXHAUSTED' ||
    /429|resource_exhausted|quota|rate.?limit/i.test(msg)
  );
}

async function createServer() {
  const app = express();
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/fetch-pdf', async (req: Request, res: Response) => {
    const user = await verifyFirebaseUserToken(req);
    if (!user) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }

    if (!checkRateLimit(`pdf:${user.uid}`, 30, 60_000)) {
      res.status(429).json({ error: 'Trop de requêtes PDF. Réessayez dans une minute.' });
      return;
    }

    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'URL PDF invalide.' });
      return;
    }

    if (parsed.protocol !== 'https:' || !isAllowedPdfHost(parsed.hostname)) {
      res.status(403).json({ error: 'Domaine PDF non autorisé.' });
      return;
    }

    const driveId = extractDriveFileId(parsed);
    const candidateUrls = driveId
      ? [
          `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveId)}&export=download&confirm=t`,
          `https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(driveId)}`,
        ]
      : [parsed.toString()];

    for (const targetUrl of candidateUrls) {
      try {
        const upstream = await fetch(targetUrl, {
          redirect: 'follow',
          headers: { 'User-Agent': 'Mozilla/5.0 MonCahierPDF/1.0' },
          signal: AbortSignal.timeout(PDF_FETCH_TIMEOUT_MS),
        });
        if (!upstream.ok) continue;

        const lenHeader = Number(upstream.headers.get('content-length') || '0');
        if (lenHeader > MAX_PROXY_PDF_BYTES) {
          res.status(413).json({ error: 'Fichier PDF trop volumineux (>25 Mo).' });
          return;
        }

        const arrBuf = await upstream.arrayBuffer();
        if (arrBuf.byteLength > MAX_PROXY_PDF_BYTES) {
          res.status(413).json({ error: 'Fichier PDF trop volumineux (>25 Mo).' });
          return;
        }

        const buf = Buffer.from(arrBuf);
        const hdrIdx = bufferHasPdfHeader(buf);
        if (hdrIdx >= 0) {
          const cleanPdf = hdrIdx > 0 ? buf.subarray(hdrIdx) : buf;
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Cache-Control', 'private, max-age=3600');
          res.send(cleanPdf);
          return;
        }

        // Handle Google Drive confirmation HTML token if returned
        const ctype = upstream.headers.get('content-type') || '';
        if (driveId && ctype.includes('text/html')) {
          const html = buf.toString('utf8', 0, Math.min(buf.length, 32768));
          const confirmMatch = html.match(/name="confirm"\s+value="([^"]+)"/i);
          const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
          if (confirmMatch?.[1]) {
            const confirmUrl = new URL('https://drive.usercontent.google.com/download');
            confirmUrl.searchParams.set('id', driveId);
            confirmUrl.searchParams.set('export', 'download');
            confirmUrl.searchParams.set('confirm', confirmMatch[1]);
            if (uuidMatch?.[1]) confirmUrl.searchParams.set('uuid', uuidMatch[1]);

            const retry = await fetch(confirmUrl.toString(), {
              redirect: 'follow',
              headers: { 'User-Agent': 'Mozilla/5.0 MonCahierPDF/1.0' },
              signal: AbortSignal.timeout(PDF_FETCH_TIMEOUT_MS),
            });
            if (retry.ok) {
              const retryBuf = Buffer.from(await retry.arrayBuffer());
              const retryHdr = bufferHasPdfHeader(retryBuf);
              if (retryHdr >= 0 && retryBuf.byteLength <= MAX_PROXY_PDF_BYTES) {
                const cleanRetry = retryHdr > 0 ? retryBuf.subarray(retryHdr) : retryBuf;
                res.setHeader('Content-Type', 'application/pdf');
                res.setHeader('Cache-Control', 'private, max-age=3600');
                res.send(cleanRetry);
                return;
              }
            }
          }
        }
      } catch {
        // Try next candidate
      }
    }

    res.status(422).json({
      error: driveId
        ? 'Fichier Google Drive privé ou impossible à télécharger directement.'
        : 'Le lien distant ne renvoie pas un PDF accessible.',
    });
  });

  app.post('/api/gemini/generate-qcu', async (req: Request, res: Response) => {
    const admin = await verifyFirebaseAdminToken(req);
    if (!admin) {
      res.status(403).json({
        error: 'Accès réservé aux administrateurs vérifiés.',
      });
      return;
    }

    if (!checkRateLimit(`ai:${admin.uid}`, 8, 60_000)) {
      res.status(429).json({
        error: 'Limite de génération atteinte temporairement. Patientez une minute.',
        isQuota: true,
      });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'Service de génération IA non configuré côté serveur (GEMINI_API_KEY manquante).',
        missingKey: true,
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const moduleTitle = sanitizeShortText(body.moduleTitle, 180) || 'Sciences infirmières IPS1';
    const lessonTitle = sanitizeShortText(body.lessonTitle, 220);
    if (!lessonTitle) {
      res.status(400).json({ error: 'Titre de leçon requis.' });
      return;
    }

    const lessonContent = sanitizeShortText(body.lessonContent, 6500);
    const rawCount = Number(body.count);
    const count = Number.isInteger(rawCount) ? Math.max(1, Math.min(25, rawCount)) : 20;

    const existingPrompts = Array.isArray(body.existingPrompts)
      ? body.existingPrompts
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .slice(0, 60)
          .map((p) => sanitizeShortText(p, 220))
      : [];

    const existingBlock =
      existingPrompts.length > 0
        ? `\n\nQuestions DÉJÀ EXISTANTES à ne PAS répéter ni paraphraser (aborde d'autres notions du cours) :\n${existingPrompts
            .map((p, idx) => `${idx + 1}. ${p}`)
            .join('\n')}`
        : '\n\nAucune question existante pour ce cours : couvre les notions clés de manière progressive.';

    const contentBlock = lessonContent
      ? `\n\nContenu / résumé du cours :\n${lessonContent}`
      : `\n\n(Pas de résumé texte détaillé stocké : appuie-toi sur le programme officiel IPS1 / UM6SS correspondant exactement au module et au titre du cours.)`;

    const systemInstruction = `Tu es un enseignant universitaire expert en sciences infirmières (programme IPS1 — UM6SS, Maroc).
Génère EXACTEMENT ${count} questions QCU de haute qualité pédagogique en français, strictement conformes aux règles suivantes :
- questionType : toujours "QCU"
- Exactement 4 propositions distinctes, réalistes et médicalement précises (options[0..3]), sans préfixe A./B./C./D.
- INTERDICTION d'options paresseuses : jamais "Toutes les réponses", "Aucune des réponses", "A et B", etc.
- correctIndices : tableau contenant EXACTEMENT 1 entier entre 0 et 3 (répartis les bonnes réponses équitablement entre 0, 1, 2 et 3 sur l'ensemble du lot)
- difficulty : varie entre "Facile", "Moyen" et "Difficile" (~35% Facile, ~45% Moyen, ~20% Difficile)
- Varie les angles testés : définitions, mécanismes, repères anatomiques/cliniques, erreurs fréquentes, conduites pratiques.
- explanation : claire, concise, pédagogique en français + courte astuce arabe/darija optionnelle (SANS aucun caractère '{' ou '}', <= 900 caractères). Exemple de format : "• B (Vrai) : explication concise. | ملاحظة قصيرة بالعربية."
- Évite toute répétition ou paraphrase des questions déjà existantes.
- Retourne UNIQUEMENT un tableau JSON valide correspondant au schéma.`;

    const promptInput = `Module : ${moduleTitle}
Cours cible : ${lessonTitle}${contentBlock}${existingBlock}

Produis maintenant ${count} nouveaux QCU distincts et rigoureux pour ce cours.`;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: promptInput,
          system_instruction: systemInstruction,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: QCU_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
          },
          store: false,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), 40_000)
        ),
      ]);

      let rawText = (interaction.output_text || '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Réponse IA vide.' });
        return;
      }

      const fenceMatch = rawText.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
      if (fenceMatch?.[1]) {
        rawText = fenceMatch[1].trim();
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        // Attempt clean JSON extraction if wrapped unexpectedly
        const start = rawText.indexOf('[');
        const end = rawText.lastIndexOf(']');
        if (start >= 0 && end > start) {
          parsed = JSON.parse(rawText.slice(start, end + 1));
        } else {
          throw new Error('Format JSON invalide retourné par Gemini.');
        }
      }

      const questions = Array.isArray(parsed)
        ? parsed
        : parsed &&
          typeof parsed === 'object' &&
          Array.isArray((parsed as { questions?: unknown[] }).questions)
        ? (parsed as { questions: unknown[] }).questions
        : [];

      res.json({
        questions,
        model: 'gemini-3.5-flash-lite',
        requestedCount: count,
      });
    } catch (err) {
      if (isQuotaError(err)) {
        res.status(429).json({
          error: 'Quota Gemini atteint temporairement. Pause automatique activée.',
          isQuota: true,
        });
        return;
      }
      const status = Number((err as { status?: number })?.status);
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (rawMsg === 'GEMINI_TIMEOUT') {
        res.status(504).json({
          error: 'Le serveur IA a mis trop de temps à répondre. Réessayez.',
        });
        return;
      }
      if (status === 404 || /404|not_found/i.test(rawMsg)) {
        console.error('Gemini model 404 error:', rawMsg);
        res.status(502).json({
          error: 'Modèle IA temporairement indisponible. Réessayez dans un instant.',
        });
        return;
      }
      if (status === 401 || status === 403 || /api key not valid|invalid api key/i.test(rawMsg)) {
        res.status(403).json({
          error: 'Clé Gemini invalide ou non autorisée côté serveur.',
          missingKey: true,
        });
        return;
      }
      console.error('Gemini QCU generation error:', rawMsg);
      res.status(500).json({
        error: 'Échec temporaire de la génération IA. Réessayez plus tard.',
      });
    }
  });

  app.get('/favicon.ico', (_req: Request, res: Response) => {
    const publicIcon = path.resolve(__dirname, 'public', 'pwa-192x192.png');
    const distIcon = path.resolve(__dirname, 'dist', 'pwa-192x192.png');
    const target = fs.existsSync(publicIcon) ? publicIcon : distIcon;
    if (fs.existsSync(target)) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(target);
      return;
    }
    res.status(204).end();
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '365d',
        immutable: true,
      })
    );
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mon Cahier server listening on http://0.0.0.0:${PORT}`);
  });
}

void createServer();
