#!/usr/bin/env node

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { loadDtcgFile } from './design-lib/dtcg.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const syncScript = path.join(here, 'design-sync.mjs');
const lintScript = path.join(here, 'design-lint.mjs');

main();

function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-design-pack-'));
  try {
    writeJson(path.join(tempRoot, 'design.config.json'), {
      designFile: 'DESIGN.md',
      output: {
        cssVariables: 'out/variables.css',
        tailwindFragment: 'out/tailwind.design.json',
        dtcgTokens: 'out/resolved.tokens.json',
        stampFile: 'out/manifest.json',
      },
      lint: {
        requiredComponents: [],
        requiredSections: ['Overview', 'Colors', 'Typography', 'Components', "Do's and Don'ts"],
      },
    });
    fs.writeFileSync(path.join(tempRoot, 'DESIGN.md'), designDocument(), 'utf8');
    writeJson(path.join(tempRoot, 'design.tokens.json'), tokenDocument());

    const loaded = loadDtcgFile(path.join(tempRoot, 'design.tokens.json'));
    assert(loaded.tokens.length >= 15, 'expected representative DTCG tokens');
    assert(loaded.resolved.components['button-primary'].backgroundColor === '#2457E6', 'component alias did not resolve to the primary color');

    run('v2 sync', [syncScript, '--format', 'json'], tempRoot, 0);
    const first = snapshot(path.join(tempRoot, 'out'));
    run('v2 sync deterministic rerun', [syncScript, '--format', 'json'], tempRoot, 0);
    const second = snapshot(path.join(tempRoot, 'out'));
    assert(JSON.stringify(first) === JSON.stringify(second), 'generated v2 artifacts are not byte-for-byte deterministic');
    run('v2 sync check', [syncScript, '--check', '--format', 'json'], tempRoot, 0);
    run('v2 lint strict', [lintScript, '--offline', '--strict', '--format', 'json'], tempRoot, 0);

    const css = fs.readFileSync(path.join(tempRoot, 'out', 'variables.css'), 'utf8');
    assert(css.includes('--color-primary: #2457E6;'), 'generated CSS is missing canonical primary color');
    assert(css.includes('--c-button-primary-bg: var(--color-primary);'), 'generated CSS did not preserve component aliasing');
    const resolved = JSON.parse(fs.readFileSync(path.join(tempRoot, 'out', 'resolved.tokens.json'), 'utf8'));
    assert(resolved.colors.primary.$value.colorSpace === 'srgb', 'resolved token output lost structured DTCG color data');
    const manifest = JSON.parse(fs.readFileSync(path.join(tempRoot, 'out', 'manifest.json'), 'utf8'));
    assert(manifest.schemaVersion === 2 && manifest.sourceMode === 'v2', 'manifest does not identify the v2 source contract');
    assert(!Object.hasOwn(manifest, 'generatedAt'), 'deterministic manifest must not contain a wall-clock timestamp');

    const changed = tokenDocument();
    changed.colors.primary.$value.components = [0.2, 0.4, 0.9];
    writeJson(path.join(tempRoot, 'design.tokens.json'), changed);
    run('v2 stale token check', [syncScript, '--check', '--format', 'json'], tempRoot, 1);

    const invalidPath = path.join(tempRoot, 'invalid.tokens.json');
    writeJson(invalidPath, { colors: { bad: { $type: 'color', $value: '#ffffff' } } });
    assertThrows(() => loadDtcgFile(invalidPath), 'structured color validation did not reject a legacy string color');

    process.stdout.write('[design-pack-selftest] OK — DTCG validation, alias resolution, v2 lint/sync/check, deterministic artifacts, and stale-source detection passed\n');
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function designDocument() {
  return `---
ownership: shared
schemaVersion: 2
version: 2.0.0
name: Design Pack Fixture
description: Deterministic v2 fixture
tokenSource: design.tokens.json
---

# Design Pack Fixture

## Overview

Focused product design fixture.

## Colors

Use semantic color roles from the canonical token source.

## Typography

Use the registered display and body roles.

## Layout

Use the spacing scale.

## Elevation & Depth

Use one restrained elevation level.

## Shapes

Use the registered radius scale.

## Components

The primary button uses component tokens and preserves focus visibility.

## Do's and Don'ts

- Do keep one primary action.
- Don't hard-code visual values.
`;
}

function tokenDocument() {
  return {
    $extensions: {
      'org.devrules.designPack': { formatVersion: 2, modes: ['light', 'dark'] },
    },
    colors: {
      $type: 'color',
      background: token(color('#F7F8FC')),
      foreground: token(color('#161922')),
      primary: token(color('#2457E6')),
      'primary-foreground': token(color('#FFFFFF')),
      muted: token(color('#ECEFF7')),
      'muted-foreground': token(color('#596174')),
      border: token(color('#D8DDEA')),
      destructive: token(color('#B42318')),
      'destructive-foreground': token(color('#FFFFFF')),
    },
    'colors-dark': {
      $type: 'color',
      background: token(color('#11131A')),
      foreground: token(color('#F3F5FA')),
      primary: token(color('#86A8FF')),
      'primary-foreground': token(color('#10152A')),
      muted: token(color('#242834')),
      'muted-foreground': token(color('#B5BDCF')),
      border: token(color('#343A4A')),
      destructive: token(color('#FF8A80')),
      'destructive-foreground': token(color('#2B0805')),
    },
    typography: {
      display: token(typography('ui-serif, Georgia, serif', 40, 700, 1.1, -0.02), 'typography'),
      body: token(typography('ui-sans-serif, system-ui, sans-serif', 16, 400, 1.6, 0), 'typography'),
      label: token(typography('ui-sans-serif, system-ui, sans-serif', 13, 650, 1.2, 0.02), 'typography'),
    },
    rounded: {
      $type: 'dimension',
      sm: token(dimension(6)),
      md: token(dimension(10)),
      full: token(dimension(9999)),
    },
    spacing: {
      $type: 'dimension',
      xs: token(dimension(4)),
      sm: token(dimension(8)),
      md: token(dimension(16)),
      lg: token(dimension(24)),
    },
    motion: {
      fast: token({ value: 120, unit: 'ms' }, 'duration'),
      easing: token([0.2, 0, 0, 1], 'cubicBezier'),
    },
    components: {
      'button-primary': {
        backgroundColor: token('{colors.primary}', 'color'),
        textColor: token('{colors.primary-foreground}', 'color'),
        typography: token('{typography.label}', 'typography'),
        rounded: token('{rounded.md}', 'dimension'),
        height: token(dimension(40), 'dimension'),
        padding: token(dimension(16), 'dimension'),
      },
    },
  };
}

function token(value, type) {
  return { ...(type ? { $type: type } : {}), $value: value };
}

function dimension(value, unit = 'px') {
  return { value, unit };
}

function typography(fontFamily, fontSize, fontWeight, lineHeight, letterSpacing) {
  return {
    fontFamily: [fontFamily],
    fontSize: dimension(fontSize),
    fontWeight,
    lineHeight,
    letterSpacing: { value: letterSpacing, unit: 'em' },
  };
}

function color(hex) {
  const normalized = hex.replace('#', '');
  return {
    colorSpace: 'srgb',
    components: [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255),
    alpha: 1,
  };
}

function snapshot(directory) {
  return Object.fromEntries(fs.readdirSync(directory).sort().map((name) => [name, fs.readFileSync(path.join(directory, name), 'utf8')]));
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function run(label, args, cwd, expectedStatus) {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== expectedStatus) {
    throw new Error(`${label} failed (exit ${result.status}; expected ${expectedStatus})\n${result.stdout}\n${result.stderr}`);
  }
}

function assertThrows(operation, message) {
  try {
    operation();
  } catch {
    return;
  }
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
