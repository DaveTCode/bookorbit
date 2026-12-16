import { Test } from '@nestjs/testing';

import { MigrationRepository } from '../migration.repository';
import { CoverImporter } from './cover.importer';
import type { PlannerResult } from '../planner/planner.types';

const planned = {
  execution: {
    matchedBooks: [
      { sourceBookId: 'source-1', targetBookId: 901 },
      { sourceBookId: '../outside', targetBookId: 902 },
    ],
  },
} as PlannerResult;

async function makeImporter() {
  const repo = { setRunMetric: vi.fn().mockResolvedValue(undefined) };
  const module = await Test.createTestingModule({
    providers: [CoverImporter, { provide: MigrationRepository, useValue: repo }],
  }).compile();
  return { importer: module.get(CoverImporter), repo };
}

describe('cover-free migration compatibility', () => {
  it.each([null, '/source-media'])('records all cover matches as skipped with source root %s', async (sourceRoot) => {
    const { importer, repo } = await makeImporter();
    const ensureRunning = vi.fn().mockResolvedValue(undefined);
    await importer.import(41, planned, '/app', sourceRoot, ensureRunning);
    expect(repo.setRunMetric).toHaveBeenCalledExactlyOnceWith(
      41,
      'book_covers',
      'book_covers',
      expect.objectContaining({ processed: 2, skipped: 2, imported: 0, failed: 0 }),
    );
    expect(ensureRunning).not.toHaveBeenCalled();
  });

  it('propagates a failed metric write instead of reporting migration success', async () => {
    const { importer, repo } = await makeImporter();
    const error = new Error('metric unavailable');
    repo.setRunMetric.mockRejectedValue(error);
    await expect(importer.import(41, planned, '/app', '/source-media', vi.fn())).rejects.toBe(error);
  });
});
