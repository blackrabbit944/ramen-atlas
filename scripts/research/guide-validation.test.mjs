import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateGuide } from './guide-validation.mjs';
const sample = JSON.parse(
  readFileSync(new URL('../../db/guides/japanese-ramen-gokan.json', import.meta.url)),
)['japanese-ramen-gokan'].guide;
test('curated guide accepts a real Google share embed and multilingual links', () => {
  assert.equal(validateGuide(sample).links.length, 7);
});
test('guide rejects foreign embeds, keys, unsafe links and missing translations', () => {
  for (const url of [
    'https://evil.example/maps/embed?pb=x',
    'https://www.google.com.evil.example/maps/embed?pb=x',
    'https://www.google.com/maps/embed/v1/place?key=foreign',
    'https://www.google.com/maps/embed?pb=x&key=foreign',
  ])
    assert.throws(() => validateGuide({ ...sample, google_embed_url: url }));
  for (const url of [
    'javascript:alert(1)',
    'https://user:password@example.com/',
    'data:text/html,test',
  ]) {
    const guide = structuredClone(sample);
    guide.links[0].url = url;
    assert.throws(() => validateGuide(guide));
  }
  const guide = structuredClone(sample);
  delete guide.links[0].title.ko;
  assert.throws(() => validateGuide(guide));
});

test('reading covers require local image paths, provenance and valid dimensions', () => {
  for (const image of [
    { url: 'javascript:alert(1)', source_url: 'https://example.com/a.jpg', width: 1, height: 1 },
    { url: '/images/reading/a.jpg', source_url: 'http://example.com/a.jpg', width: 1, height: 1 },
    { url: '/images/reading/a.jpg', source_url: 'https://example.com/a.jpg', width: 0, height: 1 },
  ]) {
    const guide = structuredClone(sample);
    guide.links[0].image = image;
    assert.throws(() => validateGuide(guide));
  }
  assert.equal(validateGuide(sample).links.filter((l) => l.image).length, 7);
});
