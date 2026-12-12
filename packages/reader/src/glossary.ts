// glossary.yml: loading, extraction from the existing Markdown table, generation of the .md file.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';
import type { Glossary, GlossaryEntry } from './types.ts';
import { normalizeSource, stripMd, termId, pluralCandidates, tolerantPattern } from './text.ts';

const HEADER_RE = /^\| *Terme français *\|/;

function splitRow(line: string): string[] {
  // | a | b | c | d |  → [a, b, c, d] (cells never contain "|")
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

/** Extracts a structured glossary from the existing Markdown (4-column table). */
export function parseGlossaryMarkdown(md: string, file: string): Glossary {
  const src = normalizeSource(md);
  const lines = src.split('\n');
  const h = lines.findIndex((l) => HEADER_RE.test(l));
  if (h === -1) throw new Error(`${file}: table "| Terme français |" not found`);
  const header = splitRow(lines[h]) as [string, string, string, string];
  if (header.length !== 4) throw new Error(`${file}: the header must have 4 columns`);
  if (!/^\|(-+\|){4}$/.test(lines[h + 1])) throw new Error(`${file}: unexpected separator line: ${lines[h + 1]}`);
  let i = h + 2;
  const rows: string[][] = [];
  for (; i < lines.length && lines[i].startsWith('|'); i++) {
    const r = splitRow(lines[i]);
    if (r.length !== 4) throw new Error(`${file}:${i + 1}: ${r.length} columns instead of 4`);
    rows.push(r);
  }
  const seen = new Map<string, number>();
  const entries: GlossaryEntry[] = rows.map(([term, en, definition, introduced]) => {
    let id = termId(term);
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    if (n) id = `${id}-${n}`;
    return { id, term, en, definition, introduced };
  });
  return {
    schema: 1,
    file,
    preamble: lines.slice(0, h).join('\n'),
    header,
    entries,
    postamble: lines.slice(i).join('\n'),
  };
}

/** Generates the glossary Markdown from the YAML (byte-for-byte the expected file). */
export function generateGlossaryMarkdown(g: Glossary): string {
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [
    g.preamble,
    row(g.header),
    '|---|---|---|---|',
    ...g.entries.map((e) => row([e.term, e.en, e.definition, e.introduced])),
    g.postamble ?? '',
  ].join('\n');
}

export function loadGlossary(bookDir: string): Glossary | null {
  const p = join(bookDir, 'glossary.yml');
  if (!existsSync(p)) return null;
  const g = YAML.parse(readFileSync(p, 'utf8')) as Glossary;
  return g;
}

export function dumpGlossary(g: Glossary): string {
  const head = [
    '# Book glossary: source of truth. Entry content stays in the book language (French).',
    `# ${g.file} is generated from this file: npm --prefix tools/reader run gen-glossary`,
    '# Renderer fields: forms (variants), aliases (case-sensitive names), case_sensitive,',
    '# link (auto: first occurrence per chapter; first: first occurrence in the book; never), see (cross-reference).',
    '# Schema: tools/reader/SPEC.md, section "glossary.yml".',
    '',
  ].join('\n');
  return head + YAML.stringify(g, { lineWidth: 0, blockQuote: 'literal' });
}

const COMMON_WORDS = new Set(['modèle', 'agent', 'outil', 'contexte', 'tour', 'cycle', 'exemple', 'variable', 'lot', 'cible', 'guide', 'prédiction', 'coût']);

/**
 * Adds renderer fields to extracted entries, using the book text: plural forms
 * actually used, case-sensitive acronyms, "→ voir" cross-references, and the
 * link policy for words that are too common.
 */
export function enrichEntries(entries: GlossaryEntry[], bookText: string): GlossaryEntry[] {
  const text = bookText.replace(/\*/g, '');
  const count = (form: string, cs: boolean) => {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_\\-])${tolerantPattern(form)}(?![\\p{L}\\p{N}_\\-])`, cs ? 'gu' : 'giu');
    return (text.match(re) ?? []).length;
  };
  const byPlain = new Map<string, string>();
  for (const e of entries) byPlain.set(stripMd(e.term).toLowerCase(), e.id);
  return entries.map((e) => {
    const out: GlossaryEntry = { ...e };
    let plain = stripMd(e.term);
    const paren = /^(.*?)\s*\(([^)]*)\)$/.exec(plain);
    const forms: string[] = [];
    if (paren) {
      plain = paren[1];
      // "moindre privilège (principe du)" → "principe du moindre privilège"
      const inv = `${paren[2]} ${paren[1]}`;
      if (count(inv, false)) forms.push(inv);
    }
    const cs = /^[A-Z0-9][A-Z0-9-]+$/.test(plain) || /\p{Ll}\p{Lu}|-\p{Lu}/u.test(plain);
    if (cs) out.case_sensitive = true;
    if (!cs) for (const c of pluralCandidates(plain)) if (count(c, false)) forms.push(c);
    if (forms.length) out.forms = [...new Set(forms)];
    const see = /^→ voir (.+)$/.exec(e.definition.trim());
    if (see) {
      const target = byPlain.get(stripMd(see[1]).toLowerCase());
      if (target && target !== e.id) out.see = target;
    }
    const single = !/\s/.test(plain);
    if (single && (COMMON_WORDS.has(plain.toLowerCase()))) out.link = 'first';
    return out;
  });
}
