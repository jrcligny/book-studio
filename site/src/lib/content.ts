import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import GithubSlugger from 'github-slugger';
import { Marked, Renderer, type Tokens } from 'marked';

function findRepoRoot(): string {
  const starts = [process.cwd(), dirname(fileURLToPath(import.meta.url))];
  for (const start of starts) {
    let dir = start;
    for (let i = 0; i < 8; i += 1) {
      if (existsSync(join(dir, 'openspec', 'config.yaml'))) return dir;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  throw new Error('Could not find openspec/config.yaml from the specs site');
}

const repoRoot = findRepoRoot();

export const DOMAIN_ORDER = [
  'reader',
  'annotations',
  'anchoring',
  'reconcile',
  'mcp',
  'exports',
  'translation',
] as const;

export interface Step {
  keyword: 'GIVEN' | 'WHEN' | 'THEN' | 'AND';
  html: string;
}

export interface Scenario {
  name: string;
  steps: Step[];
  proseHtml: string;
}

export interface Requirement {
  name: string;
  slug: string;
  html: string;
  scenarios: Scenario[];
}

export interface SpecDocument {
  id: string;
  title: string;
  status: string;
  summary: string;
  purposeHtml: string;
  requirements: Requirement[];
  relatedHtml: string;
  requirementCount: number;
  scenarioCount: number;
  sourcePath: string;
}

export interface DocPage {
  id: string;
  title: string;
  description: string;
  kind: 'markdown' | 'schema' | 'example';
  sourcePath: string;
}

export const DOC_PAGES: DocPage[] = [
  {
    id: 'annotations',
    title: 'Annotation specification',
    description: 'Architecture, decisions D1–D21, and the annotation MVP notes.',
    kind: 'markdown',
    sourcePath: 'docs/annotations/SPEC.md',
  },
  {
    id: 'reader',
    title: 'Reader specification',
    description: 'Renderer, source map, site shell, and the published package contract.',
    kind: 'markdown',
    sourcePath: 'docs/reader/SPEC.md',
  },
  {
    id: 'translation',
    title: 'Translation design',
    description: 'Manual English edition. Specified, not built.',
    kind: 'markdown',
    sourcePath: 'docs/translation/DESIGN.md',
  },
  {
    id: 'exports',
    title: 'Exports design',
    description: 'Book PDF and cheat sheets. Specified, not built.',
    kind: 'markdown',
    sourcePath: 'docs/exports/DESIGN.md',
  },
  {
    id: 'schema',
    title: 'Event schema',
    description: 'JSON Schema for one annotation event and for each JSONL export line.',
    kind: 'schema',
    sourcePath: 'docs/annotations/annotation-event.schema.json',
  },
  {
    id: 'example',
    title: 'Sample export',
    description: 'example.jsonl, the canonical sample of nineteen annotation events.',
    kind: 'example',
    sourcePath: 'docs/annotations/example.jsonl',
  },
];

const SITE_TARGETS: Record<string, string> = {
  'docs/annotations/SPEC.md': 'docs/annotations/',
  'docs/reader/SPEC.md': 'docs/reader/',
  'docs/translation/DESIGN.md': 'docs/translation/',
  'docs/exports/DESIGN.md': 'docs/exports/',
  'docs/annotations/annotation-event.schema.json': 'docs/schema/',
  'docs/annotations/example.jsonl': 'docs/example/',
};

export function loadSpecs(base: string): SpecDocument[] {
  const dir = join(repoRoot, 'openspec', 'specs');
  const ids = readdirSync(dir).filter((name) => statSync(join(dir, name)).isDirectory());
  const specs = ids.map((id) => parseSpec(id, base));
  return specs.sort((a, b) => orderOf(a.id) - orderOf(b.id));
}

export function loadSpec(id: string, base: string): SpecDocument {
  return parseSpec(id, base);
}

export function specIds(): string[] {
  const dir = join(repoRoot, 'openspec', 'specs');
  return readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .sort((a, b) => orderOf(a) - orderOf(b));
}

function orderOf(id: string): number {
  const index = DOMAIN_ORDER.indexOf(id as (typeof DOMAIN_ORDER)[number]);
  return index === -1 ? DOMAIN_ORDER.length : index;
}

function parseSpec(id: string, base: string): SpecDocument {
  const sourcePath = join('openspec', 'specs', id, 'spec.md');
  const absolute = join(repoRoot, sourcePath);
  const text = readFileSync(absolute, 'utf8').replace(/\r\n?/g, '\n');
  const title = (text.match(/^#\s+(.+)$/m)?.[1] ?? id).trim();
  const purpose = sliceSection(text, 'Purpose') ?? '';
  const requirementsRaw = sliceSection(text, 'Requirements') ?? '';
  const related = sliceSection(text, 'Related') ?? '';
  const statusLine = purpose.split('\n').map((line) => line.trim()).find((line) => line.startsWith('Status:')) ?? '';
  const status = statusLine.replace(/^Status:\s*/, '').replace(/\.$/, '');
  const summary = purpose
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('Status:'))
    .join(' ')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ');
  const slugger = new GithubSlugger();
  const requirements = requirementsRaw
    .split(/^### Requirement:\s+/m)
    .slice(1)
    .map((block) => parseRequirement(block, sourcePath, base, slugger));
  return {
    id,
    title,
    status,
    summary,
    purposeHtml: renderMarkdown(purpose, sourcePath, base),
    requirements,
    relatedHtml: related.trim() ? renderMarkdown(related, sourcePath, base) : '',
    requirementCount: requirements.length,
    scenarioCount: requirements.reduce((sum, requirement) => sum + requirement.scenarios.length, 0),
    sourcePath,
  };
}

function parseRequirement(block: string, sourcePath: string, base: string, slugger: GithubSlugger): Requirement {
  const [first, ...rest] = block.split('\n');
  const name = first.trim();
  const lines = rest.join('\n');
  const scenarioSplit = lines.search(/^#### Scenario:/m);
  const description = scenarioSplit === -1 ? lines : lines.slice(0, scenarioSplit);
  const scenarioSource = scenarioSplit === -1 ? '' : lines.slice(scenarioSplit);
  const scenarios = scenarioSource
    .split(/^#### Scenario:\s+/m)
    .slice(1)
    .map((scenario) => parseScenario(scenario, sourcePath, base));
  return {
    name,
    slug: slugger.slug(name),
    html: renderMarkdown(description.trim(), sourcePath, base),
    scenarios,
  };
}

function parseScenario(block: string, sourcePath: string, base: string): Scenario {
  const [first, ...rest] = block.split('\n');
  const steps: Step[] = [];
  const prose: string[] = [];
  for (const line of rest) {
    const match = line.match(/^- \*\*(GIVEN|WHEN|THEN|AND)\*\*\s*(.*)$/i);
    if (match) {
      steps.push({ keyword: match[1].toUpperCase() as Step['keyword'], html: renderInline(match[2]) });
    } else {
      prose.push(line);
    }
  }
  const proseText = prose.join('\n').trim();
  return {
    name: first.trim(),
    steps,
    proseHtml: proseText ? renderMarkdown(proseText, sourcePath, base) : '',
  };
}

function sliceSection(text: string, title: string): string | null {
  const match = new RegExp(`^## ${title}\\s*$`, 'm').exec(text);
  if (!match) return null;
  const rest = text.slice(match.index + match[0].length);
  const next = rest.search(/^##\s+/m);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}

export function renderDoc(page: DocPage, base: string): string {
  const absolute = join(repoRoot, page.sourcePath);
  if (page.kind === 'markdown') {
    return renderMarkdown(readFileSync(absolute, 'utf8'), page.sourcePath, base);
  }
  if (page.kind === 'schema') {
    return renderSchema(readFileSync(absolute, 'utf8'), base);
  }
  return renderExample(readFileSync(absolute, 'utf8'));
}

function renderSchema(raw: string, base: string): string {
  const schema = JSON.parse(raw) as {
    title?: string;
    description?: string;
    $id?: string;
    properties?: { type?: { enum?: string[] } };
    $defs?: Record<string, unknown>;
  };
  const types = schema.properties?.type?.enum ?? [];
  const defs = Object.keys(schema.$defs ?? {});
  const typeList = types.map((type) => `<li><code>${escapeHtml(type)}</code></li>`).join('');
  const defList = defs.map((name) => `<li><code>${escapeHtml(name)}</code></li>`).join('');
  return `<p class="lede">${escapeHtml(schema.description ?? '')}</p>
<p>Schema id: <a href="${escapeAttr(schema.$id ?? '#')}">${escapeHtml(schema.$id ?? '')}</a></p>
<h2 id="event-types">Event types</h2>
<ul>${typeList}</ul>
<h2 id="definitions">Definitions</h2>
<ul>${defList}</ul>
<p>The file is rendered from <code>docs/annotations/annotation-event.schema.json</code>. Sample lines that must satisfy it are on the <a href="${escapeAttr(base)}docs/example/">sample export</a> page.</p>
<h2 id="source">Source</h2>
<pre class="source"><code>${escapeHtml(raw.trim())}</code></pre>`;
}

function renderExample(raw: string): string {
  const lines = raw.trim().split('\n').filter((line) => line.length > 0);
  const items = lines.map((line, index) => {
    const event = JSON.parse(line) as {
      seq?: number;
      type?: string;
      annotation_id?: string;
      actor?: { kind?: string; id?: string };
      category?: string;
      decision?: string;
      verdict?: string;
    };
    const bits = [
      event.category ? `category ${event.category}` : '',
      event.verdict ? `verdict ${event.verdict}` : '',
      event.decision ? `decision ${event.decision}` : '',
      event.actor?.kind ? `${event.actor.kind}${event.actor.id ? `:${event.actor.id}` : ''}` : '',
    ].filter(Boolean);
    return `<details class="event">
<summary><span class="seq">${event.seq ?? index + 1}</span> <code>${escapeHtml(event.type ?? 'event')}</code> <span class="muted">${escapeHtml(bits.join(' · '))}</span></summary>
<pre class="source"><code>${escapeHtml(JSON.stringify(event, null, 2))}</code></pre>
</details>`;
  });
  return `<p class="lede">${lines.length} export lines, in <code>seq</code> order. Each line is one annotation event and validates against the event schema.</p>${items.join('\n')}`;
}

function renderInline(source: string): string {
  const html = markdown().parseInline(source, { async: false });
  return typeof html === 'string' ? html : '';
}

function markdown(): Marked {
  return new Marked({ gfm: true, breaks: false });
}

function renderMarkdown(source: string, fromFile: string, base: string): string {
  const slugger = new GithubSlugger();
  const renderer = new Renderer();
  renderer.heading = ({ text, depth }: Tokens.Heading) => {
    const plain = text.replace(/<[^>]+>/g, '');
    const id = slugger.slug(plain);
    return `<h${depth} id="${escapeAttr(id)}">${text}</h${depth}>\n`;
  };
  renderer.link = ({ href, title, text }: Tokens.Link) => {
    const url = rewriteHref(href, fromFile, base);
    const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
    const external = /^https?:/i.test(url);
    const extra = external ? ' rel="noopener noreferrer"' : '';
    return `<a href="${escapeAttr(url)}"${titleAttr}${extra}>${text}</a>`;
  };
  renderer.code = ({ text, lang }: Tokens.Code) => {
    const className = lang ? ` class="language-${escapeAttr(lang)}"` : '';
    return `<pre class="source"><code${className}>${escapeHtml(text)}</code></pre>\n`;
  };
  const marked = markdown();
  marked.use({ renderer });
  const html = marked.parse(source, { async: false });
  return typeof html === 'string' ? html : '';
}

function rewriteHref(href: string, fromFile: string, base: string): string {
  if (!href || href.startsWith('#') || /^(https?:|mailto:)/i.test(href)) return href;
  const hashIndex = href.indexOf('#');
  const pathPart = hashIndex === -1 ? href : href.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : href.slice(hashIndex);
  if (!pathPart) return href;
  const absolute = normalize(join(repoRoot, dirname(fromFile), pathPart));
  const rel = relative(repoRoot, absolute).split('\\').join('/');
  if (rel.startsWith('..')) return href;
  const mapped = SITE_TARGETS[rel];
  if (mapped) return `${base}${mapped}${hash}`;
  const spec = rel.match(/^openspec\/specs\/([^/]+)\/spec\.md$/);
  if (spec) return `${base}specs/${spec[1]}/${hash}`;
  return `https://github.com/jrcligny/book-studio/blob/main/${rel}${hash}`;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function escapeAttr(value: string): string {
  return escapeHtml(value);
}
