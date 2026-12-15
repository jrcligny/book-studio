/** Reference-text normalisation (annotation SPEC §5.2): LF line endings, then NFC. */
export function normalizeSource(src: string): string {
  return src.replace(/\r\n?/g, '\n').normalize('NFC');
}

/** Code points of a string. Indexing in this package is in code points, not UTF-16. */
export function cps(s: string): string[] {
  return Array.from(s);
}

export function cpLen(s: string): number {
  return Array.from(s).length;
}

export function cpSlice(s: string, start: number, end?: number): string {
  return Array.from(s).slice(start, end).join('');
}

/** One UTF-16 character per code point, so diff-match-patch indexes match code points. */
export function shadow(s: string): string {
  let out = '';
  for (const cp of s) out += (cp.codePointAt(0)! > 0xffff ? '\uFFFD' : cp);
  return out;
}

export function levenshtein(a: string, b: string): number {
  const aa = Array.from(a);
  const bb = Array.from(b);
  if (aa.length < bb.length) return levenshtein(b, a);
  let prev = Array.from({ length: bb.length + 1 }, (_, j) => j);
  let cur = new Array<number>(bb.length + 1);
  for (let i = 1; i <= aa.length; i++) {
    cur[0] = i;
    const ca = aa[i - 1];
    for (let j = 1; j <= bb.length; j++) {
      const cost = ca === bb[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[bb.length];
}

/** sim(a, b) = 1 − levenshtein / max(len). Empty pair is 1. */
export function similarity(a: string, b: string): number {
  const max = Math.max(cpLen(a), cpLen(b));
  if (max === 0) return 1;
  return 1 - levenshtein(a, b) / max;
}

export interface LineSpan {
  /** Code-point index of the first character. */
  start: number;
  /** Exclusive, includes the newline when there is one. */
  end: number;
}

export function lineSpans(source: string): LineSpan[] {
  const chars = cps(source);
  const lines: LineSpan[] = [];
  let start = 0;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === '\n') {
      lines.push({ start, end: i + 1 });
      start = i + 1;
    }
  }
  if (start <= chars.length) lines.push({ start, end: chars.length });
  return lines;
}

/**
 * Context immediately before `start` (or after `end` when `side` is suffix).
 * Preferred size is `contextLines` complete lines, at least `contextMin` code
 * points when the lines are short, capped at `contextMax` (SPEC §5.1).
 */
export function takeContext(
  source: string,
  start: number,
  end: number,
  side: 'prefix' | 'suffix',
  opts: { contextLines: number; contextMin: number; contextMax: number },
): string {
  const chars = cps(source);
  const lines = lineSpans(source);
  if (side === 'prefix') {
    const lineIdx = Math.max(0, lines.findIndex((l) => start < l.end || l.end === chars.length));
    const idx = lineIdx < 0 ? lines.length - 1 : lineIdx;
    let fromLine = idx;
    let taken = 0;
    // The partial line that contains `start` is the innermost line.
    while (fromLine > 0 && (taken < opts.contextLines || start - lines[fromLine].start < opts.contextMin)) {
      fromLine--;
      taken++;
      if (start - lines[fromLine].start >= opts.contextMax && taken >= opts.contextLines) break;
    }
    let from = lines[fromLine].start;
    if (start - from > opts.contextMax) {
      const window = start - opts.contextMax;
      const boundary = lines.find((l) => l.start >= window && l.start < start);
      from = boundary ? boundary.start : window;
    }
    return chars.slice(from, start).join('');
  }
  const lineIdx = lines.findIndex((l) => end <= l.end);
  const idx = lineIdx < 0 ? lines.length - 1 : lineIdx;
  let toLine = idx;
  let taken = 0;
  while (toLine < lines.length - 1 && (taken < opts.contextLines || lines[toLine].end - end < opts.contextMin)) {
    toLine++;
    taken++;
    if (lines[toLine].end - end >= opts.contextMax && taken >= opts.contextLines) break;
  }
  let to = lines[toLine].end;
  if (to - end > opts.contextMax) {
    const window = end + opts.contextMax;
    const boundaries = lines.filter((l) => l.start > end && l.start <= window);
    to = boundaries.length ? boundaries[boundaries.length - 1].start : window;
  }
  return chars.slice(end, to).join('');
}

/**
 * Drop the line farthest from the quote, the way `git apply` drops one line of
 * fuzz. A trailing newline is the terminator of the last line, not an extra line.
 */
export function dropOuterLine(context: string, side: 'prefix' | 'suffix'): string {
  if (!context) return '';
  if (side === 'prefix') {
    const nl = context.indexOf('\n');
    if (nl < 0) return '';
    return context.slice(nl + 1);
  }
  const body = context.endsWith('\n') ? context.slice(0, -1) : context;
  const nl = body.lastIndexOf('\n');
  if (nl < 0) return '';
  return body.slice(0, nl + 1);
}

export interface Collapsed {
  text: string;
  /** map[i] is the code-point index in the original of collapsed code point i. */
  map: number[];
}

/**
 * Collapse runs of spaces, tabs, newlines and a leading `> ` on a Markdown
 * quote line to a single space. SPEC §9.3 step 6.
 */
export function collapseWhitespace(source: string): Collapsed {
  const chars = cps(source);
  const text: string[] = [];
  const map: number[] = [];
  let i = 0;
  const isWs = (c: string | undefined) => c === ' ' || c === '\n' || c === '\t' || c === '\r';
  while (i < chars.length) {
    const lineStart = i === 0 || chars[i - 1] === '\n';
    const quoteMark = lineStart && chars[i] === '>' && chars[i + 1] === ' ';
    if (isWs(chars[i]) || quoteMark) {
      const start = i;
      while (i < chars.length) {
        if (isWs(chars[i])) {
          i++;
          continue;
        }
        if (chars[i - 1] === '\n' && chars[i] === '>' && chars[i + 1] === ' ') {
          i += 2;
          continue;
        }
        break;
      }
      text.push(' ');
      map.push(start);
      continue;
    }
    text.push(chars[i]);
    map.push(i);
    i++;
  }
  return { text: text.join(''), map };
}

export interface Heading {
  level: number;
  text: string;
  start: number;
  end: number;
}

/** Headings outside fenced code blocks. `#` lines inside fences are ignored (SPEC §5.2). */
export function parseHeadings(source: string): Heading[] {
  const chars = cps(source);
  const out: Heading[] = [];
  let i = 0;
  let fence: string | null = null;
  while (i < chars.length) {
    let lineEnd = i;
    while (lineEnd < chars.length && chars[lineEnd] !== '\n') lineEnd++;
    const line = chars.slice(i, lineEnd).join('');
    const fenceMatch = /^(```+|~~~+)/.exec(line);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0];
      else if (line.startsWith(fence)) fence = null;
    } else if (!fence) {
      const m = /^(#{1,6})[ \t]+(.+?)\s*#*\s*$/.exec(line);
      if (m) {
        out.push({
          level: m[1].length,
          text: m[2].trim(),
          start: i,
          end: lineEnd < chars.length ? lineEnd + 1 : lineEnd,
        });
      }
    }
    i = lineEnd < chars.length ? lineEnd + 1 : chars.length;
  }
  return out;
}

export function headingPathAt(source: string, index: number): string[] {
  const stack: Heading[] = [];
  for (const h of parseHeadings(source)) {
    if (h.start > index) break;
    while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop();
    stack.push(h);
  }
  return stack.map((h) => h.text);
}

export function pathOfHeading(headings: Heading[], index: number): string[] {
  const stack: Heading[] = [];
  for (let i = 0; i <= index; i++) {
    const h = headings[i];
    while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop();
    stack.push(h);
  }
  return stack.map((h) => h.text);
}

/** Markdown blocks: fenced code, a callout (blockquote run), or a blank-line paragraph. */
export function blockRanges(source: string): { start: number; end: number }[] {
  const chars = cps(source);
  const lines: { start: number; end: number; text: string }[] = [];
  let i = 0;
  while (i < chars.length) {
    let lineEnd = i;
    while (lineEnd < chars.length && chars[lineEnd] !== '\n') lineEnd++;
    const end = lineEnd < chars.length ? lineEnd + 1 : lineEnd;
    lines.push({ start: i, end, text: chars.slice(i, lineEnd).join('') });
    i = end;
    if (i >= chars.length) break;
  }
  const blocks: { start: number; end: number }[] = [];
  let k = 0;
  while (k < lines.length) {
    const line = lines[k];
    if (line.text.trim() === '') {
      k++;
      continue;
    }
    const fence = /^(```+|~~~+)/.exec(line.text);
    if (fence) {
      const mark = fence[1][0];
      let j = k + 1;
      while (j < lines.length && !lines[j].text.startsWith(mark.repeat(3)) && !new RegExp(`^${mark}{3,}`).test(lines[j].text)) j++;
      const last = j < lines.length ? j : j - 1;
      blocks.push({ start: line.start, end: lines[Math.min(last, lines.length - 1)].end });
      k = last + 1;
      continue;
    }
    if (line.text.startsWith('>')) {
      let j = k + 1;
      while (j < lines.length && (lines[j].text.startsWith('>') || lines[j].text.trim() === '')) {
        if (lines[j].text.trim() === '' && (j + 1 >= lines.length || !lines[j + 1].text.startsWith('>'))) break;
        j++;
      }
      blocks.push({ start: line.start, end: lines[j - 1].end });
      k = j;
      continue;
    }
    let j = k + 1;
    while (j < lines.length && lines[j].text.trim() !== '' && !lines[j].text.startsWith('>') && !/^(```+|~~~+)/.test(lines[j].text)) j++;
    blocks.push({ start: line.start, end: lines[j - 1].end });
    k = j;
  }
  return blocks;
}

/** Blocks that contain the code-point range [start, end). */
export function zoneRange(source: string, start: number, end: number): { start: number; end: number } {
  const blocks = blockRanges(source).filter((b) => b.end > start && b.start < end);
  if (!blocks.length) return { start, end };
  return { start: blocks[0].start, end: blocks[blocks.length - 1].end };
}

export function sectionRange(source: string, headingPath: string[]): { start: number; end: number } | null {
  const headings = parseHeadings(source);
  for (let i = 0; i < headings.length; i++) {
    const path = pathOfHeading(headings, i);
    if (path.length === headingPath.length && path.every((t, k) => t === headingPath[k])) {
      const level = headings[i].level;
      let end = cpLen(source);
      for (let j = i + 1; j < headings.length; j++) {
        if (headings[j].level <= level) {
          end = headings[j].start;
          break;
        }
      }
      return { start: headings[i].start, end };
    }
  }
  return null;
}
