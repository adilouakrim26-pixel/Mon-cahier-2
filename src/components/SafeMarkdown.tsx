import React from 'react';

interface SafeMarkdownProps {
  text?: string;
}

/**
 * Strictly XSS-safe Markdown renderer built entirely with React elements.
 * Zero dangerouslySetInnerHTML, zero raw HTML injection.
 */
function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let i = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${i}`} className="font-semibold text-[var(--ink)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${i}`}
          className="rounded-md bg-[var(--surface-variant)] px-1.5 py-0.5 font-mono-num text-[0.88em] text-[var(--primary)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}-i-${i}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = regex.lastIndex;
    i += 1;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

export const SafeMarkdown: React.FC<SafeMarkdownProps> = ({ text }) => {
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
            <li key={`${key}-${idx}`}>{renderInline(item, `${key}-${idx}`)}</li>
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
            <li key={`${key}-${idx}`}>{renderInline(item, `${key}-${idx}`)}</li>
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
      const content = renderInline(headingMatch[2], key);
      if (level === 1) {
        blocks.push(
          <h2
            key={key}
            className="mt-7 mb-3 font-display text-2xl font-bold tracking-tight text-[var(--ink)] first:mt-0"
          >
            {content}
          </h2>
        );
      } else if (level === 2) {
        blocks.push(
          <h3
            key={key}
            className="mt-6 mb-2.5 font-display text-xl font-bold tracking-tight text-[var(--primary)] first:mt-0"
          >
            {content}
          </h3>
        );
      } else {
        blocks.push(
          <h4
            key={key}
            className="mt-5 mb-2 font-display text-base font-semibold text-[var(--ink)]"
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
          {renderInline(line.replace(/^>\s*/, ''), key)}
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
        {renderInline(line, key)}
      </p>
    );
  });

  flushList('lst-end');

  return <article className="max-w-[780px]">{blocks}</article>;
};
