import { isIP, BlockList } from 'node:net';

export const PROVIDERS = {
  exa: { key: 'EXA_API_KEY', operations: ['search', 'fetch'] },
  tavily: { key: 'TAVILY_API_KEY', operations: ['search', 'fetch'] },
  firecrawl: { key: 'FIRECRAWL_API_KEY', operations: ['search', 'fetch'] },
  jina: { key: 'JINA_API_KEY', operations: ['search', 'fetch'] },
  gemini: { key: 'GEMINI_API_KEY', operations: ['search'] },
};

const privateIPs = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['100.64.0.0', 10],
  ['224.0.0.0', 3],
])
  privateIPs.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
]) {
  privateIPs.addSubnet(network, prefix, 'ipv6');
}

export function publicUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Expected a public HTTP(S) URL');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const ip = isIP(host);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    (!ip && (!host.includes('.') || /\.(localhost|local|internal|test|invalid)$/.test(host))) ||
    (ip && privateIPs.check(host, ip === 4 ? 'ipv4' : 'ipv6'))
  ) {
    throw new Error('Only public HTTP(S) URLs without embedded credentials are supported');
  }
  for (const key of url.searchParams.keys()) {
    if (
      /^(token|access_token|api_key|apikey|authorization|password|signature|x-amz-signature)$/i.test(
        key,
      )
    ) {
      throw new Error('Do not send credential-bearing URLs to research providers');
    }
  }
  return url.href;
}

export function requestFor(job, env = {}) {
  const spec = PROVIDERS[job.provider];
  if (!spec?.operations.includes(job.operation))
    throw new Error('Unsupported provider or operation');
  const key = env[spec.key] || '';
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
  const search = job.operation === 'search';
  if (search && (!job.query?.trim() || job.query.length > 500))
    throw new Error('Query must contain 1–500 characters');
  if (!Number.isInteger(job.limit) || job.limit < 1 || job.limit > 10)
    throw new Error('Limit must be 1–10');
  const target = search ? null : publicUrl(job.url);
  let url,
    body,
    method = 'POST';
  switch (job.provider) {
    case 'exa':
      headers['x-api-key'] = key;
      url = `https://api.exa.ai/${search ? 'search' : 'contents'}`;
      body = search
        ? { query: job.query, type: 'auto', numResults: job.limit, contents: { highlights: true } }
        : { urls: [target], text: { maxCharacters: 12000 } };
      break;
    case 'tavily':
      headers.Authorization = `Bearer ${key}`;
      url = `https://api.tavily.com/${search ? 'search' : 'extract'}`;
      body = search
        ? {
            query: job.query,
            search_depth: 'basic',
            max_results: job.limit,
            topic: 'general',
            auto_parameters: false,
            include_answer: false,
            include_raw_content: false,
            include_usage: true,
          }
        : { urls: [target], extract_depth: 'basic', format: 'markdown', include_usage: true };
      break;
    case 'firecrawl':
      headers.Authorization = `Bearer ${key}`;
      url = `https://api.firecrawl.dev/v2/${search ? 'search' : 'scrape'}`;
      body = search
        ? { query: job.query, limit: job.limit, sources: ['web'], lane: 'instant', country: 'JP' }
        : { url: target, formats: ['markdown'], onlyMainContent: true, timeout: 30000 };
      break;
    case 'jina':
      headers.Authorization = `Bearer ${key}`;
      headers['X-Return-Format'] = 'markdown';
      if (!search) headers['X-Token-Budget'] = '12000';
      url = search
        ? `https://s.jina.ai/?q=${encodeURIComponent(job.query)}`
        : `https://r.jina.ai/${target}`;
      method = 'GET';
      break;
    case 'gemini':
      if (!job.model || !/^[a-zA-Z0-9._-]+$/.test(job.model))
        throw new Error('Configure a valid GEMINI_MODEL');
      headers['x-goog-api-key'] = key;
      headers['Api-Revision'] = '2026-05-20';
      url = 'https://generativelanguage.googleapis.com/v1beta/interactions';
      body = {
        model: job.model,
        input: job.query,
        tools: [{ type: 'google_search' }],
        store: false,
      };
      break;
  }
  return { url, method, headers, ...(body ? { body: JSON.stringify(body) } : {}) };
}

export function normalize(job, data) {
  if (
    !data ||
    typeof data !== 'object' ||
    data.error ||
    data.success === false ||
    (typeof data.code === 'number' && data.code >= 400)
  ) {
    throw new Error('Provider reported an unsuccessful response');
  }
  let rows = [],
    usage = null,
    answer = null,
    warnings = [],
    citations = [],
    suggestions = [];
  switch (job.provider) {
    case 'exa':
      if (!Array.isArray(data.results)) throw new Error('Unexpected Exa response');
      rows = data.results;
      usage = data.costDollars ?? null;
      warnings = (data.statuses || [])
        .filter((s) => s.status === 'error')
        .map(() => 'A URL could not be extracted');
      break;
    case 'tavily':
      if (!Array.isArray(data.results)) throw new Error('Unexpected Tavily response');
      rows = data.results;
      usage = data.usage ?? null;
      warnings = (data.failed_results || []).map(() => 'A URL could not be extracted');
      break;
    case 'firecrawl':
      if (job.operation === 'search') {
        if (!Array.isArray(data.data?.web)) throw new Error('Unexpected Firecrawl search response');
        rows = data.data.web;
      } else {
        if (typeof data.data?.markdown !== 'string')
          throw new Error('Unexpected Firecrawl scrape response');
        if (Number(data.data.metadata?.statusCode) >= 400 || data.data.metadata?.error)
          throw new Error('Target page could not be extracted');
        rows = [
          {
            ...data.data,
            url: data.data.metadata?.sourceURL || job.url,
            title: data.data.metadata?.title,
          },
        ];
      }
      usage = data.creditsUsed ?? data.data?.metadata?.creditsUsed ?? null;
      break;
    case 'jina':
      if (job.operation === 'search') {
        if (!Array.isArray(data.data)) throw new Error('Unexpected Jina search response');
        rows = data.data;
      } else {
        if (typeof data.data?.content !== 'string')
          throw new Error('Unexpected Jina Reader response');
        rows = [{ ...data.data, url: data.data.url || job.url }];
      }
      usage = data.usage ?? rows.map((r) => r.usage ?? null);
      break;
    case 'gemini': {
      if (data.status && data.status !== 'completed')
        throw new Error('Gemini response did not complete');
      if (!Array.isArray(data.steps)) throw new Error('Unexpected Gemini interactions response');
      const blocks = data.steps
        .filter((s) => s.type === 'model_output')
        .flatMap((s) => s.content || [])
        .filter((b) => b.type === 'text');
      answer = blocks.map((b) => b.text || '').join('\n');
      citations = blocks.flatMap((b, index) =>
        (b.annotations || [])
          .filter((a) => a.type === 'url_citation')
          .map((a) => ({
            block: index,
            url: a.url,
            title: a.title,
            start_index: a.start_index,
            end_index: a.end_index,
          })),
      );
      rows = citations.map((c) => ({ url: c.url, title: c.title }));
      suggestions = data.steps
        .filter((s) => s.type === 'google_search_result')
        .flatMap((s) => s.result || [])
        .map((r) => r.search_suggestions)
        .filter(Boolean);
      usage = data.usage ?? null;
      if (!answer || !citations.length)
        throw new Error('Gemini returned no cited answer; it is not verified evidence');
      break;
    }
  }
  const results = [];
  for (const row of rows.slice(0, job.provider === 'gemini' ? undefined : job.limit)) {
    let url;
    try {
      url = publicUrl(row.url);
    } catch {
      warnings.push('Discarded a non-public or invalid result URL');
      continue;
    }
    const text =
      row.text ||
      row.raw_content ||
      row.markdown ||
      row.content ||
      (row.highlights || []).join('\n') ||
      row.description ||
      '';
    results.push({
      url,
      title: String(row.title || url),
      text: String(text).slice(0, 12000),
      truncated: String(text).length > 12000,
      published_at: row.publishedDate || row.published_date || null,
      content_kind:
        job.provider === 'gemini'
          ? 'citation'
          : job.operation === 'fetch'
            ? 'page_text'
            : 'search_excerpt',
    });
  }
  if (job.operation === 'fetch' && !results.some((r) => r.text.trim()))
    throw new Error('No readable page content returned');
  if (rows.length && !results.length) throw new Error('No valid public result URLs returned');
  return {
    results,
    reported_usage: usage,
    warnings,
    ...(answer ? { answer, citations, search_suggestions: suggestions } : {}),
  };
}

export function mergeEvidence(reports) {
  const merged = new Map();
  for (const report of reports)
    for (const row of report.results) {
      const canonical = new URL(row.url);
      canonical.hash = '';
      for (const key of [...canonical.searchParams.keys()])
        if (/^utm_|^(fbclid|gclid)$/.test(key)) canonical.searchParams.delete(key);
      const key = canonical.href;
      if (!merged.has(key)) merged.set(key, { url: key, evidence: [] });
      merged
        .get(key)
        .evidence.push({ ...row, provider: report.provider, retrieved_at: report.retrieved_at });
    }
  return [...merged.values()];
}
