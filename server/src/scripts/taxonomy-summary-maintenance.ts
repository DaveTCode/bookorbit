import type { Pool, PoolClient } from 'pg';

import { sanitizeLogValue } from '../common/utils/log-sanitize.utils';

const VERSION = 1;
// Keep exact totals small to read without forcing unrelated names to update one counter row.
const TOTAL_BUCKETS = 32;
const kinds = [
  { kind: 'tag', names: 'tags', junction: 'book_tags', fk: 'tag_id', summary: 'taxonomy_tag_summaries' },
  { kind: 'genre', names: 'genres', junction: 'book_genres', fk: 'genre_id', summary: 'taxonomy_genre_summaries' },
] as const;
type Kind = (typeof kinds)[number];
type Operation = 'insert' | 'delete' | 'update' | 'book_update';

function transitions({ junction, fk }: Kind, operation: Operation) {
  const empty = 'select null::int as library_id, null::int as entity_id, null::timestamptz as added_at where false';
  if (operation === 'book_update') {
    const changed = (version: 'new' | 'old') => `
      select ${version}_rows.library_id, m.${fk} as entity_id, ${version}_rows.added_at
      from old_rows join new_rows using (id) join ${junction} m on m.book_id = old_rows.id
      where (old_rows.library_id, old_rows.added_at) is distinct from (new_rows.library_id, new_rows.added_at)
    `;
    return { added: changed('new'), removed: changed('old'), lockBooks: '' };
  }
  const members = (version: 'new' | 'old') => `
    select b.library_id, c.${fk} as entity_id, b.added_at
    from ${version}_rows c join books b on b.id = c.book_id
  `;
  const added = operation === 'delete' ? empty : members('new');
  const removed = operation === 'insert' ? empty : members('old');
  const bookIds =
    operation === 'update'
      ? 'select book_id from old_rows union select book_id from new_rows'
      : `select book_id from ${operation === 'insert' ? 'new' : 'old'}_rows`;
  // An edit to the book's library or date must serialize with changes to its memberships.
  const lockBooks = `perform b.id from books b where b.id in (${bookIds}) order by b.id for share of b;`;
  return { added, removed, lockBooks };
}

function deltaTrigger(kind: Kind, operation: Operation) {
  const { names, junction, summary, fk } = kind;
  const { added, removed, lockBooks } = transitions(kind, operation);
  const fn = `${summary}_${operation}`;
  const triggerTable = operation === 'book_update' ? 'books' : junction;
  const event = operation === 'book_update' ? 'update' : operation;
  const transitionDefs = [...(event === 'insert' ? [] : ['old table as old_rows']), ...(event === 'delete' ? [] : ['new table as new_rows'])].join(
    ' ',
  );

  return `
    create function ${fn}() returns trigger language plpgsql as $$
    begin
      ${lockBooks}
      with events as (
        select *, 1 as delta from (${added}) a
        union all
        select library_id, entity_id, null::timestamptz, -1 from (${removed}) r
      ), changes as materialized (
        select library_id, entity_id, sum(delta)::int as n, max(added_at) as newest
        from events group by library_id, entity_id
      ), locked_names as materialized (
        select id, lower(public.bookorbit_unaccent(name)) as sort_name
        from ${names} where id in (select entity_id from changes)
        order by id for share
      )
      insert into ${summary} (library_id, entity_id, sort_name, book_count, last_added_at)
      select c.library_id, c.entity_id, n.sort_name, c.n, c.newest
      from changes c join locked_names n on n.id = c.entity_id join libraries l on l.id = c.library_id
      order by c.library_id, c.entity_id
      on conflict (library_id, entity_id) do update set
        book_count = ${summary}.book_count + excluded.book_count,
        last_added_at = greatest(${summary}.last_added_at, excluded.last_added_at);

      ${
        operation === 'insert'
          ? ''
          : `
      delete from ${summary} s using (${removed}) r
      where s.library_id = r.library_id and s.entity_id = r.entity_id and s.book_count = 0;

      with invalidated as materialized (
        select distinct r.library_id, r.entity_id
        from (${removed}) r join ${summary} s using (library_id, entity_id)
        where r.added_at >= s.last_added_at
      ), repaired as (
        select i.library_id, i.entity_id, (
          select max(b.added_at) from ${junction} m join books b on b.id = m.book_id
          where m.${fk} = i.entity_id and b.library_id = i.library_id
        ) as newest
        from invalidated i
      )
      update ${summary} s set last_added_at = r.newest from repaired r
      where s.library_id = r.library_id and s.entity_id = r.entity_id;
      `
      }
      return null;
    end $$;

    create trigger ${fn} after ${event} on ${triggerTable}
    referencing ${transitionDefs} for each statement execute function ${fn}();
  `;
}

function lifecycleTriggers({ kind, names, junction, summary }: Kind) {
  return `
    create function ${summary}_book_delete() returns trigger language plpgsql as $$
    begin
      -- The normal FK cascade runs after the book disappears. Detach first so its library
      -- and date are available, unless the library itself is being cascaded away.
      if exists (select 1 from libraries where id = old.library_id) then
        delete from ${junction} where book_id = old.id;
      end if;
      return old;
    end $$;
    create trigger ${summary}_book_delete before delete on books
    for each row execute function ${summary}_book_delete();

    create function ${summary}_rename() returns trigger language plpgsql as $$
    begin
      update ${summary} set sort_name = lower(public.bookorbit_unaccent(new.name)) where entity_id = new.id;
      return null;
    end $$;
    create trigger ${summary}_rename after update of name on ${names}
    for each row when (old.name is distinct from new.name) execute function ${summary}_rename();

    create function ${summary}_truncate() returns trigger language plpgsql as $$
    begin
      delete from ${summary};
      return null;
    end $$;
    create trigger ${summary}_truncate after truncate on ${junction}
    for each statement execute function ${summary}_truncate();

    create function ${summary}_truncate_totals() returns trigger language plpgsql as $$
    begin
      delete from taxonomy_library_totals where kind = '${kind}';
      return null;
    end $$;
    create trigger ${summary}_truncate_totals after truncate on ${summary}
    for each statement execute function ${summary}_truncate_totals();
  `;
}

function totalsTrigger({ kind, summary }: Kind, event: 'insert' | 'delete') {
  const fn = `${summary}_total_${event}`;
  const delta = event === 'insert' ? '1' : '-1';
  return `
    create function ${fn}() returns trigger language plpgsql as $$
    begin
      insert into taxonomy_library_totals (library_id, kind, bucket, name_count)
      select r.library_id, '${kind}', (r.entity_id % ${TOTAL_BUCKETS})::smallint, count(*)::int * ${delta}
      from changed_rows r join libraries l on l.id = r.library_id
      group by r.library_id, (r.entity_id % ${TOTAL_BUCKETS})
      order by r.library_id, (r.entity_id % ${TOTAL_BUCKETS})
      on conflict (library_id, kind, bucket) do update set
        name_count = taxonomy_library_totals.name_count + excluded.name_count;
      return null;
    end $$;
    create trigger ${fn} after ${event} on ${summary}
    referencing ${event === 'insert' ? 'new' : 'old'} table as changed_rows
    for each statement execute function ${fn}();
  `;
}

export async function buildTaxonomySummaries(client: Pick<PoolClient, 'query'>): Promise<number | null> {
  await client.query('lock table taxonomy_summary_state in share row exclusive mode');
  const installed = await client.query('select 1 from taxonomy_summary_state where version = $1', [VERSION]);
  if (installed.rowCount) return null;

  console.log(`[taxonomy.bootstrap_summaries] [start] version=${VERSION} - building library summaries`);
  await client.query('lock table libraries, books, tags, genres, book_tags, book_genres in share row exclusive mode');
  let rows = 0;
  for (const kind of kinds) {
    const { names, junction, summary, fk } = kind;
    const seeded = await client.query(`
      insert into ${summary} (library_id, entity_id, sort_name, book_count, last_added_at)
      select c.library_id, c.entity_id, lower(public.bookorbit_unaccent(n.name)), c.book_count, c.last_added_at
      from (
        select b.library_id, m.${fk} as entity_id, count(*)::int as book_count, max(b.added_at) as last_added_at
        from ${junction} m join books b on b.id = m.book_id
        group by b.library_id, m.${fk}
      ) c join ${names} n on n.id = c.entity_id
    `);
    rows += seeded.rowCount ?? 0;
    await client.query(`
      insert into taxonomy_library_totals (library_id, kind, bucket, name_count)
      select library_id, '${kind.kind}', (entity_id % ${TOTAL_BUCKETS})::smallint, count(*)::int
      from ${summary} group by library_id, (entity_id % ${TOTAL_BUCKETS})
    `);
    for (const event of ['insert', 'delete', 'update', 'book_update'] as const) {
      await client.query(deltaTrigger(kind, event));
    }
    await client.query(lifecycleTriggers(kind));
    for (const event of ['insert', 'delete'] as const) {
      await client.query(totalsTrigger(kind, event));
    }
  }
  await client.query('insert into taxonomy_summary_state (version) values ($1)', [VERSION]);
  return rows;
}

/**
 * Tables and indexes are generated by Drizzle. Install PostgreSQL's transition-table triggers and
 * fill the existing catalog together, so a failed run publishes neither partial data nor triggers.
 */
export async function prepareTaxonomySummaries(pool: Pick<Pool, 'connect'>): Promise<void> {
  const client = await pool.connect();
  const start = Date.now();
  try {
    await client.query('begin');
    const rows = await buildTaxonomySummaries(client);
    await client.query('commit');
    if (rows !== null) {
      console.log(`[taxonomy.bootstrap_summaries] [end] version=${VERSION} durationMs=${Date.now() - start} rows=${rows} - library summaries ready`);
    }
  } catch (error) {
    await client.query('rollback');
    const err = error instanceof Error ? error : new Error(String(error));
    console.error(
      `[taxonomy.bootstrap_summaries] [fail] version=${VERSION} durationMs=${Date.now() - start} errorClass=${err.name} error="${sanitizeLogValue(err.message)}" - bootstrap failed`,
    );
    throw error;
  } finally {
    client.release();
  }
}
