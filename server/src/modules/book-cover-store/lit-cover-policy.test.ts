import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { BookCard } from '@bookorbit/types';
import { BookCoverStoreRepository } from './book-cover-store.repository';
import { BookCoverStore } from './book-cover-store.service';
import { CoverSlotReconciler } from '../metadata/cover-slot-reconciler.service';
import { MetadataService } from '../metadata/metadata.service';
import { CoverSlotBackfillService } from '../cover/cover-slot-backfill.service';

describe('Lit cover-free catalog', () => {
  it('serves no legacy cover artifacts and never queries slots or versions', async () => {
    const repository = { findContext: vi.fn(), slotsFor: vi.fn(), findFaceRows: vi.fn() };
    const module = await Test.createTestingModule({
      providers: [BookCoverStore, { provide: BookCoverStoreRepository, useValue: repository }],
    })
      .useMocker((token) => (token === ConfigService ? { getOrThrow: () => 'unused-lit-cover-path' } : {}))
      .compile();
    const store = module.get(BookCoverStore);

    await expect(store.resolve(42, { variant: 'thumbnail' })).resolves.toBeNull();
    await expect(store.resolve(42, { variant: 'cover', medium: 'audio' })).resolves.toBeNull();
    await expect(store.slotsFor([42])).resolves.toEqual(new Map());
    await expect(store.versionsFor([42])).resolves.toEqual(new Map());
    await expect(store.contextFor(42)).resolves.toBeNull();
    await expect(store.reconcileInput(42)).resolves.toBeNull();
    await expect(store.bookIdsWithExpiredDormantSlots(1, new Date(), 100)).resolves.toEqual([]);
    const cards = [{ id: 42, hasCover: true, coverVersion: 'legacy:old' }] as BookCard[];
    await store.enrichCardFaces(cards);
    expect(cards).toEqual([{ id: 42, hasCover: false, coverVersion: '' }]);
    expect(repository.findContext).not.toHaveBeenCalled();
    expect(repository.slotsFor).not.toHaveBeenCalled();
    expect(repository.findFaceRows).not.toHaveBeenCalled();
    await module.close();
  });

  it('does not extract, download, reconcile, prune or backfill covers', async () => {
    const module = await Test.createTestingModule({
      providers: [MetadataService, CoverSlotReconciler, CoverSlotBackfillService],
    })
      .useMocker(() => ({}))
      .compile();
    const metadata = module.get(MetadataService);
    const reconciler = module.get(CoverSlotReconciler);
    const backfill = module.get(CoverSlotBackfillService);
    const fetch = vi.spyOn(globalThis, 'fetch');

    await expect(metadata.downloadAndSaveCover([{ url: 'https://example.com/cover.jpg' }], 42, 'ebook')).resolves.toBe(false);
    await expect(metadata.refreshCoverForBook(42, 'missing.epub', 'epub')).resolves.toBe(false);
    await metadata.saveExtractedCoverBytes(42, Buffer.from('unused'));
    await reconciler.enqueue([42], { filesChanged: true });
    await expect(reconciler.reconcile(42)).resolves.toEqual({ libraryId: null, changed: false, filled: [] });
    await reconciler.enqueueExpiredDormant(1);
    await backfill.onApplicationBootstrap();
    await expect(backfill.run()).resolves.toEqual({ processed: 0, converted: 0, filled: 0, failed: 0, repaired: 0 });
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
    await module.close();
  });

  it('rejects custom cover writes instead of changing retained artwork', async () => {
    const module = await Test.createTestingModule({ providers: [BookCoverStore] })
      .useMocker((token) => (token === ConfigService ? { getOrThrow: () => 'unused-lit-cover-path' } : {}))
      .compile();
    const store = module.get(BookCoverStore);
    await expect(store.saveCustom(42, 'ebook', Buffer.from('unused'))).rejects.toBeInstanceOf(BadRequestException);
    await expect(store.revert(42, 'ebook')).rejects.toBeInstanceOf(BadRequestException);
    await expect(store.saveExtracted(42, 'ebook', Buffer.from('unused'), { origin: 'embedded' })).resolves.toBe(false);
    await module.close();
  });
});
