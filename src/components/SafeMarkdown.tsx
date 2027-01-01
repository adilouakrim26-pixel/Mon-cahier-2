import React from 'react';

export interface MarkdownHeading {
  id: string;
  level: number;
  text: string;
}

interface SafeMarkdownProps {
  text?: string;
  highlightQuery?: string;
}

function makeHeadingId(index: number, title: string): string {
  const slug = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return `sec-${index}-${slug || 'part'}`;
}

export function extractMarkdownHeadings(text?: string): MarkdownHeading[] {
  if (!text) return [];
  const headings: MarkdownHeading[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const m = raw.trim().match(/^(#{1,4})\s+(.+)$/);
    if (m) {
      const clean = m[2].replace(/[*`]/g, '').trim();
      if (clean) {
        headings.push({
          id: makeHeadingId(idx, clean),
          level: m[1].length,
          text: clean,
        });
      }
    }
  });
  return headings;
}

function renderHighlightSegment(
  segment: string,
  highlightQuery: string | undefined,
  keyPrefix: string
): React.ReactNode {
  const q = highlightQuery?.trim();
  if (!q || q.length < 2) return segment;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const splitRegex = new RegExp(`(${escaped})`, 'gi');
  const parts = segment.split(splitRegex);
  if (parts.length <= 1) return segment;
  const qLower = q.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === qLower ? (
      <mark
        key={`${keyPrefix}-m-${idx}`}
        data-search-hit="true"
        className="rounded bg-[var(--gold)]/45 px-0.5 font-semibold text-[var(--ink)]"
      >
        {part}
      </mark>
    ) : (
      part
    )
  );
}

/**
 * Strictly XSS-safe Markdown renderer built entirely with React elements.
 * Zero dangerouslySetInnerHTML, zero raw HTML injection.
 */
function renderInline(
  line: string,
  keyPrefix: string,
  highlightQuery?: string
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let i = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-t-${i}`}>
          {renderHighlightSegment(line.slice(lastIndex, match.index), highlightQuery, `${keyPrefix}-t-${i}`)}
        </React.Fragment>
      );
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${i}`} className="font-semibold text-[var(--ink)]">
          {renderHighlightSegment(token.slice(2, -2), highlightQuery, `${keyPrefix}-b-${i}`)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${i}`}
          className="rounded-md bg-[var(--surface-variant)] px-1.5 py-0.5 font-mono-num text-[0.88em] text-[var(--primary)]"
        >
          {renderHighlightSegment(token.slice(1, -1), highlightQuery, `${keyPrefix}-c-${i}`)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}-i-${i}`} className="italic">
          {renderHighlightSegment(token.slice(1, -1), highlightQuery, `${keyPrefix}-i-${i}`)}
        </em>
      );
    }
    lastIndex = regex.lastIndex;
    i += 1;
  }

  if (lastIndex < line.length) {
    nodes.push(
      <React.Fragment key={`${keyPrefix}-end`}>
        {renderHighlightSegment(line.slice(lastIndex), highlightQuery, `${keyPrefix}-end`)}
      </React.Fragment>
    );
  }
  return nodes;
}

export const SafeMarkdown: React.FC<SafeMarkdownProps> = ({ text, highlightQuery }) => {
  if (!text || !text.trim()) {
    return (
      <p className="text-sm text-[var(--subtle)] italic">
        Aucun résumé texte n’est encore disponible pour ce cours.
      </p>
    );
  }

  const lines = text.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listOrdered = false;

  const flushList = (key: string) => {
    if (listItems.length === 0) return;
    if (listOrdered) {
      blocks.push(
        <ol
          key={key}
          className="my-4 list-decimal space-y-2 pl-6 text-[15.5px] leading-[1.75] text-[var(--muted)]"
        >
          {listItems.map((item, idx) => (
            <li key={`${key}-${idx}`}>{renderInline(item, `${key}-${idx}`, highlightQuery)}</li>
          ))}
        </ol>
      );
    } else {
      blocks.push(
        <ul
          key={key}
          className="my-4 list-disc space-y-2 pl-6 text-[15.5px] leading-[1.75] text-[var(--muted)]"
        >
          {listItems.map((item, idx) => (
            <li key={`${key}-${idx}`}>{renderInline(item, `${key}-${idx}`, highlightQuery)}</li>
          ))}
        </ul>
      );
    }
    listItems = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    const key = `blk-${index}`;

    if (!line) {
      flushList(`lst-${index}`);
      return;
    }

    if (/^[-*_]{3,}$/.test(line)) {
      flushList(`lst-${index}`);
      blocks.push(<hr key={key} className="my-6 border-[var(--outline-soft)]" />);
      return;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushList(`lst-${index}`);
      const level = headingMatch[1].length;
      const cleanTitle = headingMatch[2].replace(/[*`]/g, '').trim();
      const headingId = makeHeadingId(index, cleanTitle);
      const content = renderInline(headingMatch[2], key, highlightQuery);
      if (level === 1) {
        blocks.push(
          <h2
            key={key}
            id={headingId}
            className="mt-7 mb-3 scroll-mt-4 font-display text-2xl font-bold tracking-tight text-[var(--ink)] first:mt-0"
          >
            {content}
          </h2>
        );
      } else if (level === 2) {
        blocks.push(
          <h3
            key={key}
            id={headingId}
            className="mt-6 mb-2.5 scroll-mt-4 font-display text-xl font-bold tracking-tight text-[var(--primary)] first:mt-0"
          >
            {content}
          </h3>
        );
      } else {
        blocks.push(
          <h4
            key={key}
            id={headingId}
            className="mt-5 mb-2 scroll-mt-4 font-display text-base font-semibold text-[var(--ink)]"
          >
            {content}
          </h4>
        );
      }
      return;
    }

    const bulletMatch = line.match(/^[•\-*]\s+(.+)$/);
    if (bulletMatch) {
      if (listItems.length > 0 && listOrdered) flushList(`lst-${index}`);
      listOrdered = false;
      listItems.push(bulletMatch[1]);
      return;
    }

    const orderedMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (orderedMatch) {
      if (listItems.length > 0 && !listOrdered) flushList(`lst-${index}`);
      listOrdered = true;
      listItems.push(orderedMatch[1]);
      return;
    }

    flushList(`lst-${index}`);

    if (line.startsWith('>')) {
      blocks.push(
        <div
          key={key}
          className="my-4 rounded-2xl border border-[var(--gold)]/45 bg-[var(--gold-soft)] px-4 py-3 text-[15px] leading-[1.7] text-[var(--gold-ink)]"
        >
          {renderInline(line.replace(/^>\s*/, ''), key, highlightQuery)}
        </div>
      );
      return;
    }

    const isArabic = /[\u0600-\u06FF]/.test(line) && (line.match(/[A-Za-z]/g) || []).length < 4;
    blocks.push(
      <p
        key={key}
        dir={isArabic ? 'rtl' : undefined}
        className={`my-3 text-[15.5px] leading-[1.75] text-[var(--muted)] ${
          isArabic ? 'font-arabic text-right' : ''
        }`}
      >
        {renderInline(line, key, highlightQuery)}
      </p>
    );
  });

  flushList('lst-end');

  return <article className="max-w-[780px]">{blocks}</article>;
};
