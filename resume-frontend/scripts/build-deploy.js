#!/usr/bin/env node
/**
 * Build an explicit deployment origin without changing checked-in SEO content.
 * Uses existing dependencies; copies only public frontend source (never .env).
 * Usage: npm run build:deploy -- --origin https://example.com --work-dir D:/builds
 * Optional: --archive D:/releases/frontend.tar.gz (contains only build/).
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function arg(name) {
  const index = process.argv.indexOf(name);
  return index < 0 ? '' : process.argv[index + 1] || '';
}

const appRoot = path.resolve(__dirname, '..');
const requestedOrigin = arg('--origin');
const requestedWorkDir = arg('--work-dir');
const requestedArchive = arg('--archive');
if (!requestedOrigin || !requestedWorkDir) {
  throw new Error('Required: --origin https://your-host --work-dir /absolute/build/workspace');
}
const originURL = new URL(requestedOrigin);
if (!['http:', 'https:'].includes(originURL.protocol) || originURL.username || originURL.password || originURL.pathname !== '/' || originURL.search || originURL.hash) {
  throw new Error('--origin must be an HTTP(S) origin without a path, credentials or query');
}
const origin = originURL.origin;
const workRoot = path.resolve(requestedWorkDir);
const relativeWork = path.relative(appRoot, workRoot);
if (!relativeWork.startsWith('..') && !path.isAbsolute(relativeWork)) {
  throw new Error('--work-dir must be outside the frontend source directory');
}
const dependencyRoot = fs.realpathSync(path.join(appRoot, 'node_modules'));
if (!fs.existsSync(path.join(dependencyRoot, 'react-scripts', 'scripts', 'build.js'))) {
  throw new Error('Install frontend dependencies before using build:deploy');
}
fs.mkdirSync(workRoot, { recursive: true });
const stage = fs.mkdtempSync(path.join(workRoot, 'frontend-build-'));
const tempDir = path.join(stage, 'tmp');
fs.mkdirSync(tempDir);
const textExtensions = new Set(['.js', '.jsx', '.css', '.html', '.json', '.xml', '.txt', '.svg']);
let rewritten = 0;

function copySource(source, target) {
  const stat = fs.lstatSync(source);
  if (stat.isSymbolicLink()) throw new Error('Source symlinks are not included in deployment staging');
  if (stat.isDirectory()) {
    fs.mkdirSync(target, { recursive: true });
    for (const name of fs.readdirSync(source)) {
      if (name === '.env' || name.startsWith('.env.') || name.endsWith('.test.js') || name.endsWith('.test.jsx')) continue;
      copySource(path.join(source, name), path.join(target, name));
    }
    return;
  }
  if (textExtensions.has(path.extname(source)) || ['_headers', '_redirects'].includes(path.basename(source))) {
    const original = fs.readFileSync(source, 'utf8');
    const adjusted = original.replace(/https?:\/\/(?:www\.)?hihired\.org\b/g, origin);
    if (adjusted !== original) rewritten++;
    fs.writeFileSync(target, adjusted);
  } else {
    fs.copyFileSync(source, target);
  }
}

for (const name of ['src', 'public', 'scripts', 'package.json']) {
  copySource(path.join(appRoot, name), path.join(stage, name));
}
// Reuse installed dependencies without copying them or requiring filesystem
// junctions (the workspace may be on exFAT). Override CRA's in-memory paths only.
const compiler = path.join(stage, 'compile-deploy.cjs');
fs.writeFileSync(compiler, [
  "process.env.BABEL_ENV = 'production';",
  `require(${JSON.stringify(path.join(dependencyRoot, 'react-scripts', 'config', 'env.js'))});`,
  `const paths = require(${JSON.stringify(path.join(dependencyRoot, 'react-scripts', 'config', 'paths.js'))});`,
  `paths.appNodeModules = ${JSON.stringify(dependencyRoot)};`,
  `paths.appWebpackCache = ${JSON.stringify(path.join(tempDir, 'webpack-cache'))};`,
  `require(${JSON.stringify(path.join(dependencyRoot, 'react-scripts', 'scripts', 'build.js'))});`,
].join('\n') + '\n');

// No inherited REACT_APP_* values or .env files enter the browser bundle.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^REACT_APP_/i.test(key)));
Object.assign(env, {
  NODE_ENV: 'production',
  CI: process.env.CI || 'false',
  GENERATE_SOURCEMAP: 'false',
  PUBLIC_URL: '/',
  TEMP: tempDir,
  TMP: tempDir,
  TMPDIR: tempDir,
  NODE_COMPILE_CACHE: path.join(tempDir, 'node-cache'),
  npm_config_cache: path.join(workRoot, 'npm-cache'),
  REACT_APP_API_URL: origin,
  REACT_APP_GOOGLE_AUTH_ENABLED: 'false',
  REACT_APP_TELEMETRY_ENABLED: 'false',
  REACT_APP_ADS_ENABLED: 'false',
});

// These are static generators. Do not launch a browser against live APIs during
// an IP deployment build; the SPA and pre-generated AI-search pages are complete.
for (const script of [
  path.join(stage, 'scripts', 'generate-geo-assets.js'),
  path.join(stage, 'scripts', 'prerender-guides.js'),
  compiler,
]) {
  const result = spawnSync(process.execPath, [script], { cwd: stage, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Build step failed: ${path.basename(script)}`);
}

const build = path.join(stage, 'build');
function verifyBuild(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) { verifyBuild(file); continue; }
    if (entry.name.startsWith('.env') || entry.name.endsWith('.map')) throw new Error('Unexpected private/source file in deployment output');
    if (textExtensions.has(path.extname(file))) {
      const content = fs.readFileSync(file, 'utf8');
      if (/https?:\/\/(?:www\.)?hihired\.org\b/.test(content)) throw new Error(`Old-site URL remains in ${path.relative(build, file)}`);
    }
  }
}
verifyBuild(build);
if (requestedArchive) {
  const archive = path.resolve(requestedArchive);
  if (archive === stage || archive.startsWith(stage + path.sep)) {
    throw new Error('--archive must be outside the staging directory');
  }
  fs.mkdirSync(path.dirname(archive), { recursive: true });
  const packed = spawnSync('tar', ['-czf', archive, '-C', stage, 'build'], { env, stdio: 'inherit' });
  if (packed.error) throw packed.error;
  if (packed.status !== 0) throw new Error('Failed to create frontend release archive');
  console.log(`Deployment archive: ${archive}`);
}
fs.writeFileSync(path.join(stage, 'deployment-info.json'), JSON.stringify({
  origin,
  api: 'same-origin /api/',
  googleLogin: false,
  telemetry: false,
  ads: false,
  builtAt: new Date().toISOString(),
}, null, 2) + '\n');
console.log(`Deployment build: ${build}`);
console.log(`Rewrote site origin in ${rewritten} staged source files; checked-in content was preserved.`);
