import { EMPTY_CONTENT_FILTER_RULES, type ContentFilterRules, type TaxonomyKind } from '@bookorbit/types';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import * as schema from '../src/db/schema';
import { TaxonomyRepository } from '../src/modules/taxonomy/taxonomy.repository';
import { buildTaxonomySummaries } from '../src/scripts/taxonomy-summary-maintenance';

describe('Taxonomy page queries (PostgreSQL)', () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  const repo = new TaxonomyRepository(drizzle(client, { schema }));
  const visible = { libraryIds: [1], contentFilters: EMPTY_CONTENT_FILTER_RULES };
  const params = (kind: TaxonomyKind) => ({ kind, visibility: visible, userId: 7, page: 0, size: 2, sort: 'bookCount', order: 'desc' }) as const;

  beforeAll(() => client.connect());
  afterAll(() => client.end());

  beforeEach(async () => {
    await client.query('begin');
    await client.query('create schema taxonomy_fixture; set local search_path to taxonomy_fixture, public');
    for (const table of [
      'libraries',
      'books',
      'tags',
      'genres',
      'book_tags',
      'book_genres',
      'user_book_status',
      'book_requests',
      'book_request_subscribers',
      'taxonomy_tag_summaries',
      'taxonomy_genre_summaries',
      'taxonomy_library_totals',
      'taxonomy_summary_state',
    ]) {
      await client.query(`create table ${table} (like public.${table} including all)`);
    }
    await client.query(`
      alter table books add foreign key (library_id) references libraries(id) on delete cascade;
      alter table book_tags add foreign key (book_id) references books(id) on delete cascade;
      alter table book_tags add foreign key (tag_id) references tags(id) on delete cascade;
      alter table book_genres add foreign key (book_id) references books(id) on delete cascade;
      alter table book_genres add foreign key (genre_id) references genres(id) on delete cascade;
      alter table taxonomy_tag_summaries add foreign key (library_id) references libraries(id) on delete cascade;
      alter table taxonomy_tag_summaries add foreign key (entity_id) references tags(id) on delete cascade;
      alter table taxonomy_genre_summaries add foreign key (library_id) references libraries(id) on delete cascade;
      alter table taxonomy_genre_summaries add foreign key (entity_id) references genres(id) on delete cascade;
      alter table taxonomy_library_totals add foreign key (library_id) references libraries(id) on delete cascade;
      insert into libraries (id, name) values (1, 'Visible');
      insert into books (id, library_id, library_folder_id, folder_path, status, added_at) values
        (11, 1, 1, '/11', 'missing', '2020-05-01Z'), (12, 1, 1, '/12', 'present', '2020-06-01Z'),
        (13, 1, 1, '/13', 'processing', '2020-07-01Z'), (14, 1, 1, '/14', 'present', '0020-01-02T03:04:05.678+02');
      insert into tags (id, name) values (1, 'Group'), (2, 'Zulu'), (3, 'Banana'), (4, 'Árbor'), (5, 'Unused');
      insert into genres (id, name) select id, name from tags;
      insert into book_tags (book_id, tag_id) values (11,1), (12,1), (13,1), (14,1), (11,2), (12,3), (14,4);
      insert into book_genres (book_id, genre_id) select book_id, tag_id from book_tags;
      insert into user_book_status (user_id, book_id, status) values
        (7,11,'read'), (7,12,'reading'), (7,13,'rereading'), (8,14,'read');
    `);
    await client.query('savepoint before_bootstrap');
    await buildTaxonomySummaries(client);
  });
  afterEach(() => client.query('rollback'));

  it.each(['tag', 'genre'] as const)('matches the multi-library %s query across cutoff ties, empty and past-end pages', async (kind) => {
    const options = params(kind);
    // The second library is empty, so single-library and multi-library paths should agree.
    await client.query("insert into libraries (id, name) values (2, 'Empty')");
    for (const page of [0, 1, 2]) {
      const ranked = await repo.findPage({ ...options, page });
      expect(ranked).toEqual(await repo.findPage({ ...options, page, visibility: { libraryIds: [1, 2] } }));
      expect(ranked.total).toBe(4);
      expect(ranked.items.map((row) => row.name)).toEqual([['Group', 'Árbor'], ['Banana', 'Zulu'], []][page]);
      if (page === 0) {
        expect(ranked.items[0]).toMatchObject({
          bookCount: 4,
          readCount: 1,
          readingCount: 2,
          libraryCount: 1,
          lastAddedAt: '2020-07-01T00:00:00.000Z',
        });
        expect(ranked.items[1]).toMatchObject({ bookCount: 1, readCount: 0, readingCount: 0, lastAddedAt: '0020-01-02T01:04:05.678Z' });
      }
    }
    expect(await repo.findPage({ ...options, visibility: { libraryIds: [2] } })).toEqual({ items: [], total: 0 });
    expect(await repo.findPage({ ...options, q: 'arbor' })).toMatchObject({ total: 1, items: [{ id: 4 }] });
    expect(await repo.countVisible(kind, visible, 'unused')).toBe(0);
  });

  it.each(['tag', 'genre'] as const)('counts distinct linked %s IDs and reads membership edits without leaking another library', async (kind) => {
    const options = { ...params(kind), size: 20 };
    const junction = kind === 'tag' ? 'book_tags' : 'book_genres';
    const fk = kind === 'tag' ? 'tag_id' : 'genre_id';
    expect(await repo.countVisible(kind, visible)).toBe(4);
    await client.query(`insert into ${junction} (book_id, ${fk}) values (14, 5)`);
    expect(await repo.countVisible(kind, visible)).toBe(5);
    expect(await repo.findPage(options)).toMatchObject({ total: 5 });
    await client.query(`delete from ${junction} where ${fk} = 5`);
    expect(await repo.findPage(options)).toMatchObject({ total: 4 });
    expect(await repo.countVisible(kind, visible)).toBe(4);

    await client.query(`
      insert into libraries (id, name) values (2, 'Inaccessible');
      insert into books (id, library_id, library_folder_id, folder_path) values (21, 2, 2, '/21');
      insert into ${junction} (book_id, ${fk}) values (21, 1), (21, 5);
      insert into user_book_status (user_id, book_id, status) values (7,21,'read');
    `);
    expect(await repo.countVisible(kind, { libraryIds: [1, 2] })).toBe(5);
    expect(await repo.countVisible(kind, visible)).toBe(4);
    expect(await repo.countVisible(kind, { libraryIds: [99] })).toBe(0);
    const page = await repo.findPage(options);
    expect(page.total).toBe(4);
    expect(page.items[0]).toMatchObject({ id: 1, bookCount: 4, readCount: 1, libraryCount: 1, lastAddedAt: '2020-07-01T00:00:00.000Z' });
    expect(page.items.map(({ id }) => id)).not.toContain(5);
  });

  it('does not merge separate names that normalize to the same sort key', async () => {
    await client.query("insert into tags (id, name) values (6, 'arbor'); insert into book_tags (book_id, tag_id) values (14, 6)");
    const result = await repo.findPage({ ...params('tag'), size: 3 });
    expect(result.total).toBe(5);
    expect(result.items.map(({ id }) => id)).toEqual([1, 4, 6]);
  });

  it('rebuilds after an interrupted bootstrap and does not apply the same counts twice', async () => {
    await client.query('rollback to before_bootstrap');
    expect(await repo.countVisible('tag', visible)).toBe(0);
    expect(await buildTaxonomySummaries(client)).toBe(8);
    expect(await buildTaxonomySummaries(client)).toBeNull();
    expect(await repo.countVisible('tag', visible)).toBe(4);
  });

  it('clears only the truncated kind and maintains totals when importing new memberships', async () => {
    await client.query('truncate book_tags');
    expect(await repo.findPage(params('tag'))).toEqual({ items: [], total: 0 });
    expect(await repo.countVisible('genre', visible)).toBe(4);

    await client.query('insert into book_tags (book_id, tag_id) values (11, 5), (12, 5), (12, 1) on conflict do nothing');
    expect(await repo.findPage(params('tag'))).toMatchObject({
      total: 2,
      items: [
        { id: 5, bookCount: 2 },
        { id: 1, bookCount: 1 },
      ],
    });
    await client.query('truncate tags cascade');
    expect(await repo.countVisible('tag', visible)).toBe(0);
    expect(await repo.countVisible('genre', visible)).toBe(4);
  });

  it.each(['tag', 'genre'] as const)('maintains %s ranking and visibility across moves, retimes, renames and cascades', async (kind) => {
    const options = { ...params(kind), size: 20, includeReadCounts: false };
    const names = kind === 'tag' ? 'tags' : 'genres';
    const junction = kind === 'tag' ? 'book_tags' : 'book_genres';
    const fk = kind === 'tag' ? 'tag_id' : 'genre_id';
    const rows = async (libraryIds: number[]) => (await repo.findPage({ ...options, visibility: { libraryIds } })).items;

    await client.query(`
      insert into libraries (id, name) values (2, 'Private');
      update books set library_id = 2 where id = 13;
      update books set added_at = '2021-01-01Z' where id = 11;
      update ${names} set name = 'Aardvark' where id = 2;
      update ${junction} set ${fk} = 5 where book_id = 14 and ${fk} = 4;
    `);
    expect((await rows([1])).map(({ id }) => id)).toEqual([1, 2, 3, 5]);
    expect((await rows([1]))[0]).toMatchObject({ bookCount: 3, lastAddedAt: '2021-01-01T00:00:00.000Z', readCount: 0 });
    expect(await rows([2])).toMatchObject([{ id: 1, bookCount: 1, lastAddedAt: '2020-07-01T00:00:00.000Z' }]);
    expect((await rows([1, 2]))[0]).toMatchObject({ bookCount: 4, libraryCount: 2 });

    await client.query("update books set added_at = '2019-01-01Z' where id = 11");
    expect((await rows([1]))[0]).toMatchObject({ bookCount: 3, lastAddedAt: '2020-06-01T00:00:00.000Z' });
    await client.query(`delete from books where id = 12; delete from ${names} where id = 2; delete from libraries where id = 2;`);
    expect(await rows([1])).toMatchObject([
      { id: 1, bookCount: 2, lastAddedAt: '2019-01-01T00:00:00.000Z' },
      { id: 5, bookCount: 1 },
    ]);
    expect(await repo.countVisible(kind, { libraryIds: [1] })).toBe(2);
    expect(await rows([2])).toEqual([]);
    expect(await repo.countVisible(kind, { libraryIds: [2] })).toBe(0);
  });

  it('sorts by viewer read progress even when the response omits read counts', async () => {
    await client.query("insert into user_book_status (user_id, book_id, status) values (8,11,'read')");
    const options = { ...params('tag'), sort: 'readProgress' as const, size: 20, includeReadCounts: false };
    expect((await repo.findPage(options)).items.map(({ id }) => id)).toEqual([2, 1, 4, 3]);
    expect((await repo.findPage({ ...options, userId: 8 })).items.map(({ id }) => id)).toEqual([4, 2, 1, 3]);
  });

  it.each([
    [{ includeTagIds: [2] }, [1, 2]],
    [{ includeGenreIds: [3] }, [3, 1]],
    [{ includeTagIds: [2], includeGenreIds: [3] }, [1, 3, 2]],
    [{ excludeTagIds: [1] }, []],
    [{ excludeGenreIds: [4] }, [1, 3, 2]],
    [{ excludeGenreIds: [1], exemptRequestsFromUserId: 7 }, [1, 4, 3]],
  ] satisfies [Partial<ContentFilterRules>, number[]][])('applies %j to pages and whole-kind counts', async (rules, ids) => {
    await client.query(`
      insert into book_requests (id, user_id, title, media_kind, dedupe_key, matched_book_id) values
        (1,7,'Requested','ebook','own',12), (2,8,'Subscribed','ebook','joined',14);
      insert into book_request_subscribers (request_id, user_id) values (2,7);
    `);
    const visibility = { libraryIds: [1], contentFilters: { ...EMPTY_CONTENT_FILTER_RULES, ...rules } };
    for (const kind of ['genre', 'tag'] as const) {
      const result = await repo.findPage({ ...params(kind), visibility, size: 20 });
      expect(result.items.map(({ id }) => id)).toEqual(ids);
      expect(result.total).toBe(ids.length);
      expect(await repo.countVisible(kind, visibility)).toBe(ids.length);
    }
  });
});
