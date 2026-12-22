import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function walkFiles(dir: string, exts: Set<string>): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      results.push(...walkFiles(full, exts));
    } else if (exts.has(path.extname(entry.name))) {
      results.push(full);
    }
  }
  return results.sort();
}

function stripComments(source: string): string {
  // Remove block comments and single-line comments while preserving string literals roughly
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function extractImportSpecifiers(source: string): string[] {
  const cleaned = stripComments(source);
  const specifiers: string[] = [];
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(cleaned)) !== null) {
      specifiers.push(match[1]);
    }
  }
  return specifiers;
}

function resolveImportToRepoRelative(fromFile: string, specifier: string): string | null {
  if (specifier.startsWith('.')) {
    const resolved = path.resolve(path.dirname(fromFile), specifier);
    return path.relative(REPO_ROOT, resolved).replace(/\\/g, '/');
  }
  if (specifier.startsWith('@/')) {
    return `src/${specifier.slice(2)}`;
  }
  if (specifier.startsWith('@shared/')) {
    return `shared/${specifier.slice(8)}`;
  }
  if (specifier.startsWith('server/') || specifier.startsWith('src/')) {
    return specifier;
  }
  return null;
}

describe('Architecture & Layer Boundary Guardrails', () => {
  const tsExts = new Set(['.ts', '.tsx', '.mts', '.cts']);

  it('server/core/ exists and never imports server/modules/, server/app, or server/index', () => {
    const coreDir = path.join(REPO_ROOT, 'server/core');
    const files = walkFiles(coreDir, tsExts);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const relFile = path.relative(REPO_ROOT, file).replace(/\\/g, '/');
      const specifiers = extractImportSpecifiers(fs.readFileSync(file, 'utf8'));
      for (const spec of specifiers) {
        const target = resolveImportToRepoRelative(file, spec);
        if (!target) continue;
        if (
          target.startsWith('server/modules/') ||
          target === 'server/modules' ||
          /^server\/app(\.(t|j)s)?$/.test(target) ||
          /^server\/index(\.(t|j)s)?$/.test(target)
        ) {
          violations.push(`${relFile} -> ${spec} (resolved: ${target})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('sibling server/modules/<A> never imports server/modules/<B> or server/app', () => {
    const modulesDir = path.join(REPO_ROOT, 'server/modules');
    const files = walkFiles(modulesDir, tsExts);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const relFile = path.relative(REPO_ROOT, file).replace(/\\/g, '/');
      const moduleMatch = relFile.match(/^server\/modules\/([^/]+)\//);
      if (!moduleMatch) continue;
      const ownModule = moduleMatch[1];

      const specifiers = extractImportSpecifiers(fs.readFileSync(file, 'utf8'));
      for (const spec of specifiers) {
        const target = resolveImportToRepoRelative(file, spec);
        if (!target) continue;

        const targetModuleMatch = target.match(/^server\/modules\/([^/.]+)/);
        if (targetModuleMatch && targetModuleMatch[1] !== ownModule) {
          violations.push(`${relFile} (module:${ownModule}) -> ${spec} (module:${targetModuleMatch[1]})`);
        }
        if (/^server\/(app|index)(\.(t|j)s)?$/.test(target)) {
          violations.push(`${relFile} -> ${spec} (resolved: ${target})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('frontend src/ never imports from server/', () => {
    const srcDir = path.join(REPO_ROOT, 'src');
    const files = walkFiles(srcDir, tsExts);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const relFile = path.relative(REPO_ROOT, file).replace(/\\/g, '/');
      const specifiers = extractImportSpecifiers(fs.readFileSync(file, 'utf8'));
      for (const spec of specifiers) {
        const target = resolveImportToRepoRelative(file, spec);
        if (target && (target.startsWith('server/') || target === 'server')) {
          violations.push(`${relFile} -> ${spec} (resolved: ${target})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('obsolete server/services/ directory has been removed after modular refactor', () => {
    const legacyDir = path.join(REPO_ROOT, 'server/services');
    const remaining = walkFiles(legacyDir, tsExts);
    expect(remaining).toEqual([]);
  });
});

describe('Frontend Security & Accessibility Guardrails', () => {
  const frontendExts = new Set(['.ts', '.tsx', '.js', '.jsx', '.html']);

  it('src/ and index.html contain zero dangerous DOM injection, eval, or blocking dialog APIs', () => {
    const targets = [
      path.join(REPO_ROOT, 'index.html'),
      ...walkFiles(path.join(REPO_ROOT, 'src'), frontendExts),
    ].filter((p) => fs.existsSync(p));
    expect(targets.length).toBeGreaterThan(1);

    const forbiddenPatterns: Array<{ label: string; regex: RegExp }> = [
      { label: 'dangerouslySetInnerHTML', regex: /\bdangerouslySetInnerHTML\b/ },
      { label: 'innerHTML', regex: /\binnerHTML\b/ },
      { label: 'outerHTML', regex: /\bouterHTML\b/ },
      { label: 'insertAdjacentHTML', regex: /\binsertAdjacentHTML\b/ },
      { label: 'document.write', regex: /\bdocument\.write\b/ },
      { label: 'window.alert', regex: /\bwindow\.alert\b/ },
      { label: 'window.confirm', regex: /\bwindow\.confirm\b/ },
      { label: 'window.prompt', regex: /\bwindow\.prompt\b/ },
      { label: 'eval(', regex: /\beval\s*\(/ },
      { label: 'new Function', regex: /\bnew\s+Function\b/ },
    ];

    const violations: string[] = [];
    for (const file of targets) {
      const relFile = path.relative(REPO_ROOT, file).replace(/\\/g, '/');
      const content = fs.readFileSync(file, 'utf8');
      for (const { label, regex } of forbiddenPatterns) {
        if (regex.test(content)) {
          violations.push(`${relFile}: forbidden pattern "${label}"`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('index.html viewport does not disable pinch zoom (accessibility)', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    expect(html).not.toMatch(/user-scalable\s*=\s*no/i);
    expect(html).not.toMatch(/maximum-scale\s*=\s*1(\.0)?\b/i);
  });
});

describe('Copy, Hygiene, Docs Size & Version Parity Guardrails', () => {
  it('src/ and README.md contain zero forbidden internal jargon or hype copy', () => {
    const copyTargets = [
      path.join(REPO_ROOT, 'README.md'),
      ...walkFiles(path.join(REPO_ROOT, 'src'), new Set(['.ts', '.tsx', '.css'])),
    ].filter((p) => fs.existsSync(p));
    expect(copyTargets.length).toBeGreaterThan(1);

    const forbiddenTerms = ['坑2', '坑3', '坑4', '坑5', '瞎编', '零幻觉'];
    const violations: string[] = [];

    for (const file of copyTargets) {
      const relFile = path.relative(REPO_ROOT, file).replace(/\\/g, '/');
      const content = fs.readFileSync(file, 'utf8');
      for (const term of forbiddenTerms) {
        if (content.includes(term)) {
          violations.push(`${relFile}: forbidden copy "${term}"`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('.gitignore enforces secret, vault, runtime, and log exclusions', () => {
    const gitignore = fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8');
    const lines = gitignore.split(/\r?\n/).map((line) => line.trim());
    const requiredEntries = [
      '.env',
      '.env.*',
      '*.key',
      '*.pem',
      'data/runtime/',
      'data/vault/',
      '*.log',
    ];
    for (const entry of requiredEntries) {
      expect(lines, `.gitignore missing required entry "${entry}"`).toContain(entry);
    }
  });

  it('AGENTS.md exists and stays strictly under 18 KB (18432 bytes)', () => {
    const agentsPath = path.join(REPO_ROOT, 'AGENTS.md');
    expect(fs.existsSync(agentsPath)).toBe(true);
    const sizeBytes = fs.statSync(agentsPath).size;
    expect(sizeBytes).toBeGreaterThan(200);
    expect(sizeBytes).toBeLessThan(18432);
  });

  it('version is consistent across package.json, server/core/version.ts, CHANGELOG.md, and AGENTS.md', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    const versionFile = fs.readFileSync(path.join(REPO_ROOT, 'server/core/version.ts'), 'utf8');
    const changelog = fs.readFileSync(path.join(REPO_ROOT, 'CHANGELOG.md'), 'utf8');
    const agents = fs.readFileSync(path.join(REPO_ROOT, 'AGENTS.md'), 'utf8');

    const appVerMatch = versionFile.match(/export\s+const\s+APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
    const schemaVerMatch = versionFile.match(
      /export\s+const\s+DATA_SCHEMA_VERSION\s*=\s*['"]([^'"]+)['"]/,
    );

    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(appVerMatch?.[1]).toBe(pkg.version);
    expect(schemaVerMatch?.[1]).toMatch(/^\d+\.\d+\.\d+$/);
    expect(changelog).toContain(`## [${pkg.version}]`);
    expect(agents).toContain(pkg.version);
  });
});
