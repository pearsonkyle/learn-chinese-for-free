// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const code = readFileSync('public/registerSW.js', 'utf8');

function registration(active = false) {
  const handlers = new Map<string, () => void>();
  const worker = {
    state: 'installing',
    addEventListener: (name: string, callback: () => void) => handlers.set(name, callback),
  };
  const value = {
    installing: active ? null : worker,
    active: active ? { state: 'activated' } : null,
    waiting: null,
    addEventListener: vi.fn(),
  };
  return {
    value,
    fail: () => {
      worker.state = 'redundant';
      handlers.get('statechange')?.();
    },
  };
}

async function start(register: ReturnType<typeof vi.fn>, mode = 'production') {
  const timers: (() => void)[] = [];
  runInNewContext(code, {
    document: {
      currentScript: { src: 'https://example.org/app/registerSW.js', dataset: { mode } },
      readyState: 'complete',
    },
    navigator: { serviceWorker: { register, controller: null } },
    URL,
    console: { warn: vi.fn() },
    setTimeout: (callback: () => void) => {
      timers.push(callback);
      return timers.length;
    },
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  return timers;
}

it('re-registers a failed first install at the same scope and stops after activation', async () => {
  const first = registration();
  const second = registration(true);
  const register = vi.fn().mockResolvedValueOnce(first.value).mockResolvedValueOnce(second.value);
  const timers = await start(register);
  expect(register).toHaveBeenCalledWith('https://example.org/app/sw.js', { scope: '/app/' });
  first.fail();
  expect(timers).toHaveLength(1);
  timers.shift()?.();
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(register).toHaveBeenCalledTimes(2);
  expect(timers).toHaveLength(0);
});

it('bounds registration failures to three attempts', async () => {
  const register = vi.fn().mockRejectedValue(new Error('temporary failure'));
  const timers = await start(register);
  for (let i = 0; i < 2; i++) {
    expect(timers).toHaveLength(1);
    timers.shift()?.();
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  expect(register).toHaveBeenCalledTimes(3);
  expect(timers).toHaveLength(0);
});

it('does not install a production worker in development', async () => {
  const register = vi.fn();
  await start(register, 'development');
  expect(register).not.toHaveBeenCalled();
});
