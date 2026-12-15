#!/usr/bin/env node
/**
 * Checks OpenSpec layout and example.jsonl, then runs the OpenSpec CLI.
 *
 * Usage: node scripts/validate-specs.mjs
 * Exits 1 when a spec, the sample export, or `openspec validate` fails.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const specsDir = join(root, 'openspec', 'specs');
const require = createRequire(import.meta.url);

const errors = [];
function fail(message) {
  errors.push(message);
}

const SHALL = /\b(SHALL|MUST)\b/;
const TRIGGER = /(?:\*\*|__)(?:WHEN|GIVEN):?(?:\*\*|__)/i;
const OUTCOME = /(?:\*\*|__)THEN:?(?:\*\*|__)/i;

function checkSpec(dirName, file) {
  const rel = relative(root, file);
  const text = readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
  if (!text.startsWith('# ')) fail(`${rel}: must start with an H1 title`);

  const purpose = section(text, 'Purpose');
  const requirements = section(text, 'Requirements');
  if (purpose == null) fail(`${rel}: missing ## Purpose`);
  if (requirements == null) fail(`${rel}: missing ## Requirements`);
  if (purpose != null) {
    const body = purpose.trim();
    if (body.length < 50) fail(`${rel}: Purpose is shorter than 50 characters`);
    if (/^\s*(TBD|TODO)\b/i.test(body)) fail(`${rel}: Purpose is still a placeholder`);
  }
  if (requirements == null) return;

  const blocks = requirements.split(/^### Requirement: /m).slice(1);
  if (blocks.length === 0) fail(`${rel}: no ### Requirement: blocks`);
  blocks.forEach((block, index) => checkRequirement(rel, block, index));
}

function checkRequirement(rel, block, index) {
  const name = block.split('\n', 1)[0].trim();
  const bodyLines = block.split('\n').slice(1);
  const description = [];
  for (const line of bodyLines) {
    if (/^####\s+/.test(line)) break;
    if (line.trim()) description.push(line.trim());
  }
  const descriptionText = description.join('\n');
  const label = `${rel}: Requirement "${name || index + 1}"`;
  if (!name) fail(`${label} has an empty name`);
  if (!descriptionText) fail(`${label} has no description`);
  else if (!SHALL.test(descriptionText)) fail(`${label} description must contain SHALL or MUST`);
  if (descriptionText.length > 500) {
    fail(`${label} description is ${descriptionText.length} characters (max 500)`);
  }
  const scenarios = [...block.matchAll(/^#### Scenario: (.+)$/gm)];
  if (scenarios.length === 0) fail(`${label} needs at least one #### Scenario:`);
  scenarios.forEach((match) => checkScenario(label, block, match));
}

function checkScenario(label, block, match) {
  const start = match.index + match[0].length;
  const rest = block.slice(start);
  const next = rest.search(/^####\s+/m);
  const scenarioBody = next === -1 ? rest : rest.slice(0, next);
  const scenarioName = match[1].trim();
  if (!scenarioBody.trim()) fail(`${label} scenario "${scenarioName}" is empty`);
  if (!TRIGGER.test(scenarioBody)) fail(`${label} scenario "${scenarioName}" needs **GIVEN** or **WHEN**`);
  if (!OUTCOME.test(scenarioBody)) fail(`${label} scenario "${scenarioName}" needs **THEN**`);
}

function section(text, title) {
  const re = new RegExp(`^## ${title}\\s*$`, 'm');
  const match = re.exec(text);
  if (!match) return null;
  const start = match.index + match[0].length;
  const rest = text.slice(start);
  const next = rest.search(/^##\s+/m);
  return next === -1 ? rest : rest.slice(0, next);
}

const domains = readdirSync(specsDir).filter((name) => statSync(join(specsDir, name)).isDirectory());
if (domains.length === 0) fail('openspec/specs has no domains');
for (const name of domains) {
  const spec = join(specsDir, name, 'spec.md');
  if (!existsSync(spec)) fail(`openspec/specs/${name}/spec.md is missing`);
  else checkSpec(name, spec);
}

const config = join(root, 'openspec', 'config.yaml');
if (!existsSync(config)) fail('openspec/config.yaml is missing');
else {
  const yaml = readFileSync(config, 'utf8');
  if (!/^schema:\s*spec-driven\s*$/m.test(yaml)) fail('openspec/config.yaml must set schema: spec-driven');
}

validateExample();

if (errors.length) {
  console.error(`OpenSpec structure check failed (${errors.length}):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(`OpenSpec structure ok (${domains.length} domains: ${domains.sort().join(', ')})`);
console.log('example.jsonl matches annotation-event.schema.json');

const cli = join(root, 'node_modules', '.bin', 'openspec');
if (!existsSync(cli)) {
  console.error('OpenSpec CLI is not installed. Run npm ci so @fission-ai/openspec is available.');
  process.exit(1);
}
const run = spawnSync(cli, ['validate', '--specs', '--strict', '--no-interactive'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, OPENSPEC_TELEMETRY: '0' },
});
if (run.status !== 0) process.exit(run.status ?? 1);

function validateExample() {
  let Ajv2020;
  let addFormats;
  try {
    Ajv2020 = require('ajv/dist/2020.js').default;
    addFormats = require('ajv-formats').default;
  } catch (error) {
    fail(`cannot load ajv (${error.message}). Run npm ci from the repository root.`);
    return;
  }
  const schemaPath = join(root, 'docs', 'annotations', 'annotation-event.schema.json');
  const examplePath = join(root, 'docs', 'annotations', 'example.jsonl');
  const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
  const ajv = new Ajv2020({ allErrors: true, strict: false, unevaluated: true });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  const lines = readFileSync(examplePath, 'utf8').trim().split('\n').filter((line) => line.length > 0);
  if (lines.length === 0) fail('example.jsonl is empty');
  lines.forEach((line, index) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch (error) {
      fail(`example.jsonl line ${index + 1} is not JSON (${error.message})`);
      return;
    }
    if (!validate(event)) {
      const detail = (validate.errors ?? []).map((item) => `${item.instancePath || '/'} ${item.message}`).join('; ');
      fail(`example.jsonl line ${index + 1} (${event.type ?? 'unknown'}) failed schema: ${detail}`);
    }
  });
}
