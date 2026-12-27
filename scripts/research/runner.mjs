import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PROVIDERS, requestFor, normalize, mergeEvidence } from './providers.mjs';

export async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function saveJson(path, data) {
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  await rename(temporary, path);
}

export function requestLimit(env, provider) {
  const raw = env[`RESEARCH_${provider.toUpperCase()}_REQUEST_LIMIT`] || '0';
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))
    throw new Error(`Invalid ${provider} request limit`);
  return Number(raw);
}

export function cacheKey(job) {
  return createHash('sha256')
    .update(JSON.stringify({ schema: 1, job }))
    .digest('hex');
}

function validateLedger(ledger) {
  if (ledger.version !== 1 || !ledger.providers || typeof ledger.providers !== 'object')
    throw new Error('Invalid research usage ledger; restore it before executing requests');
  for (const row of Object.values(ledger.providers)) {
    if (!Number.isSafeInteger(row.attempts) || row.attempts < 0)
      throw new Error('Invalid research usage counter');
  }
}

export async function status(env, directory) {
  const ledger = await readJson(join(directory, 'usage.json'), { version: 1, providers: {} });
  validateLedger(ledger);
  return Object.entries(PROVIDERS).map(([name, spec]) => ({
    provider: name,
    operations: spec.operations,
    key_configured: Boolean(env[spec.key]),
    request_limit: requestLimit(env, name),
    attempts: ledger.providers[name]?.attempts || 0,
    blocked: ledger.providers[name]?.blocked || null,
    ...(name === 'gemini'
      ? { enabled: env.RESEARCH_ENABLE_GEMINI === 'true', model: env.GEMINI_MODEL || null }
      : {}),
  }));
}

async function fetchJson(request, fetchImpl) {
  const { url, ...init } = request;
  let response;
  try {
    response = await fetchImpl(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new Error('Provider connection failed or timed out; no automatic retry');
  }
  if (!response.ok) {
    await response.body?.cancel();
    const error = new Error(`Provider HTTP ${response.status}; no automatic retry`);
    error.httpStatus = response.status;
    throw error;
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty provider response');
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2_000_000) {
        await reader.cancel();
        throw new Error('Provider response exceeds 2 MB');
      }
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('Provider returned oversized, interrupted or invalid JSON');
  } finally {
    reader.releaseLock();
  }
}

export async function executePlan(
  jobs,
  {
    env,
    directory,
    maxRequests = 1,
    refresh = false,
    fetchImpl = fetch,
    now = () => new Date(),
    delayMs = 1200,
  },
) {
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 20)
    throw new Error('max-requests must be 1–20');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const lock = join(directory, '.lock');
  try {
    await mkdir(lock);
  } catch (error) {
    if (error.code === 'EEXIST')
      throw new Error('A research run is already active; do not run concurrent collectors');
    throw error;
  }
  try {
    await mkdir(join(directory, 'cache'), { recursive: true, mode: 0o700 });
    await mkdir(join(directory, 'runs'), { recursive: true, mode: 0o700 });
    const ledgerPath = join(directory, 'usage.json');
    const ledger = await readJson(ledgerPath, { version: 1, providers: {} });
    validateLedger(ledger);
    const queue = [],
      unique = new Set();
    for (const job of jobs) {
      requestFor(job, env); // Validate the entire plan before the first network call.
      const id = cacheKey(job);
      if (unique.has(id)) continue;
      unique.add(id);
      const path = join(directory, 'cache', `${id}.json`);
      const cached = refresh ? null : await readJson(path, null);
      const age = cached ? now().getTime() - Date.parse(cached.retrieved_at) : Infinity;
      queue.push({ job, id, path, cached: age >= 0 && age < 86400000 ? cached : null });
    }
    const pending = queue.filter((q) => !q.cached);
    if (pending.length > maxRequests)
      throw new Error(`Plan needs ${pending.length} new requests; max-requests is ${maxRequests}`);
    for (const provider of new Set(pending.map((q) => q.job.provider))) {
      if (!env[PROVIDERS[provider].key])
        throw new Error(`Missing ${PROVIDERS[provider].key} in .env.research`);
      if (provider === 'gemini' && env.RESEARCH_ENABLE_GEMINI !== 'true')
        throw new Error(
          'Gemini is disabled; configure its billing limits before explicitly enabling it',
        );
      const used = ledger.providers[provider]?.attempts || 0;
      if (ledger.providers[provider]?.blocked)
        throw new Error(
          `${provider} is blocked after HTTP ${ledger.providers[provider].blocked}; resolve it before clearing the block`,
        );
      const count = pending.filter((q) => q.job.provider === provider).length;
      if (used + count > requestLimit(env, provider))
        throw new Error(
          `${provider} local request allowance exhausted (${used} used); check the provider balance before increasing it`,
        );
    }
    const reports = [];
    let sent = 0;
    for (const item of queue) {
      if (item.cached) {
        reports.push({ ...item.cached, cached: true });
        continue;
      }
      if (sent) await delay(delayMs);
      const { provider } = item.job;
      const counter = (ledger.providers[provider] ||= { attempts: 0 });
      counter.attempts += 1;
      counter.last_attempt_at = now().toISOString();
      // Persist before sending: a crash, timeout or failed request can still consume credits.
      await saveJson(ledgerPath, ledger);
      sent++;
      let normalized;
      try {
        normalized = normalize(item.job, await fetchJson(requestFor(item.job, env), fetchImpl));
      } catch (error) {
        if ([401, 402, 403, 429, 432, 433].includes(error.httpStatus))
          counter.blocked = error.httpStatus;
        counter.last_error = error.message;
        await saveJson(ledgerPath, ledger);
        throw error;
      }
      const report = {
        schema_version: 1,
        provider,
        operation: item.job.operation,
        query: item.job.query || null,
        requested_url: item.job.url || null,
        shop_id: item.job.shop_id || null,
        language_hint: item.job.lang || null,
        retrieved_at: now().toISOString(),
        review_status: 'unreviewed',
        ...normalized,
      };
      await saveJson(item.path, report);
      reports.push({ ...report, cached: false });
    }
    const report = {
      schema_version: 1,
      created_at: now().toISOString(),
      requests_sent: sent,
      review_status: 'unreviewed',
      reports,
      sources: mergeEvidence(reports),
    };
    const path = join(
      directory,
      'runs',
      `${now().toISOString().replace(/[:.]/g, '-')}-${process.pid}.json`,
    );
    await saveJson(path, report);
    return {
      path,
      requests_sent: sent,
      sources: report.sources.length,
      cached: reports.filter((r) => r.cached).length,
    };
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}
