#!/usr/bin/env node
/**
 * lib/tracker.test.mjs — smoke test for lib/tracker.mjs
 * Run: node lib/tracker.test.mjs
 */

import assert from 'node:assert/strict';
import { parseAppLine, parseScore, loadStates } from './tracker.mjs';

// parseAppLine on a well-formed row
{
  const line = '| 12 | 2024-05-01 | Acme Corp | Backend Engineer | 4.5/5 | Applied | [pdf](x.pdf) | [report](r.md) | some notes |';
  const entry = parseAppLine(line);
  assert.ok(entry, 'parseAppLine should parse a well-formed row');
  assert.equal(entry.num, 12);
  assert.equal(entry.date, '2024-05-01');
  assert.equal(entry.company, 'Acme Corp');
  assert.equal(entry.role, 'Backend Engineer');
  assert.equal(entry.score, '4.5/5');
  assert.equal(entry.status, 'Applied');
  assert.equal(entry.pdf, '[pdf](x.pdf)');
  assert.equal(entry.report, '[report](r.md)');
  assert.equal(entry.notes, 'some notes');
  console.log('ok - parseAppLine well-formed row');
}

// Spanish-status alias lookup returns the English canonical
{
  const { aliases } = loadStates();
  const canonical = aliases.get('aplicado');
  assert.equal(canonical, 'Applied', 'Spanish alias "aplicado" should resolve to English "Applied"');
  console.log('ok - Spanish alias resolves to English canonical');
}

// parseScore edge case
{
  assert.equal(parseScore('**4.5/5**'), 4.5, 'parseScore should strip bold and parse the number');
  assert.equal(parseScore('N/A'), 0, 'parseScore should default to 0 when no number is present');
  console.log('ok - parseScore edge cases');
}

console.log('\nAll lib/tracker.mjs tests passed.');
