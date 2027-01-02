// Installs the packages in clean projects as an app would, and checks them.
//
//   pnpm run build && pnpm run consumers [name...] [--keep]
//
// Each project in consumers/ is copied to a folder outside the workspace and
// installed with npm from the packed tarballs: what the registry would serve,
// with `workspace:` ranges already rewritten. Then its `check` script runs,
// and its node_modules must hold one copy of each package that has to be
// shared (ProseMirror, Tiptap, Yjs, React). What a project does not name
// itself is the newest at least a day old, as pnpm's minimumReleaseAge keeps
// the workspace.
//
// Before any of that, the READMEs' install lines and each project must name
// every peer the packages require.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const PACKAGES = ['core', 'render', 'react'];
// Packages an app must have once: a second copy breaks them at run time.
const SHARED = [/^prosemirror-/, /^@tiptap\//, /^@codertapsu\//, /^(react|react-dom|yjs|y-protocols|lib0)$/];
const READMES = ['README.md', 'packages/react/README.md'];
const DAY_MS = 24 * 60 * 60 * 1000;

const args = process.argv.slice(2);
const keep = args.includes('--keep');
const unknown = args.filter((arg) => arg.startsWith('--') && arg !== '--keep');
if (unknown.length) {
  fail(`unknown option ${unknown.join(', ')}`);
}
const all = readdirSync(join(root, 'consumers'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const names = args.filter((arg) => !arg.startsWith('--'));
for (const name of names) {
  if (!all.includes(name)) {
    fail(`no consumer named ${name}: ${all.join(', ')}`);
  }
}
const consumers = names.length ? names : all;

const manifests = Object.fromEntries(
  PACKAGES.map((name) => [name, readJson(join(root, 'packages', name, 'package.json'))]),
);
const required = requiredPeers();
checkInstallLines();
for (const name of consumers) {
  checkNamesPeers(name);
}

for (const name of PACKAGES) {
  if (!existsSync(join(root, 'packages', name, 'dist'))) {
    fail(`packages/${name} has no dist/: run pnpm run build first`);
  }
}

const work = mkdtempSync(join(tmpdir(), 'editor-consumers-'));
const packs = join(work, 'packs');
for (const name of PACKAGES) {
  // Quiet: pnpm lists every file it packs.
  run('pnpm', ['pack', '--pack-destination', packs], join(root, 'packages', name), 'ignore');
}
// Version-free names, so that the projects can name them: file:../packs/<name>.tgz
for (const file of readdirSync(packs)) {
  renameSync(join(packs, file), join(packs, file.replace(/-\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.tgz$/, '.tgz')));
}

const before = new Date(Date.now() - DAY_MS).toISOString();
const failed = [];
const summary = [];
for (const name of consumers) {
  const dir = join(work, name);
  console.log(`\n▶ ${name}`);
  cpSync(join(root, 'consumers', name), dir, {
    recursive: true,
    filter: (source) => !/[\\/](node_modules|dist)$/.test(source),
  });
  try {
    run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', `--before=${before}`], dir);
    run('npm', ['run', 'check'], dir);
    const copies = installed(dir);
    const twice = [...copies].filter(([, found]) => found.length > 1);
    if (twice.length) {
      throw new Error(
        `more than one copy of ${twice.map(([pkg, found]) => `${pkg} (${found.map(({ version }) => version).join(', ')})`).join('; ')}`,
      );
    }
    const version = (pkg) => copies.get(pkg)?.[0]?.version ?? '–';
    summary.push(
      `${name}: @tiptap/core ${version('@tiptap/core')}, prosemirror-view ${version('prosemirror-view')}, react ${version('react')}`,
    );
  } catch (error) {
    failed.push(name);
    console.error(`✗ ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

console.log(`\n${summary.join('\n')}`);
if (keep) {
  console.log(`\nKept in ${work}`);
} else {
  rmSync(work, { recursive: true, force: true });
}
if (failed.length) {
  fail(`failed: ${failed.join(', ')}`);
}
console.log(`\n✓ ${consumers.join(', ')}`);

/** Every peer a package needs that is not optional, and the packages themselves. */
function requiredPeers() {
  const names = new Set(Object.values(manifests).map(({ name }) => name));
  for (const manifest of Object.values(manifests)) {
    for (const peer of Object.keys(manifest.peerDependencies ?? {})) {
      if (!manifest.peerDependenciesMeta?.[peer]?.optional) {
        names.add(peer);
      }
    }
  }

  return names;
}

/** The READMEs tell people what to install: each install line must name every required peer. */
function checkInstallLines() {
  for (const readme of READMES) {
    const text = readFileSync(join(root, readme), 'utf8');
    const line = /```sh\n(npm install [^`]*?)\n```/.exec(text)?.[1];
    if (!line) {
      fail(`${readme} has no npm install line`);
    }
    const listed = new Set(line.split(/[\s\\]+/).slice(2));
    const missing = [...required].filter((name) => !listed.has(name));
    if (missing.length) {
      fail(`${readme}'s install line leaves out ${missing.join(', ')}`);
    }
  }
}

/** npm would install a missing peer by itself; a project names them all, as the READMEs do. */
function checkNamesPeers(name) {
  const manifest = readJson(join(root, 'consumers', name, 'package.json'));
  const named = new Set(Object.keys(manifest.dependencies ?? {}));
  const missing = [...required].filter((peer) => !named.has(peer));
  if (missing.length) {
    fail(`consumers/${name} leaves out ${missing.join(', ')}`);
  }
}

/** The shared packages in a project's node_modules, with each copy's version and place. */
function installed(dir) {
  const found = new Map();
  const visit = (modules) => {
    if (!existsSync(modules)) {
      return;
    }
    for (const entry of readdirSync(modules, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) {
        continue;
      }
      const folders = entry.name.startsWith('@')
        ? readdirSync(join(modules, entry.name), { withFileTypes: true })
            .filter((scoped) => scoped.isDirectory())
            .map((scoped) => join(modules, entry.name, scoped.name))
        : [join(modules, entry.name)];
      for (const folder of folders) {
        const manifest = join(folder, 'package.json');
        if (existsSync(manifest)) {
          const { name, version } = readJson(manifest);
          if (SHARED.some((pattern) => pattern.test(name))) {
            found.set(name, [...(found.get(name) ?? []), { version, at: relative(dir, folder) }]);
          }
        }
        visit(join(folder, 'node_modules'));
      }
    }
  };
  visit(join(dir, 'node_modules'));

  return found;
}

function run(command, commandArgs, cwd, output = 'inherit') {
  execFileSync(command, commandArgs, {
    cwd,
    stdio: ['ignore', output, 'inherit'],
    shell: process.platform === 'win32',
  });
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function fail(message) {
  console.error(`consumers: ${message}`);
  process.exit(1);
}
