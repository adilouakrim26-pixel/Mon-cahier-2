import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

type VercelRequest = IncomingMessage & {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
};

const FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID?.trim() || 'gen-lang-client-0908229091';
const PDF_FETCH_TIMEOUT_MS = 15_000;
const MAX_PROXY_PDF_BYTES = 25 * 1024 * 1024;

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

async function verifyUserBearer(authHeader: string | undefined): Promise<{ uid: string } | null> {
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
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (typeof payload.sub !== 'string' || !payload.sub) return null;

    return { uid: payload.sub };
  } catch {
    return null;
  }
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

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Méthode non autorisée.' });
    return;
  }

  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
  const user = await verifyUserBearer(authHeader);
  if (!user) {
    sendJson(res, 401, { error: 'Authentification requise.' });
    return;
  }

  let rawUrl = '';
  if (typeof req.query?.url === 'string') {
    rawUrl = req.query.url.trim();
  } else if (req.url) {
    try {
      const u = new URL(req.url, 'http://localhost');
      rawUrl = (u.searchParams.get('url') || '').trim();
    } catch {
      rawUrl = '';
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    sendJson(res, 400, { error: 'URL PDF invalide.' });
    return;
  }

  if (parsed.protocol !== 'https:' || !isAllowedPdfHost(parsed.hostname)) {
    sendJson(res, 403, { error: 'Domaine PDF non autorisé.' });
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
        sendJson(res, 413, { error: 'Fichier PDF trop volumineux (>25 Mo).' });
        return;
      }

      const arrBuf = await upstream.arrayBuffer();
      if (arrBuf.byteLength > MAX_PROXY_PDF_BYTES) {
        sendJson(res, 413, { error: 'Fichier PDF trop volumineux (>25 Mo).' });
        return;
      }

      const buf = Buffer.from(arrBuf);
      const hdrIdx = bufferHasPdfHeader(buf);
      if (hdrIdx >= 0) {
        const cleanPdf = hdrIdx > 0 ? buf.subarray(hdrIdx) : buf;
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.end(cleanPdf);
        return;
      }
    } catch {
      // Try next candidate
    }
  }

  sendJson(res, 422, {
    error: driveId
      ? 'Fichier Google Drive privé ou impossible à télécharger directement.'
      : 'Le lien distant ne renvoie pas un PDF accessible.',
  });
}
