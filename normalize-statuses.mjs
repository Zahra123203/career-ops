#!/usr/bin/env node
/**
 * normalize-statuses.mjs — Clean non-canonical states in applications.md
 *
 * Maps every status to the ENGLISH canonical labels from states.yml
 * (Spanish terms are accepted as read-aliases, but everything is rewritten
 * to English): Evaluated, Applied, Responded, Interview, Offer, Rejected,
 * Discarded, SKIP.
 *
 * Also strips markdown bold (**) and dates from the status field,
 * moving DUPLICADO info to the notes column.
 *
 * Run: node career-ops/normalize-statuses.mjs [--dry-run]
 */

import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'fs';
import { APPS_FILE, parseAppLine, loadStates } from './lib/tracker.mjs';

const DRY_RUN = process.argv.includes('--dry-run');

// Canonical states (English) and their read-aliases, from templates/states.yml
const { canonical: CANONICAL, aliases: ALIASES } = loadStates();
const DISCARDED = ALIASES.get('descartado');
const SKIP = ALIASES.get('skip');

// Canonical status mapping — collapses the old per-word if-ladder into a
// states.yml-backed lookup, so every accepted (Spanish or English) input
// normalizes to its English canonical label.
function normalizeStatus(raw) {
  // Strip markdown bold
  const s = raw.replace(/\*\*/g, '').trim();

  // DUPLICADO variants → Discarded (preserve the original text in notes)
  if (/^duplicado/i.test(s) || /^dup\b/i.test(s)) {
    return { status: DISCARDED, moveToNotes: raw.trim() };
  }

  // Repost #NNN → Discarded (preserve the original text in notes)
  if (/^repost/i.test(s)) return { status: DISCARDED, moveToNotes: raw.trim() };

  // GEO BLOCKER (with or without space, plus trailing text) → SKIP
  if (/geo.?blocker/i.test(s)) return { status: SKIP };

  // "—" / "-" / empty (no status) → Discarded
  if (s === '—' || s === '-' || s === '') return { status: DISCARDED };

  // Strip a trailing date (e.g. "Rechazado 2024-01-15"), then resolve
  // via the canonical/alias vocabulary.
  const withoutDate = s.replace(/\s+\d{4}-\d{2}-\d{2}.*$/, '').trim();
  const lower = withoutDate.toLowerCase();

  for (const c of CANONICAL) {
    if (lower === c.toLowerCase()) return { status: c };
  }
  if (ALIASES.has(lower)) return { status: ALIASES.get(lower) };

  // Unknown — flag it
  return { status: null, unknown: true };
}

// Read applications.md
if (!existsSync(APPS_FILE)) {
  console.log('No applications.md found. Nothing to normalize.');
  process.exit(0);
}
const content = readFileSync(APPS_FILE, 'utf-8');
const lines = content.split('\n');

let changes = 0;
let unknowns = [];

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  const entry = parseAppLine(line);
  if (!entry) continue;

  // Format: ['', '#', 'fecha', 'empresa', 'rol', 'score', 'STATUS', 'pdf', 'report', 'notas', '']
  const parts = line.split('|').map(s => s.trim());
  const num = entry.num;
  const rawStatus = entry.status;
  const result = normalizeStatus(rawStatus);

  if (result.unknown) {
    unknowns.push({ num, rawStatus, line: i + 1 });
    continue;
  }

  if (result.status === rawStatus) continue; // Already canonical

  // Apply change
  const oldStatus = rawStatus;
  parts[6] = result.status;

  // Move DUPLICADO info to notes if needed
  if (result.moveToNotes && parts[9]) {
    const existing = parts[9] || '';
    if (!existing.includes(result.moveToNotes)) {
      parts[9] = result.moveToNotes + (existing ? '. ' + existing : '');
    }
  } else if (result.moveToNotes && !parts[9]) {
    parts[9] = result.moveToNotes;
  }

  // Also strip bold from score field
  if (parts[5]) {
    parts[5] = parts[5].replace(/\*\*/g, '');
  }

  // Reconstruct line
  const newLine = '| ' + parts.slice(1, -1).join(' | ') + ' |';
  lines[i] = newLine;
  changes++;

  console.log(`#${num}: "${oldStatus}" → "${result.status}"`);
}

if (unknowns.length > 0) {
  console.log(`\n⚠️  ${unknowns.length} unknown statuses:`);
  for (const u of unknowns) {
    console.log(`  #${u.num} (line ${u.line}): "${u.rawStatus}"`);
  }
}

console.log(`\n📊 ${changes} statuses normalized`);

if (!DRY_RUN && changes > 0) {
  // Backup first
  copyFileSync(APPS_FILE, APPS_FILE + '.bak');
  writeFileSync(APPS_FILE, lines.join('\n'));
  console.log('✅ Written to applications.md (backup: applications.md.bak)');
} else if (DRY_RUN) {
  console.log('(dry-run — no changes written)');
} else {
  console.log('✅ No changes needed');
}
