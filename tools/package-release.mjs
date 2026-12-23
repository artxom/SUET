#!/usr/bin/env node
/**
 * Clean release packager for campus-counselor-agent-h5.
 *
 * Stages only compiled runtime assets, read-only seed JSONs, seed media assets,
 * dependency manifests, env template, and release docs into a clean tarball,
 * generates SHA256SUMS.txt, and self-verifies the archive listing against forbidden files.
 */

import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const REQUIRED_DIST_FILES = [
  'dist/client/index.html',
  'dist/server/server/index.js',
];

const SEED_FILES = [
  'data/college.json',
  'data/forms.json',
  'data/guides.json',
  'data/policies.json',
  'data/verifiedQAs.json',
];

const ALLOWED_SEED_MEDIA_EXTS = new Set(['.mp4', '.png', '.webp', '.gif']);

const ROOT_FILES = [
  'package.json',
  'package-lock.json',
  '.env.example',
  'README.md',
  'CHANGELOG.md',
];

const FORBIDDEN_PREFIXES = [
  'tests/',
  'src/',
  'tools/',
  '.agents/',
  '.github/',
  '.git/',
  'node_modules/',
  'release/',
  'coverage/',
  'data/runtime/',
  'data/vault/',
  'secrets/',
  '.secrets/',
  'logs/',
  'docker/',
];

const FORBIDDEN_EXTENSIONS = [
  '.key',
  '.pem',
  '.p12',
  '.pfx',
  '.jks',
  '.keystore',
  '.db',
  '.sqlite',
  '.sqlite3',
  '.log',
];

function fail(message) {
  console.error(`[PACKAGE] ERROR: ${message}`);
  process.exit(1);
}

function assertExists(relPath) {
  const fullPath = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(fullPath)) {
    fail(`Missing required file: ${relPath}. Run "npm run build" before packaging.`);
  }
  return fullPath;
}

function copyFilteredDir(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store' || entry.name.startsWith('._')) {
      continue;
    }
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyFilteredDir(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function copySeedMediaAssets(srcDir, destDir) {
  const copiedRelPaths = [];
  if (!fs.existsSync(srcDir)) {
    return copiedRelPaths;
  }

  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store' || entry.name.startsWith('._') || entry.name.startsWith('.')) {
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (!ALLOWED_SEED_MEDIA_EXTS.has(ext)) {
      continue;
    }
    fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(path.join(srcDir, entry.name), path.join(destDir, entry.name));
    copiedRelPaths.push(`data/media/${entry.name}`);
  }

  return copiedRelPaths.sort();
}

function copyFileToStage(relPath, stageDir) {
  const srcPath = assertExists(relPath);
  const destPath = path.join(stageDir, relPath);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.copyFileSync(srcPath, destPath);
}

function isForbiddenArchiveEntry(rawEntry) {
  const normalized = rawEntry.replace(/^\.\//, '').replace(/\\/g, '/');
  if (!normalized || normalized === '.') {
    return null;
  }

  for (const prefix of FORBIDDEN_PREFIXES) {
    if (normalized === prefix.slice(0, -1) || normalized.startsWith(prefix)) {
      return `forbidden directory "${prefix}"`;
    }
  }

  const base = path.posix.basename(normalized);
  if (base === '.DS_Store' || base.startsWith('._')) {
    return 'macOS metadata file';
  }
  if (
    base === 'Dockerfile' ||
    base === 'docker-compose.yml' ||
    base === '.dockerignore' ||
    base === 'deploy.sh'
  ) {
    return 'server/container deployment file excluded from clean Node tarball';
  }
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) {
    return 'environment secret file';
  }

  const lowerBase = base.toLowerCase();
  for (const ext of FORBIDDEN_EXTENSIONS) {
    if (lowerBase.endsWith(ext) || lowerBase.includes('.sqlite')) {
      return `forbidden file type "${ext}"`;
    }
  }

  return null;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function main() {
  const pkgPath = assertExists('package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const version = typeof pkg.version === 'string' ? pkg.version.trim() : '';
  const pkgName = typeof pkg.name === 'string' ? pkg.name.trim() : 'campus-counselor-agent-h5';

  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    fail(`Invalid SemVer in package.json: "${version}"`);
  }

  for (const rel of REQUIRED_DIST_FILES) {
    assertExists(rel);
  }

  const releaseDir = path.join(ROOT_DIR, 'release');
  fs.mkdirSync(releaseDir, { recursive: true });

  // Remove stale release artifacts from previous builds so release/ stays clean.
  for (const existing of fs.readdirSync(releaseDir)) {
    if (
      (existing.startsWith(`${pkgName}-v`) && existing.endsWith('.tar.gz')) ||
      existing === 'SHA256SUMS.txt'
    ) {
      fs.rmSync(path.join(releaseDir, existing), { force: true });
    }
  }

  const tarballName = `${pkgName}-v${version}.tar.gz`;
  const tarballPath = path.join(releaseDir, tarballName);
  const checksumPath = path.join(releaseDir, 'SHA256SUMS.txt');

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), `${pkgName}-stage-`));
  try {
    copyFilteredDir(path.join(ROOT_DIR, 'dist'), path.join(stageDir, 'dist'));

    for (const rel of SEED_FILES) {
      copyFileToStage(rel, stageDir);
    }
    const stagedSeedMedia = copySeedMediaAssets(
      path.join(ROOT_DIR, 'data', 'media'),
      path.join(stageDir, 'data', 'media'),
    );
    for (const rel of ROOT_FILES) {
      copyFileToStage(rel, stageDir);
    }

    const topLevelEntries = [
      'dist',
      'data',
      ...ROOT_FILES,
    ];

    execFileSync(
      'tar',
      ['-czf', tarballPath, '-C', stageDir, ...topLevelEntries],
      {
        stdio: 'pipe',
        env: { ...process.env, COPYFILE_DISABLE: '1' },
      },
    );

    const listingOutput = execFileSync('tar', ['-tzf', tarballPath], {
      encoding: 'utf8',
    });
    const entries = listingOutput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.replace(/^\.\//, ''));

    const entrySet = new Set(entries);
    const requiredArchiveEntries = [
      ...REQUIRED_DIST_FILES,
      ...SEED_FILES,
      ...stagedSeedMedia,
      ...ROOT_FILES,
    ];
    for (const required of requiredArchiveEntries) {
      if (!entrySet.has(required)) {
        fail(`Archive self-check failed: missing required entry "${required}"`);
      }
    }

    const violations = [];
    for (const entry of entries) {
      const reason = isForbiddenArchiveEntry(entry);
      if (reason) {
        violations.push(`${entry} (${reason})`);
      }
    }
    if (violations.length > 0) {
      fs.rmSync(tarballPath, { force: true });
      fail(`Archive self-check detected forbidden entries:\n  - ${violations.join('\n  - ')}`);
    }

    const digest = sha256File(tarballPath);
    fs.writeFileSync(checksumPath, `${digest}  ${tarballName}\n`, 'utf8');

    const sizeKiB = (fs.statSync(tarballPath).size / 1024).toFixed(1);
    console.log(
      `[PACKAGE] OK archive=release/${tarballName} size=${sizeKiB}KiB entries=${entries.length} media=${stagedSeedMedia.length} sha256=${digest}`,
    );
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

main();
