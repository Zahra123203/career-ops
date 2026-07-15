#!/usr/bin/env node

/**
 * doctor.mjs — Setup validation for career-ops
 * Checks all prerequisites and prints a pass/fail checklist.
 */

import { existsSync, mkdirSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = __dirname;

// ANSI colors (only on TTY)
const isTTY = process.stdout.isTTY;
const green = (s) => isTTY ? `\x1b[32m${s}\x1b[0m` : s;
const red = (s) => isTTY ? `\x1b[31m${s}\x1b[0m` : s;
const dim = (s) => isTTY ? `\x1b[2m${s}\x1b[0m` : s;

function autoDirTest(name) {
  return () => {
    const dirPath = join(projectRoot, name);
    if (existsSync(dirPath)) {
      return { pass: true, label: `${name}/ directory ready` };
    }
    try {
      mkdirSync(dirPath, { recursive: true });
      return { pass: true, label: `${name}/ directory ready (auto-created)` };
    } catch {
      return { pass: false, label: `${name}/ directory could not be created`, fix: `Run: mkdir ${name}` };
    }
  };
}

const CHECKS = [
  {
    label: () => `Node.js >= 18 (v${process.versions.node})`,
    test: () => parseInt(process.versions.node.split('.')[0]) >= 18,
    failLabel: () => `Node.js >= 18 (found v${process.versions.node})`,
    fix: 'Install Node.js 18 or later from https://nodejs.org',
  },
  {
    label: 'Dependencies installed',
    failLabel: 'Dependencies not installed',
    test: () => existsSync(join(projectRoot, 'node_modules')),
    fix: 'Run: npm install',
  },
  {
    label: 'Playwright chromium installed',
    failLabel: 'Playwright chromium not installed',
    test: async () => {
      try {
        const { chromium } = await import('playwright');
        return existsSync(chromium.executablePath());
      } catch {
        return false;
      }
    },
    fix: 'Run: npx playwright install chromium',
  },
  {
    label: 'cv.md found',
    failLabel: 'cv.md not found',
    test: () => existsSync(join(projectRoot, 'cv.md')),
    fix: [
      'Create cv.md in the project root with your CV in markdown',
      'See examples/ for reference CVs',
    ],
  },
  {
    label: 'config/profile.yml found',
    failLabel: 'config/profile.yml not found',
    test: () => existsSync(join(projectRoot, 'config', 'profile.yml')),
    fix: [
      'Run: cp config/profile.example.yml config/profile.yml',
      'Then edit it with your details',
    ],
  },
  {
    label: 'portals.yml found',
    failLabel: 'portals.yml not found',
    test: () => existsSync(join(projectRoot, 'portals.yml')),
    fix: [
      'Run: cp templates/portals.example.yml portals.yml',
      'Then customize with your target companies',
    ],
  },
  {
    label: 'Fonts directory ready',
    test: () => {
      const fontsDir = join(projectRoot, 'fonts');
      if (!existsSync(fontsDir)) {
        return { pass: false, label: 'fonts/ directory not found', fix: 'The fonts/ directory is required for PDF generation' };
      }
      try {
        if (readdirSync(fontsDir).length === 0) {
          return { pass: false, label: 'fonts/ directory is empty', fix: 'The fonts/ directory must contain font files for PDF generation' };
        }
      } catch {
        return { pass: false, label: 'fonts/ directory not readable', fix: 'Check permissions on the fonts/ directory' };
      }
      return true;
    },
  },
  { label: 'data/ directory ready', test: autoDirTest('data') },
  { label: 'output/ directory ready', test: autoDirTest('output') },
  { label: 'reports/ directory ready', test: autoDirTest('reports') },
];

async function runCheck(check) {
  const result = await check.test();
  // Some tests return a fully-formed {pass, label, fix} result of their own.
  if (result && typeof result === 'object') return result;
  const label = typeof check.label === 'function' ? check.label() : check.label;
  if (result === true) return { pass: true, label };
  const failLabel = check.failLabel
    ? (typeof check.failLabel === 'function' ? check.failLabel() : check.failLabel)
    : label;
  return { pass: false, label: failLabel, fix: check.fix };
}

async function main() {
  console.log('\ncareer-ops doctor');
  console.log('================\n');

  const checks = [];
  for (const check of CHECKS) {
    checks.push(await runCheck(check));
  }

  let failures = 0;

  for (const result of checks) {
    if (result.pass) {
      console.log(`${green('✓')} ${result.label}`);
    } else {
      failures++;
      console.log(`${red('✗')} ${result.label}`);
      const fixes = Array.isArray(result.fix) ? result.fix : [result.fix];
      for (const hint of fixes) {
        console.log(`  ${dim('→ ' + hint)}`);
      }
    }
  }

  console.log('');
  if (failures > 0) {
    console.log(`Result: ${failures} issue${failures === 1 ? '' : 's'} found. Fix them and run \`npm run doctor\` again.`);
    process.exit(1);
  } else {
    console.log('Result: All checks passed. You\'re ready to go! Run `claude` to start.');
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('doctor.mjs failed:', err.message);
  process.exit(1);
});
