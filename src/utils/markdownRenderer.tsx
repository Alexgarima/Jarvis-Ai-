import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface CodeBlockProps {
  code: string;
  language?: string;
  isDark: boolean;
}

const CodeBlock: React.FC<CodeBlockProps> = ({ code, language, isDark }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure silently
    }
  };

  return (
    <div
      className={`my-3 rounded-2xl overflow-hidden border text-[13px] ${
        isDark
          ? 'bg-[#060e20]/95 border-sky-400/18 text-slate-100 shadow-[0_8px_24px_rgba(2,6,23,0.45)]'
          : 'bg-slate-900 border-slate-800 text-slate-100'
      }`}
    >
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#0c1934] border-b border-sky-400/15 text-[11px] text-slate-400">
        <span className="font-mono lowercase text-sky-300/90">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-sky-400/12 text-slate-300 hover:text-white transition-colors cursor-pointer"
          aria-label="Copy code"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-cyan-400" />
              <span className="text-cyan-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto font-mono text-[12.5px] leading-relaxed select-text m-0">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function sanitizeHref(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // Not an absolute http/https URL
  }
  return null;
}

function renderInlineFormatting(text: string, isDark: boolean): React.ReactNode {
  // Match markdown images, markdown links, inline code, bold, italic, or bare https URLs
  const tokenRegex =
    /(!\[[^\]]*\]\(https?:\/\/[^\s)]+\)|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|https?:\/\/[^\s<>()]+)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    // Markdown image ![alt](url)
    const imgMatch = part.match(/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/);
    if (imgMatch) {
      const safeUrl = sanitizeHref(imgMatch[2]);
      if (safeUrl) {
        return (
          <span key={idx} className="block my-2">
            <img
              src={safeUrl}
              alt={imgMatch[1] || 'Image'}
              loading="lazy"
              referrerPolicy="no-referrer"
              className={`max-h-72 rounded-xl border object-contain ${
                isDark ? 'border-sky-400/18 bg-[#081326]' : 'border-blue-200 bg-slate-50'
              }`}
            />
          </span>
        );
      }
    }

    // Markdown link [label](url)
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (linkMatch) {
      const safeUrl = sanitizeHref(linkMatch[2]);
      if (safeUrl) {
        return (
          <a
            key={idx}
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`underline underline-offset-2 font-medium break-words ${
              isDark
                ? 'text-sky-400 hover:text-sky-300'
                : 'text-blue-700 hover:text-blue-800'
            }`}
          >
            {linkMatch[1]}
          </a>
        );
      }
    }

    // Bare URL
    if (/^https?:\/\/[^\s<>()]+$/.test(part)) {
      const cleanedUrl = part.replace(/[.,;!?]+$/, '');
      const trailingPunct = part.slice(cleanedUrl.length);
      const safeUrl = sanitizeHref(cleanedUrl);
      if (safeUrl) {
        return (
          <React.Fragment key={idx}>
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`underline underline-offset-2 break-all ${
                isDark
                  ? 'text-sky-400 hover:text-sky-300'
                  : 'text-blue-700 hover:text-blue-800'
              }`}
            >
              {cleanedUrl}
            </a>
            {trailingPunct}
          </React.Fragment>
        );
      }
    }

    // Inline code
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className={`px-1.5 py-0.5 rounded-md font-mono text-[0.86em] ${
            isDark
              ? 'bg-sky-400/12 text-sky-100 border border-sky-400/15'
              : 'bg-blue-100/80 text-blue-950'
          }`}
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    // Bold
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong
          key={idx}
          className={`font-semibold ${isDark ? 'text-white' : 'text-zinc-950'}`}
        >
          {part.slice(2, -2)}
        </strong>
      );
    }

    // Italic
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderTextSegment(segment: string, isDark: boolean, keyPrefix: string): React.ReactNode {
  const lines = segment.split('\n');
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      nodes.push(
        <hr
          key={`${keyPrefix}-hr-${i}`}
          className={`my-3 border-t ${isDark ? 'border-sky-400/15' : 'border-blue-100'}`}
        />
      );
      i++;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      nodes.push(
        <div
          key={`${keyPrefix}-h-${i}`}
          className={`font-semibold tracking-tight pt-1.5 ${
            level === 1
              ? 'text-[17px]'
              : level === 2
              ? 'text-[15.5px]'
              : 'text-[14.5px]'
          } ${isDark ? 'text-white' : 'text-slate-950'}`}
        >
          {renderInlineFormatting(headingText, isDark)}
        </div>
      );
      i++;
      continue;
    }

    // Blockquote (no thick left borders — clean subtle inset block)
    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i++;
      }
      nodes.push(
        <blockquote
          key={`${keyPrefix}-q-${i}`}
          className={`my-2 px-3.5 py-2 rounded-xl text-[14px] leading-relaxed border ${
            isDark ? 'bg-sky-500/8 border-sky-400/15 text-slate-200' : 'bg-blue-50 border-blue-100 text-slate-700'
          }`}
        >
          {renderInlineFormatting(quoteLines.join(' '), isDark)}
        </blockquote>
      );
      continue;
    }

    // Unordered list block
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      nodes.push(
        <ul key={`${keyPrefix}-ul-${i}`} className="space-y-1.5 pl-1 my-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5">
              <span
                className={`mt-[9px] w-1.5 h-1.5 rounded-full shrink-0 ${
                  isDark ? 'bg-sky-400/80' : 'bg-blue-500'
                }`}
              />
              <span className="flex-1">{renderInlineFormatting(item, isDark)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list block
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: { num: string; text: string }[] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^(\d+)\.\s+(.+)$/);
        if (!m) break;
        items.push({ num: m[1], text: m[2] });
        i++;
      }
      nodes.push(
        <ol key={`${keyPrefix}-ol-${i}`} className="space-y-1.5 pl-1 my-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span
                className={`font-mono text-[13px] tabular-nums shrink-0 mt-[1px] ${
                  isDark ? 'text-zinc-400' : 'text-zinc-500'
                }`}
              >
                {item.num}.
              </span>
              <span className="flex-1">{renderInlineFormatting(item.text, isDark)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Markdown table block: header line with | followed by separator row | --- |
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?(?:\s*\|\s*:?-{2,}:?)+\s*\|?\s*$/.test(lines[i + 1].trim())
    ) {
      const parseCells = (row: string): string[] =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headers = parseCells(trimmed);
      i += 2; // Skip header & separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        const rowText = lines[i].trim();
        if (!rowText) break;
        rows.push(parseCells(rowText));
        i++;
      }

      nodes.push(
        <div
          key={`${keyPrefix}-tbl-${i}`}
          className={`my-3 rounded-xl border overflow-x-auto ${
            isDark ? 'border-sky-400/15 bg-[#081326]' : 'border-blue-100 bg-white'
          }`}
        >
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr
                className={`border-b ${
                  isDark ? 'bg-[#0d1d3a] border-sky-400/15 text-slate-100' : 'bg-blue-50 border-blue-100 text-slate-900'
                }`}
              >
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-3.5 py-2.5 font-semibold whitespace-nowrap">
                    {renderInlineFormatting(h, isDark)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-sky-400/10' : 'divide-blue-50'}`}>
              {rows.map((cells, rIdx) => (
                <tr
                  key={rIdx}
                  className={isDark ? 'hover:bg-sky-400/5' : 'hover:bg-blue-50/60'}
                >
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      className={`px-3.5 py-2 align-top ${
                        isDark ? 'text-slate-300' : 'text-slate-700'
                      }`}
                    >
                      {renderInlineFormatting(cells[cIdx] || '', isDark)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Standard paragraph
    nodes.push(
      <p key={`${keyPrefix}-p-${i}`} className="leading-[1.68]">
        {renderInlineFormatting(line, isDark)}
      </p>
    );
    i++;
  }

  return nodes;
}

export function renderMarkdownContent(content: string, isDark: boolean): React.ReactNode {
  const source = content || '';
  const codeBlockRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  const blocks: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let segmentIdx = 0;

  while ((match = codeBlockRegex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      const textBefore = source.slice(lastIndex, match.index);
      blocks.push(
        <React.Fragment key={`seg-${segmentIdx++}`}>
          {renderTextSegment(textBefore, isDark, `seg-${segmentIdx}`)}
        </React.Fragment>
      );
    }

    const lang = match[1]?.trim() || 'code';
    const codeContent = (match[2] || '').replace(/\n$/, '');
    blocks.push(
      <CodeBlock
        key={`code-${segmentIdx++}`}
        language={lang}
        code={codeContent}
        isDark={isDark}
      />
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < source.length) {
    const remaining = source.slice(lastIndex);
    blocks.push(
      <React.Fragment key={`seg-${segmentIdx++}`}>
        {renderTextSegment(remaining, isDark, `seg-${segmentIdx}`)}
      </React.Fragment>
    );
  }

  return (
    <div className="space-y-2.5 text-[15px] leading-[1.68] select-text break-words">
      {blocks}
    </div>
  );
}
