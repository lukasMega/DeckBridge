#!/usr/bin/env node
// Stamps ts/package.json's version into every file that needs a real version
// number burned in at build time (Cargo crate metadata, Tauri app version).
// Run in CI only, right before the versioned build steps — the result is
// never committed, so these files stay at whatever placeholder is checked in.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const version = JSON.parse(readFileSync(resolve(root, 'src/ts/package.json'), 'utf8')).version;

const cargoFiles = [
  'src/src-tauri/Cargo.toml',
  'src/rust/deckbridge-native/Cargo.toml',
  'src/rust/deckbridge-tray/Cargo.toml',
];
for (const f of cargoFiles) {
  const p = resolve(root, f);
  const updated = readFileSync(p, 'utf8').replace(/^version = ".*"/m, `version = "${version}"`);
  writeFileSync(p, updated);
}

const tauriConfPath = resolve(root, 'src/src-tauri/tauri.conf.json');
const tauriConfUpdated = readFileSync(tauriConfPath, 'utf8').replace(
  /"version":\s*".*?"/,
  `"version": "${version}"`,
);
writeFileSync(tauriConfPath, tauriConfUpdated);

console.log(`sync-version: stamped ${version} into ${cargoFiles.length + 1} files`);
