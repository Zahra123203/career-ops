#!/usr/bin/env node
/**
 * verify-pipeline.mjs — Health check for career-ops pipeline integrity
 *
 * Checks:
 * 1. All statuses are canonical (per states.yml)
 * 2. No duplicate company+role entries
 * 3. All report links point to existing files
 * 4. Scores match format X.X/5 or N/A or DUP
 * 5. All rows have proper pipe-delimited format
 * 6. No pending TSVs in tracker-additions/ (only in merged/ or archived/)
 * 7. states.yml canonical IDs for cross-system consistency
 * 8. Stored Global score matches the weighted recompute from report
 *    per-dimension lines (templates/scores.yml weights), where present
 *
 * Run: node career-ops/verify-pipeline.mjs
 */

import { readFileSync, readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { APPS_FILE, parseAppLine, parseScore, loadStates, loadScores } from './lib/tracker.mjs';

const CAREER_OPS = dirname(fileURLToPath(import.meta.url));
const ADDITIONS_DIR = join(CAREER_OPS, 'batch/tracker-additions');
const REPORTS_DIR = join(CAREER_OPS, 'reports');

// Canonical states (English) and their read-aliases, from templates/states.yml
const { canonical: CANONICAL_STATUSES_RAW, aliases: ALIASES } = loadStates();
const CANONICAL_STATUSES = CANONICAL_STATUSES_RAW.map(s => s.toLowerCase());

let errors = 0;
let warnings = 0;

function error(msg) { console.log(`❌ ${msg}`); errors++; }
function warn(msg) { console.log(`⚠️  ${msg}`); warnings++; }
function ok(msg) { console.log(`✅ ${msg}`); }

// --- Read applications.md ---
if (!existsSync(APPS_FILE)) {
  console.log('\n📊 No applications.md found. This is normal for a fresh setup.');
  console.log('   The file will be created when you evaluate your first offer.\n');
  process.exit(0);
}
const content = readFileSync(APPS_FILE, 'utf-8');
const lines = content.split('\n');

const entries = [];
for (const line of lines) {
  const app = parseAppLine(line);
  if (app) entries.push(app);
}

console.log(`\n📊 Checking ${entries.length} entries in applications.md\n`);

// --- Check 1: Canonical statuses ---
let badStatuses = 0;
for (const e of entries) {
  const clean = e.status.replace(/\*\*/g, '').trim().toLowerCase();
  // Strip trailing dates
  const statusOnly = clean.replace(/\s+\d{4}-\d{2}-\d{2}.*$/, '').trim();

  if (ALIASES.has(statusOnly) && !CANONICAL_STATUSES.includes(statusOnly)) {
    warn(`#${e.num}: Status "${e.status}" needs normalization → "${ALIASES.get(statusOnly)}"`);
  } else if (!CANONICAL_STATUSES.includes(statusOnly)) {
    error(`#${e.num}: Non-canonical status "${e.status}"`);
    badStatuses++;
  }

  // Check for markdown bold in status
  if (e.status.includes('**')) {
    error(`#${e.num}: Status contains markdown bold: "${e.status}"`);
    badStatuses++;
  }

  // Check for dates in status
  if (/\d{4}-\d{2}-\d{2}/.test(e.status)) {
    error(`#${e.num}: Status contains date: "${e.status}" — dates go in date column`);
    badStatuses++;
  }
}
if (badStatuses === 0) ok('All statuses are canonical');

// --- Check 2: Duplicates ---
const companyRoleMap = new Map();
let dupes = 0;
for (const e of entries) {
  const key = e.company.toLowerCase().replace(/[^a-z0-9]/g, '') + '::' +
    e.role.toLowerCase().replace(/[^a-z0-9 ]/g, '');
  if (!companyRoleMap.has(key)) companyRoleMap.set(key, []);
  companyRoleMap.get(key).push(e);
}
for (const [key, group] of companyRoleMap) {
  if (group.length > 1) {
    warn(`Possible duplicates: ${group.map(e => `#${e.num}`).join(', ')} (${group[0].company} — ${group[0].role})`);
    dupes++;
  }
}
if (dupes === 0) ok('No exact duplicates found');

// --- Check 3: Report links ---
let brokenReports = 0;
for (const e of entries) {
  const match = e.report.match(/\]\(([^)]+)\)/);
  if (!match) continue;
  const reportPath = join(CAREER_OPS, match[1]);
  if (!existsSync(reportPath)) {
    error(`#${e.num}: Report not found: ${match[1]}`);
    brokenReports++;
  }
}
if (brokenReports === 0) ok('All report links valid');

// --- Check 4: Score format ---
let badScores = 0;
for (const e of entries) {
  const s = e.score.replace(/\*\*/g, '').trim();
  if (!/^\d+\.?\d*\/5$/.test(s) && s !== 'N/A' && s !== 'DUP') {
    error(`#${e.num}: Invalid score format: "${e.score}"`);
    badScores++;
  }
}
if (badScores === 0) ok('All scores valid');

// --- Check 5: Row format ---
let badRows = 0;
for (const line of lines) {
  if (!line.startsWith('|')) continue;
  if (line.includes('---') || line.includes('Empresa')) continue;
  const parts = line.split('|');
  if (parts.length < 9) {
    error(`Row with <9 columns: ${line.substring(0, 80)}...`);
    badRows++;
  }
}
if (badRows === 0) ok('All rows properly formatted');

// --- Check 6: Pending TSVs ---
let pendingTsvs = 0;
if (existsSync(ADDITIONS_DIR)) {
  const files = readdirSync(ADDITIONS_DIR).filter(f => f.endsWith('.tsv'));
  pendingTsvs = files.length;
  if (pendingTsvs > 0) {
    warn(`${pendingTsvs} pending TSVs in tracker-additions/ (not merged)`);
  }
}
if (pendingTsvs === 0) ok('No pending TSVs');

// --- Check 7: Bold in scores ---
let boldScores = 0;
for (const e of entries) {
  if (e.score.includes('**')) {
    warn(`#${e.num}: Score has markdown bold: "${e.score}"`);
    boldScores++;
  }
}
if (boldScores === 0) ok('No bold in scores');

// --- Check 8: Recompute Global score from report per-dimension lines ---
// Tolerates reports without per-dimension lines (skip, don't fail) -- older
// reports predate this convention and shouldn't break verify-pipeline.
const { dimensions: SCORE_DIMENSIONS } = loadScores();
let scoreMismatches = 0;
let scoreChecked = 0;
for (const e of entries) {
  const linkMatch = e.report.match(/\]\(([^)]+)\)/);
  if (!linkMatch) continue;
  const reportPath = join(CAREER_OPS, linkMatch[1]);
  if (!existsSync(reportPath)) continue; // already flagged by Check 3

  const reportContent = readFileSync(reportPath, 'utf-8');
  const dimScores = {};
  for (const { key } of SCORE_DIMENSIONS) {
    const re = new RegExp(`-\\s*${key}\\s*:\\s*([\\d.]+)\\s*/\\s*5`, 'i');
    const m = reportContent.match(re);
    if (m) dimScores[key] = parseFloat(m[1]);
  }
  if (Object.keys(dimScores).length !== SCORE_DIMENSIONS.length) continue; // no/partial breakdown, skip

  const weightedSum = SCORE_DIMENSIONS.reduce((sum, { key, weight }) => sum + dimScores[key] * weight, 0);
  const recomputed = Math.round(weightedSum * 10) / 10;
  const storedGlobal = parseScore(e.score);
  scoreChecked++;
  if (Math.abs(recomputed - storedGlobal) > 0.1) {
    warn(`#${e.num}: stored score ${storedGlobal.toFixed(1)}/5 differs from recomputed ${recomputed.toFixed(1)}/5 (report per-dimension breakdown)`);
    scoreMismatches++;
  }
}
if (scoreMismatches === 0) {
  ok(scoreChecked > 0
    ? `Recomputed scores match stored scores (${scoreChecked} report(s) checked)`
    : 'No reports with per-dimension score breakdown to recompute');
}

// --- Summary ---
console.log('\n' + '='.repeat(50));
console.log(`📊 Pipeline Health: ${errors} errors, ${warnings} warnings`);
if (errors === 0 && warnings === 0) {
  console.log('🟢 Pipeline is clean!');
} else if (errors === 0) {
  console.log('🟡 Pipeline OK with warnings');
} else {
  console.log('🔴 Pipeline has errors — fix before proceeding');
}

process.exit(errors > 0 ? 1 : 0);
