import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
const [path, ...extra] = process.argv.slice(2);
if (!path || extra.length) throw new Error('Usage: node scripts/review-youtube.mjs youtube.json');
const videos = JSON.parse(readFileSync(path, 'utf8'));
const additions = JSON.parse(
  readFileSync(new URL('../db/youtube-additions.json', import.meta.url), 'utf8'),
);
const metadataPath = path.replace(/\.json$/, '.metadata.json');
const metadata = existsSync(metadataPath) ? JSON.parse(readFileSync(metadataPath, 'utf8')) : {};
const exclusions = JSON.parse(
  readFileSync(new URL('../db/youtube-exclusions.json', import.meta.url), 'utf8'),
);
for (const [id, rows] of Object.entries(additions)) {
  videos[id] = [
    ...(videos[id] || []),
    ...rows.filter((row) => !videos[id]?.some((v) => v.video_id === row.video_id)),
  ];
}
let removed = 0;
for (const [id, rows] of Object.entries(videos)) {
  videos[id] = rows
    .filter(
      (video) =>
        !exclusions[id]?.includes(video.video_id) &&
        !['unavailable'].includes(metadata[video.video_id]?.status),
    )
    .map((video) => ({
      video_id: video.video_id,
      title: metadata[video.video_id]?.title || video.title,
    }))
    .slice(0, 3);
  removed += rows.length - videos[id].length;
}
writeFileSync(`${path}.tmp`, JSON.stringify(videos, null, 2) + '\n');
renameSync(`${path}.tmp`, path);
console.log(
  `Removed ${removed} excluded results; ${Object.values(videos).filter((v) => v.length).length}/${Object.keys(videos).length} shops have videos.`,
);
