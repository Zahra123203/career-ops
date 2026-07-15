#!/usr/bin/env node
/**
 * tests/eval-runner.mjs — Golden eval harness for scoring fixtures
 *
 * Offline (default): validates each tests/fixtures/<name>/ fixture's
 * structure (jd.md, profile.md, expected.yml) and runs compute-score.mjs
 * against the expected per-dimension scores, asserting the weighted Global
 * lands within the expected band. Pure file/math checks -- no network, no
 * tokens.
 *
 * --live: if the `claude` CLI is on PATH, additionally runs each fixture's
 * JD + profile through `claude -p` with an oferta-style evaluation prompt
 * and asserts archetype + score band from the live response. Skipped (not
 * failed) when `claude` isn't available, since this path costs tokens and
 * needs network.
 *
 * Usage:
 *   node tests/eval-runner.mjs           # offline
 *   node tests/eval-runner.mjs --live    # + live claude run, if available
 */

import { readFileSync, readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execSync, execFileSync } from 'child_process';
import { loadScores } from '../lib/tracker.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(__dirname);
const FIXTURES_DIR = join(__dirname, 'fixtures');
const LIVE = process.argv.includes('--live');
const REQUIRED_DIMS = loadScores().dimensions.map((d) => d.key);

let passed = 0;
let failed = 0;

function pass(msg) { console.log(`  ✅ ${msg}`); passed++; }
function fail(msg) { console.log(`  ❌ ${msg}`); failed++; }

// ponytail: flat hand-rolled reader for expected.yml, same style as
// lib/tracker.mjs's loadStates/loadScores -- scalars plus one nested
// `dimensions:` block of indented `key: value` lines. Ceiling: anything
// with real nesting or lists needs js-yaml.
function loadExpected(path) {
  const raw = readFileSync(path, 'utf-8');
  const result = { dimensions: {} };
  let inDimensions = false;
  for (const line of raw.split('\n')) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    if (/^dimensions:\s*$/.test(line)) { inDimensions = true; continue; }
    if (inDimensions) {
      const dimMatch = line.match(/^\s+([a-z_]+):\s*([\d.]+)\s*$/);
      if (dimMatch) { result.dimensions[dimMatch[1]] = parseFloat(dimMatch[2]); continue; }
      inDimensions = false; // dedented back out of the block
    }
    const scalarMatch = line.match(/^([a-z_]+):\s*(.+?)\s*$/);
    if (scalarMatch) {
      const [, key, rawValue] = scalarMatch;
      result[key] = /^-?[\d.]+$/.test(rawValue) ? parseFloat(rawValue) : rawValue.replace(/^"(.*)"$/, '$1');
    }
  }
  return result;
}

function hasClaudeCli() {
  try {
    execSync('command -v claude', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function runLiveCheck(name, jd, profile, expected) {
  const prompt = `You are running the career-ops "oferta" evaluation (see modes/oferta.md and modes/_shared.md) against a FICTIONAL job description and FICTIONAL candidate profile, for offline eval purposes only. Do not read real cv.md/profile.yml -- use ONLY the text below.

--- FICTIONAL CANDIDATE PROFILE ---
${profile}

--- FICTIONAL JOB DESCRIPTION ---
${jd}

Detect the archetype and score the 5 weighted dimensions per modes/_shared.md and templates/scores.yml. Respond with ONLY a JSON object: {"archetype": "<detected archetype>", "global_score": <number 1-5>}`;

  try {
    const raw = execFileSync('claude', ['-p', prompt], { cwd: ROOT, encoding: 'utf-8', timeout: 120000 });
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) { fail(`${name} (live): no JSON found in claude output`); return; }
    const result = JSON.parse(jsonMatch[0]);

    if (result.archetype === expected.archetype) {
      pass(`${name} (live): archetype matches ("${result.archetype}")`);
    } else {
      fail(`${name} (live): archetype "${result.archetype}" != expected "${expected.archetype}"`);
    }

    const diff = Math.abs(result.global_score - expected.expected_global);
    if (diff <= expected.tolerance) {
      pass(`${name} (live): score ${result.global_score} within band (${expected.expected_global} +/- ${expected.tolerance})`);
    } else {
      fail(`${name} (live): score ${result.global_score} outside band (${expected.expected_global} +/- ${expected.tolerance})`);
    }
  } catch (e) {
    fail(`${name} (live): claude invocation failed: ${e.message}`);
  }
}

if (!existsSync(FIXTURES_DIR)) {
  fail(`Fixtures dir not found: ${FIXTURES_DIR}`);
  process.exit(1);
}

const fixtures = readdirSync(FIXTURES_DIR).filter((f) =>
  existsSync(join(FIXTURES_DIR, f, 'expected.yml'))
);

if (fixtures.length === 0) {
  fail('No fixtures found in tests/fixtures/');
  process.exit(1);
}

console.log(`\n🧪 eval-runner -- ${fixtures.length} fixture(s), mode: ${LIVE ? 'live' : 'offline'}\n`);

const liveAvailable = LIVE && hasClaudeCli();
if (LIVE && !liveAvailable) {
  console.log("  ⚠️  --live requested but 'claude' CLI not found on PATH -- running offline checks only\n");
}

for (const name of fixtures) {
  const dir = join(FIXTURES_DIR, name);
  const jdPath = join(dir, 'jd.md');
  const profilePath = join(dir, 'profile.md');
  const expectedPath = join(dir, 'expected.yml');

  if (!existsSync(jdPath)) { fail(`${name}: missing jd.md`); continue; }
  if (!existsSync(profilePath)) { fail(`${name}: missing profile.md`); continue; }

  const jd = readFileSync(jdPath, 'utf-8').trim();
  const profile = readFileSync(profilePath, 'utf-8').trim();
  if (!jd) { fail(`${name}: jd.md is empty`); continue; }
  if (!profile) { fail(`${name}: profile.md is empty`); continue; }

  const expected = loadExpected(expectedPath);
  if (!expected.archetype) { fail(`${name}: expected.yml missing archetype`); continue; }
  if (typeof expected.expected_global !== 'number') { fail(`${name}: expected.yml missing expected_global`); continue; }
  if (typeof expected.tolerance !== 'number') { fail(`${name}: expected.yml missing tolerance`); continue; }
  const missingDims = REQUIRED_DIMS.filter((k) => typeof expected.dimensions[k] !== 'number');
  if (missingDims.length) { fail(`${name}: expected.yml missing dimension score(s): ${missingDims.join(', ')}`); continue; }
  pass(`${name}: fixture structure OK (jd.md, profile.md, expected.yml)`);

  // Offline self-test: run the real compute-score.mjs against the expected
  // per-dimension scores and confirm the weighted Global lands in-band.
  const flags = REQUIRED_DIMS.map((k) => `--${k}=${expected.dimensions[k]}`);
  let output;
  try {
    output = execFileSync('node', [join(ROOT, 'compute-score.mjs'), ...flags], { encoding: 'utf-8' });
  } catch (e) {
    fail(`${name}: compute-score.mjs failed: ${e.message}`);
    continue;
  }
  const globalMatch = output.match(/Global:\s*([\d.]+)\/5/);
  if (!globalMatch) { fail(`${name}: compute-score.mjs produced no Global score`); continue; }
  const computedGlobal = parseFloat(globalMatch[1]);
  const diff = Math.abs(computedGlobal - expected.expected_global);
  if (diff <= expected.tolerance) {
    pass(`${name}: compute-score Global ${computedGlobal.toFixed(1)}/5 within band (${expected.expected_global.toFixed(1)} +/- ${expected.tolerance})`);
  } else {
    fail(`${name}: compute-score Global ${computedGlobal.toFixed(1)}/5 outside band (${expected.expected_global.toFixed(1)} +/- ${expected.tolerance})`);
  }

  if (liveAvailable) runLiveCheck(name, jd, profile, expected);
}

console.log('\n' + '='.repeat(50));
console.log(`📊 eval-runner: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
