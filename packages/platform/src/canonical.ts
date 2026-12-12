/** Canonical JSON of SPEC §4.8: sorted keys, compact separators, raw UTF-8. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as object).sort()) out[key] = sortKeys((value as Record<string, unknown>)[key]);
    return out;
  }
  return value;
}

export function canonicalJsonl(events: unknown[]): string {
  return events.map((e) => canonicalJson(e)).join('\n') + (events.length ? '\n' : '');
}
