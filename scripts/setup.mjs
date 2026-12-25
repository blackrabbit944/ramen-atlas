import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
if (!existsSync('.dev.vars'))
  writeFileSync(
    '.dev.vars',
    `BETTER_AUTH_SECRET=${randomBytes(48).toString('base64url')}\nBETTER_AUTH_URL=http://127.0.0.1:8787\n`,
    { mode: 0o600 },
  );
console.log('Local environment ready; existing secrets preserved.');
