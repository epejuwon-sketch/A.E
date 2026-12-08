import { getDatabase } from '@/lib/db';

import { createSqliteConversationRepository } from './sqlite-repository';
import type { ConversationRepository } from './types';

let instance: ConversationRepository | null = null;

/** Lazily bound to the database so importing this module never opens a file. */
export function getConversationRepository(): ConversationRepository {
  instance ??= createSqliteConversationRepository({ db: getDatabase() });
  return instance;
}

/** Resets the singleton after a database close; used by tests and scripts. */
export function resetConversationRepository(): void {
  instance = null;
}
