import { execFileSync } from 'node:child_process';

const bases = [process.env.POLICY_BASE, 'origin/main', 'main'].filter(Boolean);
let files = [];
let compared = false;
for (const base of bases) {
  try {
    const out = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { encoding: 'utf8' });
    files = out.split('\n').filter(Boolean);
    compared = true;
    break;
  } catch {
    continue;
  }
}
if (!compared) {
  console.log(`::warning::could not compare HEAD against ${bases.join(', ')}`);
  process.exit(0);
}

const code = files.some((file) => file.startsWith('modules/') || file.startsWith('packages/'));
const docs = files.some((file) => file.startsWith('openspec/') || file.startsWith('docs/'));
const skipped = process.env.NO_SPEC_CHANGE === 'true';
if (code && !docs && !skipped) {
  console.log(
    '::warning::modules or packages changed without openspec or docs. Add the no-spec-change label when that is intentional.',
  );
} else {
  console.log('spec pairing ok');
}
