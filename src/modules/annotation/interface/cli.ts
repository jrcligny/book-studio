/**
 * Small HTTP client for a running annotation service.
 * Usage: annot list | annot triage | annot reconcile | annot export
 */
const base = process.env.ANNOT_URL || 'http://127.0.0.1:3000';
const role = process.env.ANNOT_ROLE || 'reviewer';
const cmd = process.argv[2] || 'list';
const headers = { 'x-annot-request': '1', 'x-annot-dev-role': role, 'content-type': 'application/json' };

async function main() {
  if (cmd === 'list') return print(await get('/api/v1/annotations'));
  if (cmd === 'triage') return print(await get('/api/v1/triage'));
  if (cmd === 'verdicts') return print(await get('/api/v1/verdicts'));
  if (cmd === 'reconcile') return print(await send('/api/v1/reconcile', {}));
  if (cmd === 'export') {
    const res = await fetch(`${base}/api/v1/annotations/export.jsonl`, { headers });
    process.stdout.write(await res.text());
    if (!res.ok) process.exitCode = 1;
    return;
  }
  console.error('commands: list, triage, verdicts, reconcile, export');
  process.exitCode = 1;
}

async function get(path: string) {
  const res = await fetch(base + path, { headers });
  return { status: res.status, body: await res.json() };
}

async function send(path: string, body: unknown) {
  const res = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

function print(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
