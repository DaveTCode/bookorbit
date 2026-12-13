import { sql, type SQLWrapper } from 'drizzle-orm';

// Use a real provider score, not a rounded or synthetic star value. The highest
// score also matches what the existing "any provider, at least" filter admits.
export function bookCommunityRatingSql(bookId: SQLWrapper) {
  return sql<number | null>`(SELECT max(cr.rating) FROM book_community_ratings cr WHERE cr.book_id = ${bookId})`;
}

// Group once for a library-wide sort. Unused left joins can be pruned because
// each book has at most one grouped row. Only the displayed page needs hydration.
export const communityScoreRows = sql`(SELECT book_id, max(rating) AS score FROM book_community_ratings GROUP BY book_id) community_scores`;
export const communityScore = sql`community_scores.score`;
export const communityScoreOn = (id: SQLWrapper) => sql`community_scores.book_id = ${id}`;
export const communityScoreJoin = (id: SQLWrapper) => sql`LEFT JOIN ${communityScoreRows} ON ${communityScoreOn(id)}`;
