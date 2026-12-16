import { type AnyPgColumn, index, integer, pgTable, primaryKey, smallint, text } from 'drizzle-orm/pg-core';
import type { TaxonomyKind } from '@bookorbit/types';

import { timestamptz } from './columns';
import { libraries } from './libraries';
import { genres, tags } from './metadata';

function librarySummary<T extends string>(tableName: T, entityId: AnyPgColumn) {
  return pgTable(
    tableName,
    {
      libraryId: integer('library_id')
        .notNull()
        .references(() => libraries.id, { onDelete: 'cascade' }),
      entityId: integer('entity_id')
        .notNull()
        .references(() => entityId, { onDelete: 'cascade' }),
      sortName: text('sort_name').notNull(),
      bookCount: integer('book_count').notNull(),
      lastAddedAt: timestamptz('last_added_at'),
    },
    (t) => [
      primaryKey({ columns: [t.libraryId, t.entityId] }),
      index(`${tableName}_entity_idx`).on(t.entityId),
      index(`${tableName}_popular_idx`).on(t.libraryId, t.bookCount.desc(), t.sortName, t.entityId),
      index(`${tableName}_name_idx`).on(t.libraryId, t.sortName, t.entityId),
      index(`${tableName}_newest_idx`).on(t.libraryId, t.lastAddedAt.desc(), t.sortName, t.entityId),
    ],
  );
}

export const taxonomyTagSummaries = librarySummary('taxonomy_tag_summaries', tags.id);
export const taxonomyGenreSummaries = librarySummary('taxonomy_genre_summaries', genres.id);

export const taxonomyLibraryTotals = pgTable(
  'taxonomy_library_totals',
  {
    libraryId: integer('library_id')
      .notNull()
      .references(() => libraries.id, { onDelete: 'cascade' }),
    kind: text().$type<TaxonomyKind>().notNull(),
    bucket: smallint().notNull(),
    nameCount: integer('name_count').notNull(),
  },
  (t) => [primaryKey({ columns: [t.libraryId, t.kind, t.bucket] })],
);

export const taxonomySummaryState = pgTable('taxonomy_summary_state', {
  version: smallint().primaryKey(),
});
