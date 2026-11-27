import type { IDatabaseAdapter } from './adapter.ts';
import { DummyDatabase } from './dummyDb.ts';
import { createFirestorePlaceholder } from './firestoreTemplate.ts';

const configuredMode = (process.env.DB_MODE || 'dummy').toLowerCase();

export const db: IDatabaseAdapter =
  configuredMode === 'firestore'
    ? createFirestorePlaceholder()
    : new DummyDatabase();
