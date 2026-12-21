// Build only in a fresh temporary directory. This launcher has no deploy or provider operations.
import { execFileSync, spawn } from 'node:child_process';
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
if (process.env.VERCEL || process.env.VERCEL_ENV) throw Error('Local QA only');
const site = 'http://localhost:3013';
const db = 'http://127.0.0.1:54489';
const key = 'local-fixture-anon';
const labels = 'https://labels.example.invalid';
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  RD_BROWSER: process.env.RD_BROWSER,
  NEXT_TELEMETRY_DISABLED: '1',
  NEXT_PUBLIC_SUPABASE_URL: db,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: key,
  NEXT_PUBLIC_SITE_URL: site,
  NEXT_PUBLIC_SMARTTAG_ORIGIN: labels,
  RD_BASE_URL: site,
};
const temp = mkdtempSync(join(tmpdir(), 'rd-rehearse-'));
const options = { cwd: temp, env, stdio: 'inherit' };
const run = (...args) => execFileSync(process.execPath, args, options);
const next = 'node_modules/next/dist/bin/next';
let server;
try {
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--',
      'app',
      'components',
      'lib',
      'public',
      'scripts',
      'test',
      'supabase/migrations',
      'supabase/staging',
      'middleware.ts',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      'tailwind.config.js',
      'postcss.config.js',
      'next-env.d.ts',
      '.eslintrc.json',
    ],
    { cwd: root, encoding: 'utf8' },
  );
  for (const file of files.split('\0').filter(Boolean)) {
    if (/(^|\/)\.env|\.(key|pem|cert)$/i.test(file) || !lstatSync(join(root, file)).isFile())
      throw Error('Unexpected input');
    mkdirSync(dirname(join(temp, file)), { recursive: true });
    copyFileSync(join(root, file), join(temp, file));
  }
  symlinkSync(join(root, 'node_modules'), join(temp, 'node_modules'), 'junction');
  copyFileSync(join(root,'next.config.js'),join(temp,'next.config.js'));
  run(next, 'build');
  run('--import', 'tsx', 'scripts/owner-qa.ts');
  run('scripts/check-printed-pack.mjs');
  run('--import', 'tsx', 'scripts/tag-qa.ts');
  server = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', '3013'], options);
  for (let attempt = 0; ; attempt++) {
    if (server.exitCode !== null || attempt === 60) throw Error('Local preview failed to start');
    const response = await fetch(site + '/demo', {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(2500),
    }).catch(() => null);
    if (response?.ok) break;
    await sleep(250);
  }
  run('scripts/workspace-qa.mjs');
  run('--import', 'tsx', 'scripts/tutorial-qa.ts');
  run('scripts/check-viewport-overflow.mjs');
  console.log('Local owner, SmartTag, workspace, tutorial and viewport checks passed.');
} finally {
  if (server && server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await stopped;
  }
  rmSync(temp, { recursive: true, force: true });
}
