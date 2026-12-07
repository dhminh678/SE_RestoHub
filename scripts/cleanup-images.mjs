import 'dotenv/config';
import { createDatabase } from '../apps/api/src/db.js';
import { cleanupUnusedIngredientImages } from '../apps/api/src/menu-upload.js';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required');
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const hoursArg = args.find((arg) => arg.startsWith('--older-than-hours='));
let minAgeMs;
if (hoursArg) {
  const hours = Number(hoursArg.slice('--older-than-hours='.length));
  if (!Number.isFinite(hours) || hours < 0) {
    throw new Error('Invalid --older-than-hours value');
  }
  minAgeMs = hours * 60 * 60 * 1000;
}

const db = createDatabase(process.env.DATABASE_URL);
try {
  const result = await cleanupUnusedIngredientImages(db, { dryRun, minAgeMs });
  console.log(JSON.stringify(result));
} finally {
  await db.close();
}
