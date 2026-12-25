import { BadRequestException, Injectable } from '@nestjs/common';
import type { BookCard, BookCoverSlot, ConcreteBookMediaKind, CoverAspectRatio, CoverMedia, CoverMedium } from '@bookorbit/types';
import type {
  BookCoverContext,
  BookCoverFaceRow,
  BookCoverOrigin,
  BookCoverSlotRow,
  BookCoverSource,
  BookCoverSources,
} from './book-cover-store.repository';
export type CoverVariant = 'cover' | 'display' | 'thumbnail';
export type CoverReadOptions = { medium?: CoverMedium; strict?: boolean; preferredMediaKind?: ConcreteBookMediaKind };
type SaveOptions = {
  origin: BookCoverOrigin;
  overwrite?: boolean;
  backfill?: boolean;
  fill?: {
    replaceOrigins?: readonly BookCoverOrigin[];
  };
  skipIfUnchanged?: boolean;
};
type SlotStateOptions = {
  backfill?: boolean;
};
export type BookCoverFaceInput = Omit<BookCoverFaceRow, 'bookId' | 'primaryFormat'> & {
  primaryFormat: string | null | undefined;
  slots: readonly BookCoverSlotRow[];
};
export type BookCoverFace = {
  coverAspectRatio: CoverAspectRatio;
  coverVersion: string;
};
export function pickCoverVersions(bookIds: readonly number[], versions: ReadonlyMap<number, string>): Record<number, string> {
  const picked: Record<number, string> = {};
  for (const bookId of bookIds) {
    const version = versions.get(bookId);
    if (version !== undefined) picked[bookId] = version;
  }
  return picked;
}
// Keep older callers compatible without opening files, querying slots or altering retained artwork.
@Injectable()
export class BookCoverStore {
  resolve(_bookId: number, _options: CoverReadOptions & { variant: CoverVariant }): Promise<string | null> {
    void _options;
    return Promise.resolve(null);
  }
  saveExtracted(_bookId: number, _medium: CoverMedium, _bytes: Buffer, _options: SaveOptions): Promise<boolean> {
    void _options;
    return Promise.resolve(false);
  }
  saveCustom(
    _bookId: number,
    _medium: CoverMedium,
    _bytes: Buffer,
    _options: {
      origin?: BookCoverOrigin;
      backfill?: boolean;
    } = {},
  ): Promise<boolean> {
    void _options;
    return Promise.reject(new BadRequestException('Book covers are not supported by this catalog'));
  }
  revert(
    _bookId: number,
    _medium: CoverMedium,
    _options: {
      backfill?: boolean;
    } = {},
  ): Promise<BookCoverSource | null> {
    void _options;
    return Promise.reject(new BadRequestException('Book covers are not supported by this catalog'));
  }
  markDormant(_bookId: number, _medium: CoverMedium, _options: SlotStateOptions = {}): Promise<boolean> {
    void _options;
    return Promise.resolve(false);
  }
  reactivate(_bookId: number, _medium: CoverMedium, _options: SlotStateOptions = {}): Promise<boolean> {
    void _options;
    return Promise.resolve(false);
  }
  pruneDormant(_bookId: number, _medium: CoverMedium, _dormantBefore: Date): Promise<boolean> {
    void _dormantBefore;
    return Promise.resolve(false);
  }
  slotsForAdoption(_bookId: number): Promise<BookCoverSlotRow[]> {
    void _bookId;
    return Promise.resolve([]);
  }
  adoptSlots(_sourceBookId: number, _sourceSlots: readonly BookCoverSlotRow[], _targetBookId: number): Promise<CoverMedium[]> {
    void _targetBookId;
    return Promise.resolve([]);
  }
  removeCoverDirectory(_bookId: number): Promise<void> {
    void _bookId;
    return Promise.resolve();
  }
  chooseSidecarMedium(_bookId: number, _bytes: Buffer): Promise<CoverMedium> {
    void _bytes;
    return Promise.reject(new BadRequestException('Book covers are not supported by this catalog'));
  }
  bookIdsWithExpiredDormantSlots(_libraryId: number, _dormantBefore: Date, _limit: number): Promise<number[]> {
    void _limit;
    return Promise.resolve([]);
  }
  reconcileInput(_bookId: number): Promise<{
    context: BookCoverContext;
    sources: BookCoverSources;
  } | null> {
    void _bookId;
    return Promise.resolve(null);
  }
  chooseWriteMedium(_bookId: number, _bytes?: Buffer): Promise<CoverMedium> {
    void _bytes;
    return Promise.reject(new BadRequestException('Book covers are not supported by this catalog'));
  }
  faceMediumFor(
    _bookId: number,
    _options?: {
      convertLegacy?: boolean;
    },
  ): Promise<CoverMedium> {
    void _options;
    return Promise.reject(new BadRequestException('Book covers are not supported by this catalog'));
  }
  mediaFor(_bookId: number): Promise<CoverMedia> {
    void _bookId;
    return Promise.resolve({ hasEbook: false, hasAudio: false });
  }
  slotIsEmpty(_bookId: number, _medium: CoverMedium): Promise<boolean> {
    void _medium;
    return Promise.resolve(true);
  }
  hasActiveSlot(_bookId: number, _medium: CoverMedium): Promise<boolean> {
    void _medium;
    return Promise.resolve(false);
  }
  fetchState(_bookId: number): Promise<{
    media: CoverMedia;
    filled: Record<CoverMedium, boolean>;
    locked: CoverMedium[];
  } | null> {
    void _bookId;
    return Promise.resolve({ media: { hasEbook: false, hasAudio: false }, filled: { ebook: false, audio: false }, locked: [] });
  }
  slotsFor(_bookIds: number[]): Promise<Map<number, BookCoverSlotRow[]>> {
    void _bookIds;
    return Promise.resolve(new Map());
  }
  faceOf(_input: BookCoverFaceInput): BookCoverFace {
    void _input;
    return { coverAspectRatio: '2/3', coverVersion: '' };
  }
  faceForContext(_context: BookCoverContext, _legacyVersion: string): BookCoverFace {
    void _legacyVersion;
    return { coverAspectRatio: '2/3', coverVersion: '' };
  }
  facesFor(_bookIds: readonly number[]): Promise<Map<number, BookCoverFace>> {
    void _bookIds;
    return Promise.resolve(new Map());
  }
  versionsFor(_bookIds: readonly number[]): Promise<Map<number, string>> {
    void _bookIds;
    return Promise.resolve(new Map());
  }
  enrichCardFaces(cards: BookCard[]): Promise<void> {
    for (const card of cards) {
      card.hasCover = false;
      card.coverVersion = '';
    }
    return Promise.resolve();
  }
  slotDtos(_context: Pick<BookCoverContext, 'media' | 'slots'>): Record<CoverMedium, BookCoverSlot | null> {
    void _context;
    return { ebook: null, audio: null };
  }
  contextFor(_bookId: number): Promise<BookCoverContext | null> {
    void _bookId;
    return Promise.resolve(null);
  }
  convertLegacy(
    _bookId: number,
    _options: {
      emit?: boolean;
    } = {},
  ): Promise<{
    converted: boolean;
    libraryId: number;
  }> {
    void _options;
    return Promise.reject(new BadRequestException('Book covers are not supported by this catalog'));
  }
  removeBrokenSlots(_bookId: number): Promise<{
    hadSlots: boolean;
    removed: number;
  }> {
    void _bookId;
    return Promise.resolve({ hadSlots: false, removed: 0 });
  }
}
