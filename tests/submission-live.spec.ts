import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { researchSubmission } from '../worker/submission-research';
import type { SubmissionRow } from '../worker/submission-types';

test('manual provider smoke check uses public clues without publishing a shop', async () => {
  test.skip(process.env.RUN_SUBMISSION_LIVE !== '1', 'Opt-in only: consumes search and AI credits');
  test.setTimeout(240_000);
  const keys = parseEnv(readFileSync('.env.research', 'utf8'));
  const result = await researchSubmission(
    {
      SUBMISSIONS_EXA_KEY: keys.EXA_API_KEY,
      SUBMISSIONS_GEMINI_KEY: keys.GEMINI_API_KEY,
      SUBMISSIONS_MODEL: 'gemini-3.8-flash',
    },
    {
      description: '请核查东京大塚的创作面工房鸣龙。',
      name_hint: '創作麺工房 鳴龍',
      address_hint: '東京都豊島区南大塚2-34-4',
      source_url: '',
    } as SubmissionRow,
    [],
  );
  mkdirSync('output/submission-review', { recursive: true });
  writeFileSync('output/submission-review/provider-smoke.json', JSON.stringify(result, null, 2));
  console.log({
    status: result.status,
    reason: result.reason,
    sources: result.sources.length,
    name: result.candidate?.name_ja,
  });
  expect(result.status).toBe('accepted');
});
