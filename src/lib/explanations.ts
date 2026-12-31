import type { ParsedExplanation, ParsedExplanationItem } from '../types';

const ARABIC_RE = /[\u0600-\u06FF]/;

function splitFrAr(segment: string): { french: string; arabic: string } {
  const trimmed = segment.trim();
  if (!trimmed) return { french: '', arabic: '' };

  if (trimmed.includes('|')) {
    const parts = trimmed.split('|').map((p) => p.trim()).filter(Boolean);
    const arParts: string[] = [];
    const frParts: string[] = [];
    for (const part of parts) {
      if (ARABIC_RE.test(part)) {
        arParts.push(part);
      } else {
        frParts.push(part);
      }
    }
    return {
      french: frParts.join(' · '),
      arabic: arParts.join(' — '),
    };
  }

  // Detect Arabic-only text
  const latinChars = (trimmed.match(/[A-Za-zÀ-ÿ]/g) || []).length;
  const arabicChars = (trimmed.match(/[\u0600-\u06FF]/g) || []).length;
  if (arabicChars > 0 && latinChars === 0) {
    return { french: '', arabic: trimmed };
  }

  return { french: trimmed, arabic: '' };
}

/**
 * Parses JSON, bulleted ("• A (Vrai) : fr | ar"), and plain explanations
 * into a structured French explanation block + separate RTL Arabic tip card.
 */
export function parseExplanation(raw?: string | null): ParsedExplanation {
  const empty: ParsedExplanation = { items: [], frenchBody: '', arabicTip: '' };
  if (!raw || typeof raw !== 'string') return empty;
  const text = raw.trim();
  if (!text) return empty;

  // 1) Try JSON format
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const items: ParsedExplanationItem[] = [];
        const rawOptions = parsed.options ?? parsed.items;
        if (Array.isArray(rawOptions)) {
          for (const opt of rawOptions) {
            if (opt && typeof opt === 'object') {
              const label = String(opt.letter || opt.label || '').toUpperCase() || undefined;
              const status = typeof opt.status === 'string' ? opt.status : typeof opt.verdict === 'string' ? opt.verdict : undefined;
              const isTrue =
                typeof opt.isTrue === 'boolean'
                  ? opt.isTrue
                  : typeof opt.correct === 'boolean'
                  ? opt.correct
                  : status
                  ? /vrai|correct|true/i.test(status)
                  : undefined;
              const fr = String(opt.fr || opt.french || opt.text || opt.explanation || '').trim();
              const ar = String(opt.ar || opt.arabic || opt.darija || '').trim();
              if (fr || ar) {
                items.push({
                  letter: label,
                  isTrue,
                  statusLabel: isTrue === true ? 'Vrai' : isTrue === false ? 'Faux' : status,
                  french: fr,
                  arabic: ar || undefined,
                });
              }
            }
          }
        } else if (rawOptions && typeof rawOptions === 'object') {
          for (const [key, opt] of Object.entries(rawOptions as Record<string, Record<string, unknown>>)) {
            if (opt && typeof opt === 'object') {
              const status = typeof opt.verdict === 'string' ? opt.verdict : typeof opt.status === 'string' ? opt.status : undefined;
              const isTrue = status ? /vrai|correct|true/i.test(status) : undefined;
              const fr = String(opt.fr || opt.french || opt.text || '').trim();
              const ar = String(opt.ar || opt.arabic || opt.darija || '').trim();
              if (fr || ar) {
                items.push({
                  letter: key.toUpperCase(),
                  isTrue,
                  statusLabel: isTrue === true ? 'Vrai' : isTrue === false ? 'Faux' : status,
                  french: fr,
                  arabic: ar || undefined,
                });
              }
            }
          }
        }
        const frSummary = String(
          parsed.fr || parsed.french || parsed.summary || parsed.explanation || parsed.retenir || ''
        ).trim();
        const arTip = String(
          parsed.ar || parsed.arabic || parsed.tipAr || parsed.darija || parsed.astuce_ar || ''
        ).trim();
        if (items.length > 0 || frSummary || arTip) {
          return {
            items,
            frenchBody: frSummary,
            arabicTip: arTip,
          };
        }
      }
    } catch {
      // Fallback to line-based parsing
    }
  }

  // 2) Line-by-line bullet & plain parsing
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: ParsedExplanationItem[] = [];
  const frLines: string[] = [];
  const arLines: string[] = [];

  const bulletRe = /^[•\-*]\s*([A-H])(?:\s*\((Vrai|Faux|Correct|Incorrect|True|False)\))?\s*[:\-–]\s*(.+)$/i;
  const plainOptRe = /^([A-H])\s*\((Vrai|Faux|Correct|Incorrect|True|False)\)\s*[:\-–]\s*(.+)$/i;

  for (const line of lines) {
    const match = line.match(bulletRe) || line.match(plainOptRe);
    if (match) {
      const letter = match[1].toUpperCase();
      const rawStatus = match[2];
      const isTrue = rawStatus ? /vrai|correct|true/i.test(rawStatus) : undefined;
      const { french, arabic } = splitFrAr(match[3]);
      items.push({
        letter,
        isTrue,
        statusLabel: isTrue === true ? 'Vrai' : isTrue === false ? 'Faux' : undefined,
        french,
        arabic: arabic || undefined,
      });
      continue;
    }

    const cleaned = line.replace(/^[•\-*]\s*/, '');
    const { french, arabic } = splitFrAr(cleaned);
    if (french) frLines.push(french);
    if (arabic) arLines.push(arabic);
  }

  // If items have arabic snippets and no global arabic tip exists, keep per-item arabic inside the Arabic tip block too
  const combinedArabic =
    arLines.join('\n') ||
    items
      .filter((it) => it.arabic)
      .map((it) => (it.letter ? `${it.letter} : ${it.arabic}` : it.arabic!))
      .join(' · ');

  return {
    items,
    frenchBody: frLines.join('\n'),
    arabicTip: combinedArabic,
  };
}
