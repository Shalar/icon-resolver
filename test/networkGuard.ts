import { afterEach, beforeEach, vi } from 'vitest';

/** Every test runs with network APIs replaced by stubs that fail loudly. */
export const networkCalls: string[] = [];

function blocked(api: string): () => never {
  return (): never => {
    networkCalls.push(api);
    throw new Error(`Network access via ${api} is not allowed in tests`);
  };
}

beforeEach(() => {
  networkCalls.length = 0;
  vi.stubGlobal('fetch', vi.fn(blocked('fetch')));
  vi.stubGlobal('XMLHttpRequest', vi.fn(blocked('XMLHttpRequest')));
  vi.stubGlobal('WebSocket', vi.fn(blocked('WebSocket')));
});

afterEach(() => {
  vi.unstubAllGlobals();
});
