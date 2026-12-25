import { randomUUID } from 'crypto';

import type { BookCard, BooksPage, BookTitleCursor } from '@bookorbit/types';

import * as schema from '../src/db/schema';
import {
  authHeader,
  closeAuthorizationMatrixE2EContext,
  createAuthorizationMatrixE2EContext,
  createLibraryWithFolder,
  createUserAndLogin,
  grantLibraryAccess,
  type AuthorizationMatrixE2EContext,
  type CreatedLibrary,
  type TestUserSession,
} from './e2e/authorization-matrix/authorization-matrix-harness';

const SCENARIO_TIMEOUT_MS = 60_000;

let inoSequence = 970_000;

/** `title: undefined` seeds a book with no metadata row at all. */
async function seedBook(
  ctx: AuthorizationMatrixE2EContext,
  library: CreatedLibrary,
  title: string | null | undefined,
  sortTitle?: string,
): Promise<number> {
  const slug = `cursor-${randomUUID()}`;
  const [book] = await ctx.db
    .insert(schema.books)
    .values({
      libraryId: library.libraryId,
      libraryFolderId: library.libraryFolderId,
      folderPath: `${library.folderPath}/${slug}`,
      status: 'present',
    })
    .returning({ id: schema.books.id });
  const bookId = book!.id;
  if (title !== undefined)
    await ctx.db.insert(schema.bookMetadata).values({ bookId, title, sortTitle, sortTitleSource: sortTitle ? 'manual' : 'auto' });

  inoSequence += 1;
  await ctx.db.insert(schema.bookFiles).values({
    bookId,
    libraryFolderId: library.libraryFolderId,
    absolutePath: `${library.folderPath}/${slug}/${slug}.epub`,
    relPath: `${slug}/${slug}.epub`,
    ino: BigInt(inoSequence),
    sizeBytes: 2048,
    format: 'epub',
    role: 'content',
  });
  return bookId;
}

/**
 * Walks the title cursor against a real database: the seek predicate, the duplicate-title tie-break
 * and the hand-off from titled rows to untitled and metadata-less rows only exist in SQL.
 */
describe('Library title cursor browsing (e2e)', { timeout: SCENARIO_TIMEOUT_MS }, () => {
  let ctx!: AuthorizationMatrixE2EContext;
  let reader!: TestUserSession;
  let library!: CreatedLibrary;
  let expectedOrder!: number[];

  async function fetchPage(size: number, after: BookTitleCursor | null, source = library) {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/libraries/${source.libraryId}/books`,
      headers: authHeader(reader.accessToken),
      payload: { sort: [], pagination: { page: 0, size, after } },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as BooksPage;
  }

  beforeAll(async () => {
    ctx = await createAuthorizationMatrixE2EContext();
    library = await createLibraryWithFolder(ctx, { name: `title-cursor-${randomUUID()}` });
    const otherLibrary = await createLibraryWithFolder(ctx, { name: `title-cursor-other-${randomUUID()}` });
    reader = await createUserAndLogin(ctx);
    await grantLibraryAccess(ctx, reader.userId, library.libraryId);

    // Insertion order interleaves the sort order so ids alone cannot produce the expected sequence.
    const untitledLate = await seedBook(ctx, library, null);
    const zed = await seedBook(ctx, library, 'Zed');
    const same = [await seedBook(ctx, library, 'Same Title')];
    const noMetadata = await seedBook(ctx, library, undefined);
    same.push(await seedBook(ctx, library, 'Same Title'));
    const alpha = await seedBook(ctx, library, 'Alpha');
    same.push(await seedBook(ctx, library, 'Same Title'));
    await seedBook(ctx, otherLibrary, 'Same Title');

    expectedOrder = [alpha, ...same, zed, ...[untitledLate, noMetadata].sort((a, b) => a - b)];
  }, SCENARIO_TIMEOUT_MS);

  afterAll(async () => {
    if (ctx) await closeAuthorizationMatrixE2EContext(ctx);
  }, SCENARIO_TIMEOUT_MS);

  it.each([1, 2, 3, 5])('visits every book exactly once in title then id order with page size %i', async (size) => {
    const seen: number[] = [];
    const cursors: (BookTitleCursor | null)[] = [];
    let after: BookTitleCursor | null = null;
    for (let pageIndex = 0; pageIndex <= expectedOrder.length; pageIndex++) {
      const page = await fetchPage(size, after);
      expect(page.total).toBe(expectedOrder.length);
      expect(page.items.length).toBeLessThanOrEqual(size);
      seen.push(...page.items.map((item: BookCard) => item.id));
      cursors.push(page.nextCursor ?? null);
      if (!page.nextCursor) break;
      after = page.nextCursor;
    }

    expect(seen).toEqual(expectedOrder);
    expect(cursors.at(-1)).toBeNull();
    expect(cursors.slice(0, -1)).toHaveLength(Math.ceil(expectedOrder.length / size) - 1);
  });

  it('continues inside a run of duplicate titles and into untitled books from a mid-list cursor', async () => {
    const [, firstSame, , , zed] = expectedOrder;
    const fromDuplicate = await fetchPage(10, { title: 'Same Title', id: firstSame! });
    expect(fromDuplicate.items.map((item) => item.id)).toEqual(expectedOrder.slice(2));

    const fromLastTitled = await fetchPage(10, { title: 'Zed', id: zed! });
    expect(fromLastTitled.items.map((item) => item.id)).toEqual(expectedOrder.slice(5));
    expect(fromLastTitled.nextCursor).toBeNull();
  });

  it('seeks from the sort title in library order without changing the displayed title', async () => {
    const source = await createLibraryWithFolder(ctx, { name: `cursor-sort-${randomUUID()}` });
    await grantLibraryAccess(ctx, reader.userId, source.libraryId);
    const ten = await seedBook(ctx, source, 'Part 10');
    const two = await seedBook(ctx, source, 'The second story', 'Part 2');
    const last = await seedBook(ctx, source, 'Zed');
    const first = await fetchPage(1, null, source);
    expect(first.items).toMatchObject([{ id: two, title: 'The second story' }]);
    expect(first.nextCursor).toEqual({ id: two, title: 'Part 2' });
    const remaining = await fetchPage(2, first.nextCursor!, source);
    expect(remaining.items.map((item) => item.id)).toEqual([ten, last]);
    expect(remaining.nextCursor).toBeNull();
  });
});
