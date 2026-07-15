#!/usr/bin/env node
/**
 * compute-score.mjs — Deterministic Global score calculator
 *
 * Computes the weighted Global score (1-5) from per-dimension scores using
 * the weights in templates/scores.yml (source of truth, see modes/_shared.md
 * section "Scoring System"). Prints "Global: X.X/5" then "APPLY" or "SKIP"
 * against the apply_threshold.
 *
 * Usage:
 *   node compute-score.mjs --match=4.5 --north_star=4 --comp=3.5 --culture=4 --logistics=4.5
 *   node compute-score.mjs '{"match":4.5,"north_star":4,"comp":3.5,"culture":4,"logistics":4.5}'
 *   echo '{"match":4.5,...}' | node compute-score.mjs
 *   node compute-score.mjs --help
 */

import { readFileSync } from 'fs';
import { loadScores } from './lib/tracker.mjs';

const USAGE = `Usage:
  node compute-score.mjs --<dimension>=<score> ...   (one flag per dimension key)
  node compute-score.mjs '{"<dimension>": <score>, ...}'
  echo '{"<dimension>": <score>, ...}' | node compute-score.mjs

Dimension keys and weights are read from templates/scores.yml.
Prints "Global: X.X/5" then "APPLY" or "SKIP" against the apply threshold.`;

const args = process.argv.slice(2);

if (args.includes('--help') || args.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

const { dimensions, threshold } = loadScores();
const knownKeys = dimensions.map((d) => d.key);

function parseJson(text, source) {
  try {
    return JSON.parse(text);
  } catch {
    console.error(`Malformed JSON ${source}. Use --help for usage.`);
    process.exit(1);
  }
}

function parseFlags(argv) {
  const scores = {};
  for (const arg of argv) {
    const m = arg.match(/^--([a-z_]+)=(.+)$/);
    if (!m) {
      console.error(`Unrecognized argument: ${arg}. Use --help for usage.`);
      process.exit(1);
    }
    if (!knownKeys.includes(m[1])) {
      console.error(`Unrecognized dimension flag: --${m[1]} (known: ${knownKeys.join(', ')})`);
      process.exit(1);
    }
    scores[m[1]] = parseFloat(m[2]);
  }
  return scores;
}

// ponytail: readFileSync(0) blocks on an interactive TTY with no piped input --
// acceptable ceiling, this branch only runs when no args are given at all.
function readStdin() {
  try {
    return readFileSync(0, 'utf-8').trim();
  } catch {
    return '';
  }
}

let scores;
if (args.some((a) => a.startsWith('--'))) {
  scores = parseFlags(args);
} else if (args[0]) {
  scores = parseJson(args[0], 'argument');
} else {
  const stdin = readStdin();
  if (!stdin) {
    console.error('No input provided. Use --help for usage.');
    process.exit(1);
  }
  scores = parseJson(stdin, 'on stdin');
}

let weightedSum = 0;
let weightTotal = 0;
const missing = [];
for (const { key, weight } of dimensions) {
  const value = scores[key];
  if (typeof value !== 'number' || Number.isNaN(value)) {
    missing.push(key);
    continue;
  }
  weightedSum += value * weight;
  weightTotal += weight;
}

if (missing.length) {
  console.error(`Missing dimension score(s): ${missing.join(', ')}`);
  process.exit(1);
}

const global = Math.round((weightedSum / weightTotal) * 10) / 10;
console.log(`Global: ${global.toFixed(1)}/5`);
console.log(global >= threshold ? 'APPLY' : 'SKIP');
