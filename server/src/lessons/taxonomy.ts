// Labels teachers can put on lessons. Kept here (not in the DB) until the admin screen in M6 makes them editable.
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'Pre-IELTS', 'IELTS', 'Kids', 'Young', 'iTalks'] as const;

export const SKILLS = [
  'Vocabulary',
  'Grammar',
  'Reading',
  'Listening',
  'Speaking',
  'Writing',
  'Pronunciation',
  'Phonics',
  'Warm-up',
  'Game',
  'Review',
] as const;

export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;
