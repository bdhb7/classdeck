import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Ctx } from '../app.js';
import { createLesson, setCover, setLabels, singleFileManifest } from './service.js';

const SEED_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../seed');

const SAMPLES = [
  {
    file: 'flashcards.html',
    title: 'Sample: Animal Flashcards',
    description: 'Flip cards with the arrow keys or Space, or click.',
    labels: { levels: ['A1', 'Kids'], skills: ['Vocabulary'], tags: ['animals'] },
  },
  {
    file: 'quiz.html',
    title: 'Sample: Past Simple Quiz',
    description: 'Multiple-choice quiz with instant feedback. Students answer with keys 1–4.',
    labels: { levels: ['A2'], skills: ['Grammar'], tags: ['past simple'] },
  },
  {
    file: 'matching.html',
    title: 'Sample: Word Matching Game',
    description: 'Match personality adjectives to their meanings.',
    labels: { levels: ['B1'], skills: ['Vocabulary', 'Game'], tags: ['adjectives'] },
  },
] as const;

/** Gives a new user a few ready-to-present lessons. Blobs are deduplicated, so this costs no extra disk. */
export function seedSampleLessons(ctx: Ctx, userId: string) {
  for (const s of [...SAMPLES].reverse()) {
    const file = path.join(SEED_DIR, s.file);
    if (!fs.existsSync(file)) continue;
    const { manifest, size } = singleFileManifest(ctx, fs.readFileSync(file, 'utf8'));
    const id = createLesson(ctx, userId, { title: s.title, description: s.description, displayMode: 'fit' }, manifest, size);
    setLabels(ctx, id, { levels: [...s.labels.levels], skills: [...s.labels.skills], tags: [...s.labels.tags] });
    const cover = file.replace(/\.html$/, '.jpg');
    if (fs.existsSync(cover)) {
      const versionId = ctx.db.prepare('SELECT current_version_id FROM lessons WHERE id = ?').pluck().get(id) as string;
      setCover(ctx, id, fs.readFileSync(cover), 'image/jpeg', false, versionId);
    }
  }
}
