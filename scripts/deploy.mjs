import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const credentials = parseEnv(readFileSync(new URL('../.env.deploy', import.meta.url), 'utf8'));
const config = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
const accountId = config.match(/^account_id\s*=\s*"([^"]+)"/m)?.[1];

if (!credentials.CLOUDFLARE_API_TOKEN) {
  throw new Error('Missing CLOUDFLARE_API_TOKEN in .env.deploy');
}
if (!accountId || credentials.CLOUDFLARE_ACCOUNT_ID !== accountId) {
  throw new Error('Deployment account does not match wrangler.toml');
}

const result = spawnSync('npx', ['--no-install', 'wrangler', 'deploy'], {
  cwd: root,
  env: {
    ...process.env,
    CLOUDFLARE_API_TOKEN: credentials.CLOUDFLARE_API_TOKEN,
    CLOUDFLARE_ACCOUNT_ID: accountId,
    WRANGLER_HIDE_BANNER: 'true',
  },
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
