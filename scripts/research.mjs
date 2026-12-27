#!/usr/bin/env node
import { readFile, writeFile, chmod } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { join } from 'node:path';
import { PROVIDERS, requestFor, publicUrl } from './research/providers.mjs';
import { executePlan, status } from './research/runner.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = join(root, '.wrangler/research');
const envPath = join(root, '.env.research');
const help = `Public ramen research (default: dry run, no network requests)

npm run research -- init
npm run research -- status
npm run research -- search --shop nakiryu --purpose hours --lang ja
npm run research -- search --query '創作麺工房 鳴龍 公式' --provider exa --provider tavily
npm run research -- fetch --url https://example.com --provider firecrawl

Options:
  --provider NAME       Repeat to compare providers; search default exa, fetch default firecrawl
  --shop ID             Existing db/seed-300.json shop ID
  --purpose TYPE        overview (default), hours, awards, videos
  --lang LANG           ja (default), zh, zh-tw, ko, en; search hint, not language proof
  --query TEXT          Explicit search query, up to 500 characters
  --url URL             Public URL to fetch; repeat for a bounded batch
  --limit N             1–10 results (default 5); Jina search returns at most its own limit
  --execute             Send requests after keys and local allowances are configured
  --max-requests N      Maximum new provider requests in this run (default 1, max 20)
  --refresh             Ignore 24-hour local cache

Results: .wrangler/research/ (unreviewed evidence, never automatically imported).
Request allowances are local counters, not provider credit/billing limits.
Read docs/research-sources.md before enabling live calls.`;

const terms = {
  ja: {
    overview: '公式 ラーメン 店舗情報',
    hours: '公式 営業時間 定休日 移転 閉店 最新',
    awards: 'ミシュラン ビブグルマン 星 年 受賞歴',
    videos: 'ラーメン 食レポ 動画 YouTube',
  },
  zh: {
    overview: '东京 拉面 官网 店铺介绍',
    hours: '营业时间 休息日 搬迁 闭店 最新 官方',
    awards: '米其林 必比登 历年 获奖 年份',
    videos: '东京 拉面 中文 探店 YouTube',
  },
  'zh-tw': {
    overview: '東京 拉麵 官方 店舖介紹',
    hours: '營業時間 公休日 搬遷 閉店 最新 官方',
    awards: '米其林 必比登 歷年 獲獎 年份',
    videos: '東京 拉麵 中文 食記 YouTube',
  },
  ko: {
    overview: '도쿄 라멘 공식 가게 정보',
    hours: '공식 영업시간 휴무 이전 폐점 최신',
    awards: '미쉐린 빕 구르망 역대 수상 연도',
    videos: '도쿄 라멘 한국어 리뷰 YouTube',
  },
  en: {
    overview: 'Tokyo ramen official restaurant information',
    hours: 'official opening hours closed days relocation closure latest',
    awards: 'Michelin Bib Gourmand star award history years',
    videos: 'Tokyo ramen English review YouTube',
  },
};

async function main() {
  const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      provider: { type: 'string', multiple: true },
      shop: { type: 'string' },
      purpose: { type: 'string', default: 'overview' },
      lang: { type: 'string', default: 'ja' },
      query: { type: 'string' },
      url: { type: 'string', multiple: true },
      limit: { type: 'string', default: '5' },
      execute: { type: 'boolean', default: false },
      'max-requests': { type: 'string', default: '1' },
      refresh: { type: 'boolean', default: false },
      help: { type: 'boolean' },
    },
  });
  const command = positionals[0];
  if (args.help || !command) {
    console.log(help);
    return;
  }
  if (positionals.length !== 1) throw new Error('Use one command: init, status, search or fetch');
  if (command === 'init') {
    try {
      await writeFile(envPath, await readFile(join(root, '.env.research.example')), {
        flag: 'wx',
        mode: 0o600,
      });
      await chmod(envPath, 0o600);
      console.log('Created .env.research with empty keys and zero request allowances.');
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      console.log('.env.research already exists; kept unchanged.');
    }
    return;
  }
  let local = {};
  try {
    local = parseEnv(await readFile(envPath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const env = { ...local, ...process.env };
  if (command === 'status') {
    console.log(JSON.stringify(await status(env, directory), null, 2));
    return;
  }
  if (!['search', 'fetch'].includes(command)) throw new Error('Use init, status, search or fetch');
  if (!terms[args.lang]?.[args.purpose]) throw new Error('Unsupported language or purpose');
  if (command === 'search' && args.url) throw new Error('Use fetch for URLs');
  if (command === 'fetch' && args.query) throw new Error('Use search for queries');
  let query = args.query?.trim();
  if (args.shop) {
    const shops = JSON.parse(await readFile(join(root, 'db/seed-300.json'), 'utf8'));
    const shop = shops.find((s) => s.id === args.shop);
    if (!shop) throw new Error('Unknown shop ID');
    const field = `name_${args.lang.replace('-', '_')}`;
    query ||= `${shop.name_ja} ${shop[field] === shop.name_ja ? '' : shop[field] || ''} ${shop.area} ${terms[args.lang][args.purpose]}`;
  }
  if (command === 'search' && !query) throw new Error('Search requires --query or --shop');
  if (command === 'fetch' && !args.url?.length) throw new Error('Fetch requires --url');
  const providers = [...new Set(args.provider || [command === 'search' ? 'exa' : 'firecrawl'])];
  const jobs = providers.flatMap((provider) =>
    (command === 'search' ? [null] : args.url).map((url) => ({
      provider,
      operation: command,
      limit: Number(args.limit),
      lang: args.lang,
      ...(args.shop ? { shop_id: args.shop } : {}),
      ...(command === 'search' ? { query } : { url: publicUrl(url) }),
      ...(provider === 'gemini' ? { model: env.GEMINI_MODEL || 'CONFIGURE_GEMINI_MODEL' } : {}),
    })),
  );
  if (jobs.length > 20) throw new Error('Plan exceeds 20 requests; split it into small batches');
  const plan = jobs.map((job) => {
    const request = requestFor(job, env);
    return {
      ...job,
      endpoint: request.url,
      key_configured: Boolean(env[PROVIDERS[job.provider].key]),
    };
  });
  if (!args.execute) {
    console.log(JSON.stringify({ dry_run: true, provider_requests: jobs.length, plan }, null, 2));
    return;
  }
  if (jobs.some((j) => j.provider === 'gemini') && !env.GEMINI_MODEL)
    throw new Error('Set GEMINI_MODEL before executing Gemini');
  console.log(
    JSON.stringify(
      await executePlan(jobs, {
        env,
        directory,
        maxRequests: Number(args['max-requests']),
        refresh: args.refresh,
      }),
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
