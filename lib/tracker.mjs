#!/usr/bin/env node
/**
 * lib/tracker.mjs — Shared tracker parsing + status vocabulary
 *
 * Single source for the applications.md row parser, company/role matching,
 * and the canonical status vocabulary (parsed from templates/states.yml).
 * Used by merge-tracker.mjs, dedup-tracker.mjs, verify-pipeline.mjs and
 * normalize-statuses.mjs so the four scripts stop carrying their own copies.
 */

import { existsSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// This file lives in lib/, career-ops root is one level up.
const CAREER_OPS = join(dirname(fileURLToPath(import.meta.url)), '..');

// Support both layouts: data/applications.md (boilerplate) and applications.md (original)
export const APPS_FILE = existsSync(join(CAREER_OPS, 'data/applications.md'))
  ? join(CAREER_OPS, 'data/applications.md')
  : join(CAREER_OPS, 'applications.md');

// Support both layouts: templates/states.yml (current) and states.yml (legacy)
const STATES_FILE = existsSync(join(CAREER_OPS, 'templates/states.yml'))
  ? join(CAREER_OPS, 'templates/states.yml')
  : join(CAREER_OPS, 'states.yml');

const SCORES_FILE = join(CAREER_OPS, 'templates/scores.yml');

/**
 * Parse a score field like "**4.5/5**" or "N/A" or "DUP" into a number.
 */
export function parseScore(s) {
  const m = s.replace(/\*\*/g, '').match(/([\d.]+)/);
  return m ? parseFloat(m[1]) : 0;
}

/**
 * Parse a pipe-delimited applications.md row into a structured entry.
 * Field indices: date=2, company=3, role=4, score=5, status=6, pdf=7, report=8, notes=9.
 * Most-liberal reader of the four prior copies: doesn't reject num === 0
 * (only merge-tracker.mjs did), just requires >= 9 fields and a parseable num.
 */
export function parseAppLine(line) {
  if (!line.startsWith('|')) return null;
  const parts = line.split('|').map((s) => s.trim());
  if (parts.length < 9) return null;
  const num = parseInt(parts[1]);
  if (isNaN(num)) return null;
  return {
    num, date: parts[2], company: parts[3], role: parts[4],
    score: parts[5], status: parts[6], pdf: parts[7], report: parts[8],
    notes: parts[9] || '', raw: line,
  };
}

/**
 * Normalize a company name for dedup/match comparisons (strip all punctuation
 * and spacing, lowercase). Used consistently so "Acme Corp" and "AcmeCorp" collide.
 */
export function normalizeCompany(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeRole(role) {
  return role.toLowerCase()
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9 /]/g, '')
    .trim();
}

/**
 * Fuzzy role match: true if two role strings share >= 2 significant words (len > 3).
 */
export function roleMatch(a, b) {
  const wordsA = normalizeRole(a).split(/\s+/).filter((w) => w.length > 3);
  const wordsB = normalizeRole(b).split(/\s+/).filter((w) => w.length > 3);
  const overlap = wordsA.filter((w) => wordsB.some((wb) => wb.includes(w) || w.includes(wb)));
  return overlap.length >= 2;
}

/**
 * Parse templates/states.yml (flat hand-rolled YAML, list of state blocks with
 * id/label/aliases/description/dashboard_group) into the canonical vocabulary.
 *
 * ponytail: this is a hand parser tailored to states.yml's specific flat shape
 * (scalar fields + one inline `aliases: [a, b]` list per block, label always
 * before aliases). Ceiling: if states.yml ever nests or reorders fields, reach
 * for js-yaml instead of patching this parser.
 *
 * Returns { canonical: [englishLabel, ...], aliases: Map<lowercasedAlias, englishLabel> }.
 */
export function loadStates() {
  const raw = readFileSync(STATES_FILE, 'utf-8');
  const canonical = [];
  const aliases = new Map();
  let currentLabel = null;

  for (const line of raw.split('\n')) {
    const labelMatch = line.match(/^\s*label:\s*(.+?)\s*$/);
    if (labelMatch) {
      currentLabel = labelMatch[1].trim();
      canonical.push(currentLabel);
      continue;
    }
    const aliasMatch = line.match(/^\s*aliases:\s*\[(.*)\]\s*$/);
    if (aliasMatch && currentLabel) {
      for (const item of aliasMatch[1].split(',')) {
        const alias = item.trim();
        if (alias) aliases.set(alias.toLowerCase(), currentLabel);
      }
    }
  }

  return { canonical, aliases };
}

/**
 * Parse templates/scores.yml (flat hand-rolled YAML, top-level apply_threshold
 * plus a list of dimension blocks with key/label/weight) into the scoring
 * rubric shared by compute-score.mjs and verify-pipeline.mjs.
 *
 * ponytail: same flat-shape assumption as loadStates() -- one dimension block
 * per `- key:` entry, scalar fields only, in key/label/weight order. Ceiling:
 * if scores.yml ever nests or reorders fields, reach for js-yaml instead.
 *
 * Returns { dimensions: [{ key, label, weight }], threshold }.
 */
export function loadScores() {
  const raw = readFileSync(SCORES_FILE, 'utf-8');
  const dimensions = [];
  let threshold = 4.0;
  let current = null;

  for (const line of raw.split('\n')) {
    const thresholdMatch = line.match(/^\s*apply_threshold:\s*([\d.]+)\s*$/);
    if (thresholdMatch) {
      threshold = parseFloat(thresholdMatch[1]);
      continue;
    }
    const keyMatch = line.match(/^\s*-\s*key:\s*(.+?)\s*$/);
    if (keyMatch) {
      current = { key: keyMatch[1].trim(), label: '', weight: 0 };
      dimensions.push(current);
      continue;
    }
    const labelMatch = line.match(/^\s*label:\s*(.+?)\s*$/);
    if (labelMatch && current) {
      current.label = labelMatch[1].trim();
      continue;
    }
    const weightMatch = line.match(/^\s*weight:\s*([\d.]+)\s*$/);
    if (weightMatch && current) {
      current.weight = parseFloat(weightMatch[1]);
    }
  }

  const weightSum = dimensions.reduce((sum, { weight }) => sum + weight, 0);
  if (Math.abs(weightSum - 1.0) > 1e-9) {
    throw new Error(
      `templates/scores.yml dimension weights must sum to 1.0, got ${weightSum}`
    );
  }

  return { dimensions, threshold };
}
