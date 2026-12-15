/**
 * Global text normalization, full-response selection, and ordered sentence chunking
 * for JARVIS TTS playback across Web Audio, Browser SpeechSynthesis, and Android Native TTS.
 *
 * Ensures the COMPLETE final written response (all items, paragraphs, Hindi/Hinglish/English)
 * is prepared naturally for speech without truncation or missing sections.
 */

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'rs',
  'no',
  'nos',
  'vs',
  'etc',
  'eg',
  'ie',
  'e.g',
  'i.e',
  'approx',
  'min',
  'max',
  'fig',
  'vol',
  'inc',
  'ltd',
  'pvt',
  'dept',
  'govt',
  'jan',
  'feb',
  'mar',
  'apr',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
]);

function cleanLineForSpeech(rawLine: string): string {
  let line = rawLine.trim();
  if (!line) return '';

  // Skip pure Markdown horizontal rules (---, ***, ___)
  if (/^[-*_]{3,}$/.test(line)) return '';

  // Skip Markdown table alignment/separator rows (| :--- | :---: |)
  if (/^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*$/.test(line)) return '';

  // Strip Markdown heading markers (### Heading -> Heading)
  line = line.replace(/^#{1,6}\s+/, '');

  // Strip Markdown blockquote markers (> Quote -> Quote)
  line = line.replace(/^>+\s*/, '');

  // Strip unordered bullet symbols at line start (- , * , + , • )
  line = line.replace(/^(?:[-*+•▪▫◦]|\u2022)\s+/, '');

  // Strip Markdown task list checkboxes ([ ] or [x])
  line = line.replace(/^\[[xX\s]\]\s+/, '');

  // Normalize numbered item syntax: "10) Item" -> "10. Item"
  line = line.replace(/^(\d{1,3})\)\s+/, '$1. ');

  // Convert Markdown table pipes into natural pauses
  if (line.includes('|')) {
    const isTableLike = line.startsWith('|') || (line.match(/\|/g) || []).length >= 2;
    if (isTableLike) {
      line = line
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(', ');
    } else {
      line = line.replace(/\|/g, ', ');
    }
  }

  // Convert Markdown links [Label](url) -> Label
  line = line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

  // Remove raw URLs and mailto links so TTS doesn't spell out https://...
  line = line.replace(/https?:\/\/\S+/gi, '');
  line = line.replace(/mailto:\S+/gi, '');

  // Keep inline code text without backtick characters (`npm run build` -> npm run build)
  line = line.replace(/`([^`]+)`/g, '$1');

  // Remove mention @ prefix (@user -> user)
  line = line.replace(/@([a-zA-Z0-9_.-]+)/g, '$1');

  // Remove bold/italic/strikethrough/heading/backtick symbols while keeping content
  line = line.replace(/[*_#`~]/g, '');

  // Strip emojis and pictographs cleanly
  line = line.replace(
    /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1FA00}-\u{1FAFF}\u{200D}\u{FE0F}]/gu,
    ' '
  );

  // Strip any stray UI wording like "bullet point" / "hashtag" only if literal artifact
  line = line.replace(/\b(?:asterisk|asterisks|hashtag|hash sign)\b/gi, ' ');

  // Normalize speed, temperature, currency, symbols, and tech terms for clear pronunciation
  line = line.replace(/\bWi-?Fi\b/gi, 'WiFi');
  line = line.replace(/\s+&\s+/g, ' and ');
  line = line.replace(/(\d+(?:\.\d+)?)\s*km\s*\/\s*hr?\b/gi, '$1 kilometer per hour');
  line = line.replace(/(\d+(?:\.\d+)?)\s*m\s*\/\s*s\b/gi, '$1 meter per second');
  line = line.replace(/(\d+(?:\.\d+)?)\s*°\s*C\b/gi, '$1 degree Celsius');
  line = line.replace(/(\d+(?:\.\d+)?)\s*°\s*F\b/gi, '$1 degree Fahrenheit');
  line = line.replace(/(\d+(?:\.\d+)?)\s*°/g, '$1 degrees');
  line = line.replace(/₹\s*([\d,]+(?:\.\d+)?)/g, '$1 rupees');
  line = line.replace(/(\d+(?:\.\d+)?)\s*%/g, '$1 percent');

  // Replace stray non-spoken structural brackets/slashes
  line = line.replace(/[\\\/^={}\[\]<>]/g, ' ');

  // Normalize common Hinglish chat shorthand safely (never corrupting SI units or uppercase tokens)
  line = line.replace(/\bhn\b/gi, 'haan');
  line = line.replace(/\bbtao\b/gi, 'batao');
  line = line.replace(/\bkr\b/gi, 'karo');
  line = line.replace(/\bnhi\b/gi, 'nahi');
  line = line.replace(/\brha\b/gi, 'raha');
  line = line.replace(/\brhi\b/gi, 'rahi');
  line = line.replace(/(?<=\b(?:kya|kaisa|kaise|kahan|kab|kaun|kyun|naam|haal|mein|me|se|ko|ka|ki|ke|ye|yeh|woh|vo|sab|ab|bhi|toh|nahi|nhi|haan|theek|thik|raha|rahi|hua|hui|karo|kar|ho|ban|mil|chal|pata|ready|good|bad|ok|fine)\s+)h(?=[.,!?\s]|$)/gi, 'hai');
  line = line.replace(/\bmsg\b/gi, 'message');
  line = line.replace(/\bmsgs\b/gi, 'messages');
  line = line.replace(/\bpls\b|\bplz\b/gi, 'please');
  line = line.replace(/\bthx\b/gi, 'thanks');

  // Smooth ellipsis and double dashes into pauses
  line = line.replace(/\.{2,}/g, ', ');
  line = line.replace(/--+/g, ', ');
  line = line.replace(/[:;]\s*/g, ', ');
  line = line.replace(/\s+/g, ' ').trim();

  // Remove orphaned trailing comma if line ends in ", ." or ","
  line = line.replace(/,\s*$/, '');

  if (!line) return '';

  // Ensure headings, bullet items, and lines have sentence-ending punctuation
  // so they pause naturally and don't fuse with the following line
  if (!/[.!?।]$/.test(line)) {
    line += '.';
  }

  return line;
}

/**
 * Cleans Markdown, URLs, emojis, and formatting symbols for natural human speech
 * while preserving 100% of the response text without character truncation.
 */
export function prepareNaturalSpeechText(text: string): string {
  if (!text || typeof text !== 'string') return '';

  // Unwrap fenced code block markers (```python ... ```) while keeping inner lines
  const unwrapped = text
    .replace(/\r\n?/g, '\n')
    .replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '\n$1\n');

  const lines = unwrapped.split('\n');
  const cleanedLines: string[] = [];

  for (const rawLine of lines) {
    const cleaned = cleanLineForSpeech(rawLine);
    if (cleaned) {
      cleanedLines.push(cleaned);
    }
  }

  return cleanedLines.join('\n').trim();
}

/**
 * Selects the complete written response presented in chat so JARVIS speaks the ENTIRE answer
 * (including all 10 numbered points, full news/weather reports, research, and long Hindi paragraphs)
 * instead of stopping after a 1-2 sentence spokenResponse intro/summary.
 */
export function resolveFullSpokenText(
  spokenResponse?: string | null,
  displayText?: string | null
): string {
  const cleanSpoken = prepareNaturalSpeechText(spokenResponse || '');
  const cleanDisplay = prepareNaturalSpeechText(displayText || '');

  if (!cleanDisplay) return cleanSpoken;
  if (!cleanSpoken) return cleanDisplay;

  // When displayText contains fenced code blocks (e.g. Python/JS scripts), speak the natural summary
  // rather than reading raw programming syntax, braces, or indentation out loud.
  if (typeof displayText === 'string' && /```[\s\S]*?```/.test(displayText) && cleanSpoken.length >= 15) {
    return cleanSpoken;
  }

  // Check if displayText is just a tiny status label while spokenResponse carries the full sentence
  const displayHasStructure =
    cleanDisplay.includes('\n') || /^\d{1,3}\.\s/m.test(cleanDisplay);
  if (!displayHasStructure && cleanSpoken.length > cleanDisplay.length * 1.35 && cleanDisplay.length < 45) {
    return cleanSpoken;
  }

  return cleanDisplay;
}

/**
 * Finds whether a period at index `dotIdx` in `line` is a true sentence terminator
 * rather than a list item prefix (`1.`, `10.`), decimal (`37.5`), or abbreviation (`Dr.`, `Rs.`).
 */
function isSentenceBoundaryPeriod(line: string, dotIdx: number): boolean {
  const nextChar = line[dotIdx + 1] || '';
  // Period inside a number or non-whitespace word (e.g., 37.5, v2.0, node.js) is NOT a sentence boundary
  if (nextChar && !/\s/.test(nextChar)) {
    return false;
  }

  const before = line.slice(0, dotIdx);

  // List prefix like "1." or "10." at start of line or right after whitespace
  if (/(?:^|\s)\d{1,3}$/.test(before)) {
    return false;
  }

  // Known abbreviations like "Dr.", "Mr.", "Rs.", "etc."
  const wordMatch = before.match(/([A-Za-z.]+)$/);
  if (wordMatch) {
    const token = wordMatch[1].toLowerCase().replace(/^\.+/, '');
    if (ABBREVIATIONS.has(token)) {
      return false;
    }
  }

  return true;
}

function splitLineIntoSentences(line: string): string[] {
  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const isTerminator =
      ch === '!' ||
      ch === '?' ||
      ch === '।' ||
      (ch === '.' && isSentenceBoundaryPeriod(line, i));

    if (!isTerminator) continue;

    // Advance past consecutive terminators (e.g., "?!" or "!!")
    while (i + 1 < line.length && (line[i + 1] === '!' || line[i + 1] === '?' || line[i + 1] === '।')) {
      i++;
    }

    const nextChar = line[i + 1];
    if (!nextChar || /\s/.test(nextChar)) {
      const piece = line.slice(start, i + 1).trim();
      if (piece) sentences.push(piece);
      while (i + 1 < line.length && /\s/.test(line[i + 1])) {
        i++;
      }
      start = i + 1;
    }
  }

  if (start < line.length) {
    const tail = line.slice(start).trim();
    if (tail) sentences.push(tail);
  }

  return sentences;
}

function splitLongSegment(segment: string, maxChunkChars: number): string[] {
  const trimmed = segment.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChunkChars) return [trimmed];

  // First try splitting on comma/semicolon clause boundaries
  const clauses = trimmed.split(/(?<=[,;])\s+/).filter((c) => c.trim().length > 0);
  const packed: string[] = [];
  let current = '';

  const pushWordSplit = (longClause: string) => {
    const words = longClause.split(/\s+/).filter(Boolean);
    let buf = '';
    for (const w of words) {
      if (!buf) {
        if (w.length > maxChunkChars) {
          for (let i = 0; i < w.length; i += maxChunkChars) {
            packed.push(w.slice(i, i + maxChunkChars));
          }
        } else {
          buf = w;
        }
      } else if (buf.length + 1 + w.length <= maxChunkChars) {
        buf += ` ${w}`;
      } else {
        packed.push(buf);
        if (w.length > maxChunkChars) {
          for (let i = 0; i < w.length; i += maxChunkChars) {
            packed.push(w.slice(i, i + maxChunkChars));
          }
          buf = '';
        } else {
          buf = w;
        }
      }
    }
    if (buf) packed.push(buf);
  };

  for (const rawClause of clauses) {
    const clause = rawClause.trim();
    if (clause.length > maxChunkChars) {
      if (current) {
        packed.push(current);
        current = '';
      }
      pushWordSplit(clause);
    } else if (!current) {
      current = clause;
    } else if (current.length + 1 + clause.length <= maxChunkChars) {
      current += ` ${clause}`;
    } else {
      packed.push(current);
      current = clause;
    }
  }

  if (current) {
    packed.push(current);
  }

  return packed;
}

/**
 * Splits cleaned speech text into ordered, engine-safe chunks (<= maxChunkChars)
 * with zero dropped words, preserving numbered list prefixes ("1.", ..., "10.")
 * and natural Hindi/English sentence boundaries.
 */
export function splitIntoSpeechChunks(rawText: string, maxChunkChars: number = 220): string[] {
  const prepared = prepareNaturalSpeechText(rawText);
  if (!prepared) return [];

  const safeLimit = Math.max(80, maxChunkChars);
  const lines = prepared.split('\n').filter((l) => l.trim().length > 0);
  const atomicSentences: string[] = [];

  for (const line of lines) {
    const parts = splitLineIntoSentences(line);
    for (const part of parts) {
      const subParts = splitLongSegment(part, safeLimit);
      atomicSentences.push(...subParts);
    }
  }

  if (atomicSentences.length === 0) return [prepared];

  // Merge adjacent ultra-short segments up to safeLimit so speech flows smoothly
  // without tiny 1-2 word breaks, while keeping long lists & paragraphs crisp
  const chunks: string[] = [];
  let buffer = '';

  for (const seg of atomicSentences) {
    if (!buffer) {
      buffer = seg;
      continue;
    }

    const isNumberedItemStart = /^\d{1,3}\.\s/.test(seg);
    const shouldKeepSeparate = isNumberedItemStart && buffer.length >= 45;

    if (!shouldKeepSeparate && buffer.length + 1 + seg.length <= safeLimit) {
      buffer += ` ${seg}`;
    } else {
      chunks.push(buffer);
      buffer = seg;
    }
  }

  if (buffer) {
    chunks.push(buffer);
  }

  return chunks;
}
