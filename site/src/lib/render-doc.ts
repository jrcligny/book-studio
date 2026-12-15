import { readFileSync } from 'node:fs';
import { escapeHtml, renderMarkdown, repoFile, type DocPage } from './content';

export function renderDoc(page: DocPage, base: string): string {
  const absolute = repoFile(page.sourcePath);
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
<p>Schema id: <a href="${escapeHtml(schema.$id ?? '#')}">${escapeHtml(schema.$id ?? '')}</a></p>
<h2 id="event-types">Event types</h2>
<ul>${typeList}</ul>
<h2 id="definitions">Definitions</h2>
<ul>${defList}</ul>
<p>The file is rendered from <code>docs/annotations/annotation-event.schema.json</code>. Sample lines that must satisfy it are on the <a href="${escapeHtml(base)}docs/example/">sample export</a> page.</p>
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
