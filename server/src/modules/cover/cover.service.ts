import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { CoverMedium, CoverSearchResult } from '@bookorbit/types';
import type { RequestUser } from '../../common/types/request-user';
import { BookReadService } from '../book/book-read.service';
import { LibraryService } from '../library/library.service';
import type { BookCoverSource } from '../book-cover-store/book-cover-store.repository';
import type { CoverProviderKey, CoverSearchParams } from './providers/cover-provider';
@Injectable()
export class CoverService {
  constructor(
    private readonly bookReadService: BookReadService,
    private readonly libraryService: LibraryService,
  ) {}
  listProviders(): Promise<CoverProviderKey[]> {
    return Promise.resolve([]);
  }
  searchCovers(
    _params: CoverSearchParams & {
      provider?: string;
    },
  ): Promise<CoverSearchResult[]> {
    void _params;
    return Promise.resolve([]);
  }
  proxyImage(_url: string): Promise<{
    buffer: Buffer;
    contentType: string;
  }> {
    void _url;
    return Promise.reject(new BadRequestException('Book covers are not supported by this catalog'));
  }
  async uploadCover(bookId: number, _buffer: Buffer, _mimeType: string, user: RequestUser, _medium?: CoverMedium): Promise<void> {
    void _medium;
    await this.verifyAccess(bookId, user);
    throw new BadRequestException('Book covers are not supported by this catalog');
  }
  async uploadCoverFromUrl(bookId: number, _url: string, user: RequestUser, _medium?: CoverMedium): Promise<void> {
    void _medium;
    await this.verifyAccess(bookId, user);
    throw new BadRequestException('Book covers are not supported by this catalog');
  }
  async deleteCover(bookId: number, user: RequestUser, _medium?: CoverMedium): Promise<BookCoverSource | null> {
    void _medium;
    await this.verifyAccess(bookId, user);
    throw new BadRequestException('Book covers are not supported by this catalog');
  }
  private async verifyAccess(bookId: number, user: RequestUser): Promise<void> {
    const libraryId = await this.bookReadService.findLibraryIdByBookId(bookId);
    if (libraryId === null) throw new NotFoundException(`Book ${bookId} not found`);
    await this.libraryService.verifyAccessLevel(user, libraryId, 'editor');
  }
}
