import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { GoogleGenAI } from '@google/genai';

type VercelRequest = IncomingMessage & {
  body?: unknown;
  method?: string;
};

type VercelResponse = ServerResponse & {
  status?: (code: number) => VercelResponse;
  json?: (data: unknown) => void;
};

const FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID?.trim() || 'gen-lang-client-0908229091';

const DEFAULT_ADMIN_EMAILS = ['siiirawdiii@gmail.com', 'adilouakrim26@gmail.com'];
const envAdmins = (process.env.ADMIN_EMAILS || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
const ADMIN_EMAILS = new Set([...DEFAULT_ADMIN_EMAILS, ...envAdmins]);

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

async function verifyAdminBearer(authHeader: string | undefined): Promise<{ uid: string; email: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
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
    if (!verifier.verify(certPem, base64UrlToBuffer(parts[2]))) return null;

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
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (typeof payload.sub !== 'string' || !payload.sub) return null;

    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!payload.email_verified || !email || !ADMIN_EMAILS.has(email)) return null;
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

function sendJson(res: VercelResponse, statusCode: number, data: unknown): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: VercelRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 512 * 1024) break;
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Méthode non autorisée.' });
    return;
  }

  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
  const admin = await verifyAdminBearer(authHeader);
  if (!admin) {
    sendJson(res, 403, { error: 'Accès réservé aux administrateurs vérifiés.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    sendJson(res, 503, {
      error: 'Service de génération IA non configuré côté serveur (GEMINI_API_KEY manquante).',
      missingKey: true,
    });
    return;
  }

  const body = await readJsonBody(req);
  const moduleTitle = sanitizeShortText(body.moduleTitle, 180) || 'Sciences infirmières IPS1';
  const lessonTitle = sanitizeShortText(body.lessonTitle, 220);
  if (!lessonTitle) {
    sendJson(res, 400, { error: 'Titre de leçon requis.' });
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
      sendJson(res, 502, { error: 'Réponse IA vide.' });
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

    sendJson(res, 200, {
      questions,
      model: 'gemini-3.5-flash-lite',
      requestedCount: count,
    });
  } catch (err) {
    const status = Number((err as { status?: number; code?: number })?.status);
    const code = (err as { code?: string | number })?.code;
    const rawMsg = err instanceof Error ? err.message : String(err);

    if (
      status === 429 ||
      code === 429 ||
      code === 'RESOURCE_EXHAUSTED' ||
      /429|resource_exhausted|quota|rate.?limit/i.test(rawMsg)
    ) {
      sendJson(res, 429, {
        error: 'Quota Gemini atteint temporairement. Pause automatique activée.',
        isQuota: true,
      });
      return;
    }
    if (rawMsg === 'GEMINI_TIMEOUT') {
      sendJson(res, 504, { error: 'Le serveur IA a mis trop de temps à répondre. Réessayez.' });
      return;
    }
    if (status === 404 || /404|not_found/i.test(rawMsg)) {
      sendJson(res, 502, {
        error: 'Modèle IA temporairement indisponible. Réessayez dans un instant.',
      });
      return;
    }
    if (status === 401 || status === 403 || /api key not valid|invalid api key/i.test(rawMsg)) {
      sendJson(res, 403, {
        error: 'Clé Gemini invalide ou non autorisée côté serveur.',
        missingKey: true,
      });
      return;
    }
    console.error('Serverless Gemini QCU error:', rawMsg);
    sendJson(res, 500, {
      error: 'Échec temporaire de la génération IA. Réessayez plus tard.',
    });
  }
}
