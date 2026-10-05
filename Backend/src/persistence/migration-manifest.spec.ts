import { join } from 'node:path';

const readFileSyncMock = jest.fn<string, [string, string]>();

jest.mock('node:fs', () => ({
  readFileSync: (path: string, encoding: string) => readFileSyncMock(path, encoding),
}));

import { loadMigrationManifest } from './migration-manifest';

/**
 * The loader tries two candidate paths in order:
 *   1. `<module>/../../prisma/migrations/manifest.json`
 *   2. `process.cwd()/prisma/migrations/manifest.json`
 * We mock readFileSync so each candidate's behavior is fully controlled,
 * covering: first-hit success, fallback to second, non-array skip, parse
 * failure skip, and total miss.
 */
describe('loadMigrationManifest', () => {
  const cwdCandidate = join(process.cwd(), 'prisma', 'migrations', 'manifest.json');

  beforeEach(() => {
    readFileSyncMock.mockReset();
  });

  it('returns the parsed array from the first candidate when it is valid', () => {
    const manifest = [
      { id: 'm1', checksum: 'c1' },
      { id: 'm2', checksum: 'c2' },
    ];
    readFileSyncMock.mockReturnValueOnce(JSON.stringify(manifest));
    expect(loadMigrationManifest()).toEqual(manifest);
    expect(readFileSyncMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to the cwd candidate when the first path throws', () => {
    const manifest = [{ id: 'cwd-mig', checksum: 'deadbeef' }];
    readFileSyncMock
      .mockImplementationOnce(() => {
        throw new Error('ENOENT');
      })
      .mockImplementationOnce((path) => {
        expect(path).toBe(cwdCandidate);
        return JSON.stringify(manifest);
      });
    expect(loadMigrationManifest()).toEqual(manifest);
    expect(readFileSyncMock).toHaveBeenCalledTimes(2);
  });

  it('skips a candidate whose JSON is not an array and tries the next', () => {
    const manifest = [{ id: 'ok', checksum: 'x' }];
    readFileSyncMock
      .mockReturnValueOnce(JSON.stringify({ not: 'an-array' }))
      .mockReturnValueOnce(JSON.stringify(manifest));
    expect(loadMigrationManifest()).toEqual(manifest);
    expect(readFileSyncMock).toHaveBeenCalledTimes(2);
  });

  it('skips a candidate with invalid JSON and tries the next', () => {
    const manifest = [{ id: 'ok', checksum: 'x' }];
    readFileSyncMock
      .mockReturnValueOnce('{ not valid json')
      .mockReturnValueOnce(JSON.stringify(manifest));
    expect(loadMigrationManifest()).toEqual(manifest);
  });

  it('returns an empty array when no candidate yields a valid array', () => {
    readFileSyncMock.mockImplementation(() => {
      throw new Error('ENOENT');
    });
    expect(loadMigrationManifest()).toEqual([]);
    expect(readFileSyncMock).toHaveBeenCalledTimes(2);
  });

  it('returns an empty array when both candidates are non-array JSON', () => {
    readFileSyncMock
      .mockReturnValueOnce(JSON.stringify({ a: 1 }))
      .mockReturnValueOnce(JSON.stringify('string'));
    expect(loadMigrationManifest()).toEqual([]);
  });
});
