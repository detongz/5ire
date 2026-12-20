import { ERROR_MODEL } from 'consts';
import type { IChatProviderConfig } from 'providers/types';

const electronStoreData: Record<string, unknown> = { providers: [] };

(globalThis as any).window = {
  electron: {
    store: {
      get: (key: string) => electronStoreData[key],
      set: (key: string, value: unknown) => {
        electronStoreData[key] = value;
      },
    },
  },
  envVars: {
    SUPA_PROJECT_ID: 'placeholder',
    SUPA_KEY: 'placeholder-key',
  },
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const useProviderStore = require('../../src/stores/useProviderStore').default;

const makeProvider = (apiKey: string) =>
  ({
    name: 'HopBase',
    apiBase: 'https://api.hop-base.com/v1',
    apiKey,
    modelsEndpoint: '/models',
    models: [],
  }) as unknown as IChatProviderConfig;

const okResponse = (ids: string[]) => ({
  ok: true,
  status: 200,
  statusText: 'OK',
  json: async () => ({ data: ids.map((id) => ({ id, name: id })) }),
});

describe('useProviderStore getModels discovery', () => {
  beforeEach(() => {
    useProviderStore.getState().clearModelsCache();
    (globalThis as any).fetch = jest.fn();
  });

  test('surfaces HTTP failures as ErrorModel without caching them', async () => {
    const fetchMock = (globalThis as any).fetch as jest.Mock;
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ error: { message: 'invalid key' } }),
      })
      .mockResolvedValueOnce(okResponse(['claude-sonnet-4-5']));

    const provider = makeProvider('bad-key');
    const failed = await useProviderStore
      .getState()
      .getModels(provider, { withDisabled: true });
    expect(failed.some((m: { name: string }) => m.name === ERROR_MODEL)).toBe(
      true,
    );

    const retried = await useProviderStore
      .getState()
      .getModels(provider, { withDisabled: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(retried.map((m: { name: string }) => m.name)).toEqual([
      'claude-sonnet-4-5',
    ]);
  });

  test('keys cache by apiKey so a late response for key A cannot pollute key B', async () => {
    const fetchMock = (globalThis as any).fetch as jest.Mock;
    let resolveA!: (value: unknown) => void;
    const pendingA = new Promise((resolve) => {
      resolveA = resolve;
    });
    fetchMock.mockImplementationOnce(() => pendingA).mockResolvedValueOnce(
      okResponse(['model-for-b']),
    );

    const reqA = useProviderStore
      .getState()
      .getModels(makeProvider('key-A'), { withDisabled: true });
    const resB = await useProviderStore
      .getState()
      .getModels(makeProvider('key-B'), { withDisabled: true });
    expect(resB.map((m: { name: string }) => m.name)).toEqual(['model-for-b']);

    resolveA(okResponse(['model-for-a']));
    const resA = await reqA;
    expect(resA.map((m: { name: string }) => m.name)).toEqual(['model-for-a']);

    const cachedB = await useProviderStore
      .getState()
      .getModels(makeProvider('key-B'), { withDisabled: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cachedB.map((m: { name: string }) => m.name)).toEqual(['model-for-b']);
  });
});
