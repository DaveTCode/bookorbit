import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { EMPTY_CONTENT_FILTER_RULES } from '@bookorbit/types';
import type { RequestUser } from '../../common/types/request-user';
import { BookReadService } from '../book/book-read.service';
import { LibraryService } from '../library/library.service';
import { CoverService } from './cover.service';

const user: RequestUser = {
  id: 1,
  username: 'reader',
  name: 'Reader',
  email: null,
  active: true,
  isSuperuser: false,
  isDefaultPassword: false,
  tokenVersion: 1,
  settings: {},
  avatarUrl: null,
  provisioningMethod: 'local',
  permissions: [],
  contentFilters: EMPTY_CONTENT_FILTER_RULES,
};

async function setup() {
  const books = { findLibraryIdByBookId: vi.fn().mockResolvedValue(7) };
  const libraries = { verifyAccessLevel: vi.fn().mockResolvedValue(undefined) };
  const module = await Test.createTestingModule({
    providers: [CoverService, { provide: BookReadService, useValue: books }, { provide: LibraryService, useValue: libraries }],
  }).compile();
  return { module, service: module.get(CoverService), books, libraries };
}

describe('cover-free legacy API', () => {
  it('returns no search results and refuses proxies without making network requests', async () => {
    const { module, service } = await setup();
    const fetch = vi.spyOn(globalThis, 'fetch');
    await expect(service.searchCovers({ title: 'Story', provider: 'all' })).resolves.toEqual([]);
    await expect(service.proxyImage('https://example.com/image.jpg')).rejects.toBeInstanceOf(BadRequestException);
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
    await module.close();
  });

  it('checks editor access before refusing all mutations, leaving retained artwork intact', async () => {
    const { module, service, libraries } = await setup();
    const fetch = vi.spyOn(globalThis, 'fetch');
    await expect(service.uploadCover(42, Buffer.from('unused'), 'image/jpeg', user)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.uploadCoverFromUrl(42, 'https://example.com/image.jpg', user)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.deleteCover(42, user)).rejects.toBeInstanceOf(BadRequestException);
    expect(libraries.verifyAccessLevel).toHaveBeenCalledTimes(3);
    expect(libraries.verifyAccessLevel).toHaveBeenCalledWith(user, 7, 'editor');
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
    await module.close();
  });

  it('preserves missing-book and forbidden-library errors', async () => {
    const { module, service, books, libraries } = await setup();
    books.findLibraryIdByBookId.mockResolvedValueOnce(null);
    await expect(service.deleteCover(42, user)).rejects.toBeInstanceOf(NotFoundException);
    expect(libraries.verifyAccessLevel).not.toHaveBeenCalled();
    libraries.verifyAccessLevel.mockRejectedValue(new ForbiddenException());
    await expect(service.uploadCoverFromUrl(42, 'https://example.com/image.jpg', user)).rejects.toBeInstanceOf(ForbiddenException);
    await module.close();
  });
});
