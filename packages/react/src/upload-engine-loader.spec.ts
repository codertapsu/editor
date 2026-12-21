/**
 * @vitest-environment node
 */
import type { createUploadEngine } from './upload-engine.js';

/** The loader fresh from its module, its memo of the load empty, with a count of the loads it asked for. */
async function freshLoader(failures = 0) {
  vi.resetModules();
  const loads = { count: 0 };
  vi.doMock('./upload-engine.js', (importOriginal) => {
    loads.count += 1;
    if (loads.count <= failures) {
      // Offline, say: the chunk never came.
      throw new Error('offline');
    }

    return importOriginal();
  });
  const { loadUploadEngine } = await import('./upload-engine-loader.js');

  return { loads, loadUploadEngine };
}

describe('loadUploadEngine', () => {
  afterEach(() => {
    vi.doUnmock('./upload-engine.js');
  });

  it('loads what sends files once, for every file that goes, those that go while it loads too', async () => {
    const { loads, loadUploadEngine } = await freshLoader();
    expect(loads.count).toBe(0);

    // One promise, the same for every file.
    const loading = loadUploadEngine();
    expect(loadUploadEngine()).toBe(loading);
    const [first, second] = await Promise.all([loading, loadUploadEngine()]);
    const third = await loadUploadEngine();

    expect(loads.count).toBe(1);
    expect(typeof first).toBe('function');
    expect([second, third]).toEqual([first, first]);
  });

  it('asks for it again after a load that failed', async () => {
    const { loads, loadUploadEngine } = await freshLoader(1);

    // Both files that went meanwhile hear of the one failure.
    const asked = [loadUploadEngine(), loadUploadEngine()];
    await expect(asked[0]).rejects.toThrow();
    await expect(asked[1]).rejects.toThrow();
    expect(loads.count).toBe(1);

    const loaded: typeof createUploadEngine = await loadUploadEngine();
    expect([loads.count, typeof loaded]).toEqual([2, 'function']);
    expect(await loadUploadEngine()).toBe(loaded);
    expect(loads.count).toBe(2);
  });
});
