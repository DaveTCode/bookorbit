import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { z } from 'zod';

import { MAX_RANDOM_SORT_SEED, isSortField, type BookQuery, type JumpBucketsQuery, type SortField } from '@bookorbit/types';

import { MAX_BOOK_QUERY_OFFSET_ROWS, isBookQueryOffsetWithinLimit } from '../../../common/constants/pagination.constants';
import { groupRuleSchema } from '../utils/group-rule.validator';

const sortFieldSchema = z.custom<SortField>((value) => typeof value === 'string' && isSortField(value), { message: 'Unsupported sort field' });

const bookQuerySchema = z.object({
  collapseSeries: z.boolean().optional(),
  collapseLinked: z.boolean().optional(),
  filter: groupRuleSchema(5).optional(),
  q: z.string().max(200).optional(),
  randomSeed: z.number().int().min(0).max(MAX_RANDOM_SORT_SEED).optional(),
  sort: z
    .array(
      z.object({
        field: sortFieldSchema,
        dir: z.enum(['asc', 'desc']),
      }),
    )
    .max(5)
    .default([]),
  pagination: z
    .object({
      page: z.number().int().min(0).default(0),
      size: z.number().int().min(1).max(200).default(50),
      after: z
        .object({ title: z.string().max(10000).nullable(), id: z.number().int().positive() })
        .nullable()
        .optional(),
    })
    .superRefine((pagination, ctx) => {
      if (!isBookQueryOffsetWithinLimit(pagination.page * pagination.size)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `pagination window is too deep; page * size must be <= ${MAX_BOOK_QUERY_OFFSET_ROWS}`,
          path: ['page'],
        });
      }
    })
    .default({ page: 0, size: 50 }),
});

const jumpBucketsQuerySchema = bookQuerySchema.extend({
  maxBuckets: z.number().int().min(8).max(64).default(32),
});

function parseBookQuery(value: unknown, allowCursor: boolean): BookQuery {
  const result = bookQuerySchema.safeParse(value ?? {});
  if (!result.success) throw new BadRequestException(result.error.flatten());
  if (result.data.pagination.after !== undefined && !allowCursor) {
    throw new BadRequestException('Cursor browsing is only supported by the library books endpoint');
  }
  if (
    result.data.pagination.after !== undefined &&
    (result.data.collapseLinked ||
      result.data.collapseSeries ||
      (result.data.sort.length > 0 && (result.data.sort.length !== 1 || result.data.sort[0].field !== 'title' || result.data.sort[0].dir !== 'asc')))
  ) {
    throw new BadRequestException('Cursor browsing requires an unfolded ascending title listing');
  }
  return result.data as BookQuery;
}

@Injectable()
export class BookQueryPipe implements PipeTransform {
  transform(value: unknown): BookQuery {
    return parseBookQuery(value, false);
  }
}

@Injectable()
export class LibraryBookQueryPipe implements PipeTransform {
  transform(value: unknown): BookQuery {
    return parseBookQuery(value, true);
  }
}

@Injectable()
export class JumpBucketsQueryPipe implements PipeTransform {
  transform(value: unknown): JumpBucketsQuery {
    const result = jumpBucketsQuerySchema.safeParse(value ?? {});
    if (!result.success) throw new BadRequestException(result.error.flatten());
    if (result.data.pagination.after !== undefined) {
      throw new BadRequestException('Jump buckets do not support cursor browsing');
    }
    return result.data as JumpBucketsQuery;
  }
}
