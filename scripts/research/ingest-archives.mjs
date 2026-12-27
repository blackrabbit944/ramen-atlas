import { readFileSync } from 'node:fs';
import { openResearch, seedResearch, ingestArchives, researchStats } from './database.mjs';
const db = openResearch();
seedResearch(db, JSON.parse(readFileSync('db/research-queue.json', 'utf8')));
ingestArchives(db);
console.log(JSON.stringify(researchStats(db), null, 2));
db.close();
