import { Injectable } from '@nestjs/common';

import { MigrationRepository } from '../migration.repository';
import type { PlannerResult } from '../planner/planner.types';
import { type RunStateCheck, emptyCounters } from './executor-utils';

@Injectable()
export class CoverImporter {
  constructor(private readonly repo: MigrationRepository) {}

  async import(
    runId: number,
    planned: PlannerResult,
    _appDataPath: string,
    _sourceMediaRootPath: string | null,
    _ensureRunning: RunStateCheck,
  ): Promise<void> {
    void _ensureRunning;
    const counters = emptyCounters();
    counters.processed = planned.execution.matchedBooks.length;
    counters.skipped = counters.processed;
    await this.repo.setRunMetric(runId, 'book_covers', 'book_covers', counters);
  }
}
