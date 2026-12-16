import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import {
  isContentFilterEmpty,
  type ContentFilterRules,
  type TaxonomyIndexSort,
  type TaxonomyKind,
  type TaxonomyLibraryCount,
} from '@bookorbit/types';
import { accentInsensitiveIlike, buildSearchPattern } from '../../common/utils/accent-insensitive-search.utils';
import { buildContentFilterClauses } from '../../common/utils/content-filter-sql.utils';
import { parsePgTimestamptz } from '../../common/utils/pg-timestamp.utils';
import { DB } from '../../db';
import { workCountSql } from '../../db/book-work-key';
import * as schema from '../../db/schema';
import {
  bookGenres,
  bookLinks,
  bookMetadata,
  bookTags,
  books,
  genres,
  libraries,
  tags,
  taxonomyGenreSummaries,
  taxonomyLibraryTotals,
  taxonomyTagSummaries,
  userBookStatus,
} from '../../db/schema';

type Db = NodePgDatabase<typeof schema>;

const KIND_TABLES = {
  genre: { entity: genres, junction: bookGenres, entityId: bookGenres.genreId, bookId: bookGenres.bookId, summary: taxonomyGenreSummaries },
  tag: { entity: tags, junction: bookTags, entityId: bookTags.tagId, bookId: bookTags.bookId, summary: taxonomyTagSummaries },
} as const;

type KindTables = (typeof KIND_TABLES)[TaxonomyKind];

export const TAXONOMY_COVER_COUNT = 3;

export interface TaxonomyVisibility {
  libraryIds: number[];
  contentFilters?: ContentFilterRules;
}

function canUseSummaries({ contentFilters }: TaxonomyVisibility): boolean {
  return !contentFilters || isContentFilterEmpty(contentFilters);
}

interface PageParams {
  kind: TaxonomyKind;
  visibility: TaxonomyVisibility;
  userId: number;
  q?: string;
  page: number;
  size: number;
  sort: TaxonomyIndexSort;
  order: 'asc' | 'desc';
  includeReadCounts?: boolean;
}

export interface TaxonomySummaryRow {
  id: number;
  name: string;
  bookCount: number;
  readCount: number;
  readingCount: number;
  libraryCount: number;
  lastAddedAt: string | null;
}

type PageRow = Omit<TaxonomySummaryRow, 'lastAddedAt' | 'readingCount' | 'readCount'> & {
  lastAddedAt: string | Date | null;
  total: number;
};
type ReadCountRow = Pick<TaxonomySummaryRow, 'id' | 'readCount' | 'readingCount'>;

export interface TaxonomyEntry {
  id: number;
  name: string;
}

@Injectable()
export class TaxonomyRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async findPage(params: PageParams): Promise<{ items: TaxonomySummaryRow[]; total: number }> {
    if (!params.visibility.libraryIds.length) return { items: [], total: 0 };
    const page = await this.findPageRows(params);
    if (!page.rows.length) {
      const total = params.page > 0 ? await this.countVisible(params.kind, params.visibility, params.q) : 0;
      return { items: [], total };
    }

    const personal = new Map<number, ReadCountRow>();
    if (params.includeReadCounts !== false) {
      const { rows } = await this.db.execute<ReadCountRow>(
        this.readCounts(
          params,
          page.rows.map((row) => row.id),
        ),
      );
      for (const row of rows) personal.set(row.id, row);
    }

    return {
      items: page.rows.map((row) => ({
        id: row.id,
        name: row.name,
        bookCount: row.bookCount,
        readCount: personal.get(row.id)?.readCount ?? 0,
        readingCount: personal.get(row.id)?.readingCount ?? 0,
        libraryCount: row.libraryCount,
        lastAddedAt: row.lastAddedAt ? parsePgTimestamptz(row.lastAddedAt).toISOString() : null,
      })),
      total: page.rows[0].total,
    };
  }

  private findPageRows(params: PageParams) {
    const t = KIND_TABLES[params.kind];
    const useSummaries = canUseSummaries(params.visibility);
    const scoped = useSummaries ? this.summaryRows(t, params.visibility, params.q) : this.liveRows(t, params.visibility, params.q);
    const personal = params.sort === 'readProgress' ? sql`left join (${this.readCounts(params)}) u on u.id = r.id` : sql``;
    const total =
      useSummaries && params.visibility.libraryIds.length === 1 && !params.q
        ? sql`(${this.libraryTotal(params.kind, params.visibility.libraryIds[0])})`
        : sql`(count(*) over ())::int`;
    return this.db.execute<PageRow>(sql`
      select r.id, r.name, r.book_count as "bookCount", r.library_count as "libraryCount", r.last_added_at as "lastAddedAt", ${total} as total
      from (${scoped}) r ${personal}
      order by ${this.sortExpression(params.sort, params.order)}
      limit ${params.size} offset ${params.page * params.size}
    `);
  }

  private libraryTotal(kind: TaxonomyKind, libraryId: number) {
    const totals = taxonomyLibraryTotals;
    return this.db
      .select({ total: sql<number>`coalesce(sum(${totals.nameCount}), 0)::int` })
      .from(totals)
      .where(and(eq(totals.libraryId, libraryId), eq(totals.kind, kind)));
  }

  private searchName(t: KindTables, q?: string): SQL | undefined {
    return q ? accentInsensitiveIlike(t.entity.name, buildSearchPattern(q)) : undefined;
  }

  private summaryRows(t: KindTables, { libraryIds }: TaxonomyVisibility, q?: string): SQL {
    const s = t.summary;
    if (libraryIds.length === 1) {
      return sql`
        select ${s.entityId} as id, ${t.entity.name} as name, ${s.sortName} as sort_name,
          ${s.bookCount} as book_count, 1 as library_count, ${s.lastAddedAt} as last_added_at
        from ${s} join ${t.entity} on ${t.entity.id} = ${s.entityId}
        where ${and(eq(s.libraryId, libraryIds[0]), this.searchName(t, q))}
      `;
    }
    return sql`
      select ${s.entityId} as id, ${t.entity.name} as name, ${s.sortName} as sort_name,
        sum(${s.bookCount})::int as book_count, count(*)::int as library_count, max(${s.lastAddedAt}) as last_added_at
      from ${s} join ${t.entity} on ${t.entity.id} = ${s.entityId}
      where ${and(inArray(s.libraryId, libraryIds), this.searchName(t, q))}
      group by ${s.entityId}, ${t.entity.name}, ${s.sortName}
    `;
  }

  private liveRows(t: KindTables, visibility: TaxonomyVisibility, q?: string): SQL {
    return sql`
      select ${t.entity.id} as id, ${t.entity.name} as name, ${this.nameKey(t)} as sort_name,
        count(*)::int as book_count, count(distinct ${books.libraryId})::int as library_count,
        max(${books.addedAt}) as last_added_at
      from ${t.junction}
      join ${t.entity} on ${t.entity.id} = ${t.entityId}
      join ${books} on ${books.id} = ${t.bookId}
      where ${and(...this.visibilityClauses(visibility), this.searchName(t, q))}
      group by ${t.entity.id}, ${t.entity.name}
    `;
  }

  private readCounts({ kind, visibility, userId }: PageParams, ids?: number[]): SQL {
    const t = KIND_TABLES[kind];
    const status = userBookStatus.status;
    return sql`
      select ${t.entityId} as id, count(*) filter (where ${status} = 'read')::int as "readCount",
        count(*) filter (where ${status} in ('reading', 'rereading'))::int as "readingCount"
      from ${userBookStatus}
      join ${books} on ${books.id} = ${userBookStatus.bookId}
      join ${t.junction} on ${t.bookId} = ${books.id}
      where ${and(
        eq(userBookStatus.userId, userId),
        ids ? inArray(status, ['read', 'reading', 'rereading']) : eq(status, 'read'),
        ids ? inArray(t.entityId, ids) : undefined,
        ...this.visibilityClauses(visibility),
      )}
      group by ${t.entityId}
    `;
  }

  async countVisible(kind: TaxonomyKind, visibility: TaxonomyVisibility, q?: string): Promise<number> {
    if (visibility.libraryIds.length === 0) return 0;
    const t = KIND_TABLES[kind];
    const s = t.summary;
    const summary = canUseSummaries(visibility);
    if (summary && !q && visibility.libraryIds.length === 1) {
      const [row] = await this.libraryTotal(kind, visibility.libraryIds[0]);
      return row.total;
    }
    const id = summary ? s.entityId : t.entityId;
    const count = summary && visibility.libraryIds.length === 1 ? sql`count(*)` : sql`count(distinct ${id})`;
    const source = summary ? sql`${s}` : sql`${t.junction} join ${books} on ${books.id} = ${t.bookId}`;
    const scope = summary ? [inArray(s.libraryId, visibility.libraryIds)] : this.visibilityClauses(visibility);
    const result = await this.db.execute<{ total: number }>(sql`
      select ${count}::int as total
      from ${source} ${q ? sql`join ${t.entity} on ${t.entity.id} = ${id}` : sql``}
      where ${and(...scope, this.searchName(t, q))}
    `);
    return result.rows[0].total;
  }

  /** Newest books with a cover first, at most {@link TAXONOMY_COVER_COUNT} per name. */
  async findCoverBookIds(kind: TaxonomyKind, ids: number[], visibility: TaxonomyVisibility): Promise<Map<number, number[]>> {
    const result = new Map<number, number[]>();
    if (ids.length === 0) return result;
    const t = KIND_TABLES[kind];
    const idList = sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    );
    // A lateral top-N per name reads a few index entries each instead of sorting every member of a
    // large genre just to keep three.
    const rows = await this.db.execute<{ entityId: number; bookId: number }>(sql`
      select picked.entity_id as "entityId", picked.book_id as "bookId"
      from unnest(array[${idList}]::int[]) as wanted(id)
      cross join lateral (
        select wanted.id as entity_id, ${books.id} as book_id
        from ${t.junction}
        inner join ${books} on ${books.id} = ${t.bookId}
        inner join ${bookMetadata} on ${bookMetadata.bookId} = ${books.id}
        where ${t.entityId} = wanted.id
          and ${bookMetadata.coverSource} is not null
          and ${and(...this.visibilityClauses(visibility))}
        order by ${books.addedAt} desc, ${books.id} desc
        limit ${TAXONOMY_COVER_COUNT}
      ) as picked
    `);
    for (const row of rows.rows) {
      const list = result.get(row.entityId) ?? [];
      list.push(row.bookId);
      result.set(row.entityId, list);
    }
    return result;
  }

  async findEntry(kind: TaxonomyKind, id: number): Promise<TaxonomyEntry | null> {
    const t = KIND_TABLES[kind];
    const [row] = await this.db.select({ id: t.entity.id, name: t.entity.name }).from(t.entity).where(eq(t.entity.id, id)).limit(1);
    return row ?? null;
  }

  /** Whether any book the viewer can see carries this name. */
  async hasVisibleBooks(kind: TaxonomyKind, id: number, visibility: TaxonomyVisibility): Promise<boolean> {
    if (visibility.libraryIds.length === 0) return false;
    const t = KIND_TABLES[kind];
    if (canUseSummaries(visibility)) {
      const s = t.summary;
      const [row] = await this.db
        .select({ id: s.entityId })
        .from(s)
        .where(and(eq(s.entityId, id), inArray(s.libraryId, visibility.libraryIds)))
        .limit(1);
      return !!row;
    }
    const rows = await this.db
      .select({ one: sql`1` })
      .from(t.junction)
      .innerJoin(books, eq(books.id, t.bookId))
      .where(and(eq(t.entityId, id), ...this.visibilityClauses(visibility)))
      .limit(1);
    return rows.length > 0;
  }

  async findLibraryCounts(kind: TaxonomyKind, id: number, visibility: TaxonomyVisibility): Promise<TaxonomyLibraryCount[]> {
    if (visibility.libraryIds.length === 0) return [];
    const t = KIND_TABLES[kind];
    const bookCount = sql<number>`count(distinct ${books.id})::int`;
    return this.db
      .select({ id: libraries.id, name: libraries.name, bookCount, workCount: workCountSql })
      .from(t.junction)
      .innerJoin(books, eq(books.id, t.bookId))
      .innerJoin(libraries, eq(libraries.id, books.libraryId))
      .leftJoin(bookLinks, eq(bookLinks.bookId, books.id))
      .where(and(eq(t.entityId, id), ...this.visibilityClauses(visibility)))
      .groupBy(libraries.id, libraries.name)
      .orderBy(desc(bookCount), asc(libraries.name));
  }

  /** Works carrying the name in every visible library. Editions can sit in different ones, so the per-library counts do not add up to this. */
  async countWorks(kind: TaxonomyKind, id: number, visibility: TaxonomyVisibility): Promise<number> {
    if (visibility.libraryIds.length === 0) return 0;
    const t = KIND_TABLES[kind];
    const [row] = await this.db
      .select({ total: workCountSql })
      .from(t.junction)
      .innerJoin(books, eq(books.id, t.bookId))
      .leftJoin(bookLinks, eq(bookLinks.bookId, books.id))
      .where(and(eq(t.entityId, id), ...this.visibilityClauses(visibility)));
    return row?.total ?? 0;
  }

  /** Restricts a book query to books carrying this genre or tag. */
  membershipClause(kind: TaxonomyKind, id: number): SQL {
    const t = KIND_TABLES[kind];
    const members = this.db
      .select({ one: sql`1` })
      .from(t.junction)
      .where(and(eq(t.bookId, books.id), eq(t.entityId, id)));
    return sql`exists (${members})`;
  }

  private visibilityClauses(visibility: TaxonomyVisibility): SQL[] {
    return [
      inArray(books.libraryId, visibility.libraryIds),
      ...(visibility.contentFilters ? buildContentFilterClauses(visibility.contentFilters, this.db) : []),
    ];
  }

  private nameKey(t: KindTables): SQL<string> {
    return sql<string>`lower(public.bookorbit_unaccent(${t.entity.name}))`;
  }

  private sortExpression(sort: TaxonomyIndexSort, order: 'asc' | 'desc'): SQL {
    const dir = order === 'asc' ? asc : desc;
    const indexedOrder = (column: SQL) => sql`${dir(column)} nulls last`;
    const stable = sql`r.sort_name asc, r.id asc`;
    switch (sort) {
      case 'bookCount':
        return sql`${indexedOrder(sql`r.book_count`)}, ${stable}`;
      case 'readProgress': {
        const read = sql`coalesce(u."readCount", 0)`;
        return sql`${dir(sql`${read}::float / nullif(r.book_count, 0)`)}, ${dir(read)}, ${stable}`;
      }
      case 'libraryCount':
        return sql`${dir(sql`r.library_count`)}, r.book_count desc nulls last, ${stable}`;
      case 'lastAddedAt':
        return sql`${indexedOrder(sql`r.last_added_at`)}, ${stable}`;
      case 'name':
        return sql`${dir(sql`r.sort_name`)}, ${dir(sql`r.id`)}`;
    }
  }
}
