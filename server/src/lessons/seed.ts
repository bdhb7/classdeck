import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Ctx } from '../app.js';
import { createLesson, singleFileManifest } from './service.js';

const SEED_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../seed');

const SAMPLES = [
  { file: 'flashcards.html', title: 'Sample: Animal Flashcards', description: 'Flip cards with arrow keys or click. Level A1 · Vocabulary.', displayMode: 'fit' },
  { file: 'quiz.html', title: 'Sample: Past Simple Quiz', description: 'Multiple-choice quiz with instant feedback. Level A2 · Grammar.', displayMode: 'fit' },
  { file: 'matching.html', title: 'Sample: Word Matching Game', description: 'Match words to their meanings. Level B1 · Vocabulary.', displayMode: 'fit' },
] as const;

/** Gives a new user a few ready-to-present lessons. Blobs are deduplicated, so this costs no extra disk. */
export function seedSampleLessons(ctx: Ctx, userId: string) {
  for (const s of [...SAMPLES].reverse()) {
    const file = path.join(SEED_DIR, s.file);
    if (!fs.existsSync(file)) continue;
    const { manifest, size } = singleFileManifest(ctx, fs.readFileSync(file, 'utf8'));
    createLesson(ctx, userId, { title: s.title, description: s.description, displayMode: s.displayMode }, manifest, size);
  }
}
