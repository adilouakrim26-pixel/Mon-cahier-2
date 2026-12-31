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
const ADMIN_EMAILS = new Set(['siiirawdiii@gmail.com', 'adilouakrim26@gmail.com']);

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

interface VerifiedAdminClaims {
  uid: string;
  email: string;
}

async function verifyFirebaseAdminToken(req: Request): Promise<VerifiedAdminClaims | null> {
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
    if (payload.email_verified !== true || typeof payload.email !== 'string') return null;

    const email = payload.email.trim().toLowerCase();
    if (!ADMIN_EMAILS.has(email)) return null;

    return { uid: payload.sub, email };
  } catch {
    return null;
  }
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
  app.use(express.json({ limit: '512kb' }));

  app.post('/api/gemini/generate-qcu', async (req: Request, res: Response) => {
    const admin = await verifyFirebaseAdminToken(req);
    if (!admin) {
      res.status(403).json({
        error: 'Accès réservé aux administrateurs vérifiés.',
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
          .slice(0, 35)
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
- Exactement 4 propositions distinctes, réalistes et médicalement précises (options[0..3])
- INTERDICTION d'options paresseuses : jamais "Toutes les réponses", "Aucune des réponses", "A et B", etc.
- correctIndices : tableau contenant EXACTEMENT 1 entier entre 0 et 3 (répartis les bonnes réponses équitablement entre A/B/C/D)
- difficulty : varie entre "Facile", "Moyen" et "Difficile" (~35% Facile, ~45% Moyen, ~20% Difficile)
- explanation : claire, concise, pédagogique en français + courte astuce arabe/darija optionnelle (SANS aucun caractère '{' ou '}', <= 900 caractères). Exemple de format : "• B (Vrai) : explication concise. | ملاحظة قصيرة بالعربية."
- Évite toute répétition avec les questions déjà existantes.
- Retourne UNIQUEMENT un tableau JSON valide correspondant au schéma.`;

    const promptInput = `Module : ${moduleTitle}
Cours cible : ${lessonTitle}${contentBlock}${existingBlock}

Produis maintenant ${count} nouveaux QCU distincts et rigoureux pour ce cours.`;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: promptInput,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: QCU_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
        },
        store: false,
      });

      const rawText = (interaction.output_text || '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Réponse IA vide.' });
        return;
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
        model: 'gemini-helium',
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

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mon Cahier server listening on http://0.0.0.0:${PORT}`);
  });
}

void createServer();
