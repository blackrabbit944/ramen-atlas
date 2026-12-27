export function validateGuide(guide) {
  if (!guide || typeof guide !== 'object' || Array.isArray(guide))
    throw new Error('Expected guide object');
  const text = (value, limit) =>
    typeof value === 'string' && value.trim() && value.length <= limit && !value.includes('\0');
  const safeUrl = (value) => {
    if (!text(value, 4096)) throw new Error('Invalid URL');
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password)
      throw new Error('Unsafe guide URL');
    return url;
  };
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(guide.checked_at) ||
    !Number.isFinite(Date.parse(guide.checked_at))
  )
    throw new Error('Invalid check date');
  if (!text(guide.address, 500)) throw new Error('Missing address');
  if (guide.google_place_id && !/^[A-Za-z0-9_-]{10,256}$/.test(guide.google_place_id))
    throw new Error('Invalid place ID');
  if (guide.google_embed_url) {
    const url = safeUrl(guide.google_embed_url);
    if (
      url.origin !== 'https://www.google.com' ||
      url.pathname !== '/maps/embed' ||
      !url.searchParams.get('pb') ||
      url.searchParams.has('key')
    )
      throw new Error('Use a verified Google Maps Share > Embed URL without API keys');
  }
  if (!Array.isArray(guide.links) || !guide.links.length || guide.links.length > 15)
    throw new Error('Expected 1–15 useful links');
  const seen = new Set();
  for (const link of guide.links) {
    const url = safeUrl(link.url).href;
    if (seen.has(url)) throw new Error('Duplicate link');
    seen.add(url);
    if (
      !['official', 'booking', 'guide', 'review'].includes(link.kind) ||
      !text(link.publisher, 200) ||
      !['ja', 'zh', 'zh-tw', 'en', 'ko'].includes(link.language)
    )
      throw new Error('Invalid link metadata');
    for (const field of ['title', 'description'])
      for (const lang of ['ja', 'zh', 'zh-tw', 'ko', 'en']) {
        if (!text(link[field]?.[lang], field === 'title' ? 300 : 1000))
          throw new Error(`Missing or invalid ${field}.${lang}`);
      }
    if (link.image) {
      if (!/^\/images\/reading\/[a-z0-9-]+\.(?:jpg|jpeg|png|webp)$/.test(link.image.url))
        throw new Error('Reading images must be verified local image assets');
      safeUrl(link.image.source_url);
      for (const key of ['width', 'height']) {
        if (!Number.isInteger(link.image[key]) || link.image[key] < 1 || link.image[key] > 20000)
          throw new Error('Invalid image dimensions');
      }
    }
  }
  return {
    checked_at: guide.checked_at,
    address: guide.address,
    google_place_id: guide.google_place_id || '',
    google_embed_url: guide.google_embed_url || '',
    links: guide.links.map(({ url, kind, publisher, language, title, description, image }) => ({
      url,
      kind,
      publisher,
      language,
      title,
      description,
      ...(image
        ? {
            image: {
              url: image.url,
              source_url: image.source_url,
              width: image.width,
              height: image.height,
            },
          }
        : {}),
    })),
  };
}
