import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];

function diffNames(base) {
  const out = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], {
    cwd: root,
    encoding: 'utf8',
  });
  return out.split('\n').filter(Boolean);
}

function changedFiles() {
  const bases = [process.env.POLICY_BASE, 'origin/main', 'main'].filter(Boolean);
  for (const base of bases) {
    try {
      return diffNames(base);
    } catch {
      continue;
    }
  }
  failures.push(`could not diff HEAD against ${bases.join(', ')}`);
  return [];
}

const workflowEdits = changedFiles().filter((file) => file.startsWith('.github/workflows/'));
if (workflowEdits.length > 0) {
  failures.push(
    `refusing a diff that touches .github/workflows/ (copy deploy/workflows/ by hand):\n${workflowEdits.map((file) => `  ${file}`).join('\n')}`,
  );
}

const colorPattern = /\b(green|emerald|lime)\b/i;
const uiExt = new Set(['.css', '.tsx', '.astro']);

function walk(dir, visit) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '.git' || name === '.astro') continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, visit);
    else visit(path);
  }
}

walk(root, (path) => {
  const ext = path.slice(path.lastIndexOf('.'));
  if (!uiExt.has(ext)) return;
  const text = readFileSync(path, 'utf8');
  if (!colorPattern.test(text)) return;
  failures.push(`${relative(root, path)} uses green, emerald, or lime`);
});

const serviceRoots = ['modules/annotation', 'packages/platform', 'packages/anchoring', 'deploy'];
const writePattern = /octokit|api\.github\.com|git push|['"]git['"]\s*,\s*['"]push['"]/;
const codeExt = new Set(['.ts', '.tsx', '.mjs', '.js', '.sh', '.mjs']);

for (const service of serviceRoots) {
  walk(join(root, service), (path) => {
    const ext = path.slice(path.lastIndexOf('.'));
    if (!codeExt.has(ext)) return;
    const text = readFileSync(path, 'utf8');
    if (!writePattern.test(text)) return;
    failures.push(`${relative(root, path)} mentions octokit, api.github.com, or git push`);
  });
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('policy ok');
