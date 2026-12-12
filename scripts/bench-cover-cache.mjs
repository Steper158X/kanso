import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';

const [baseline = 'HEAD', mode, rawCount = '96'] = process.argv.slice(2);
const count = Number(rawCount);
const bytesPerCover = 512 * 1024;
assert(Number.isSafeInteger(count) && count > 0);

if (!mode) {
  const samples = { before: [], after: [] };
  for (let trial = 0; trial < 5; trial++) {
    for (const side of ['before', 'after']) {
      const sample = JSON.parse(execFileSync(process.execPath, [process.argv[1], baseline, side, String(count)], { encoding: 'utf8' }));
      samples[side].push(sample);
      console.log(side, JSON.stringify(sample));
    }
  }
  for (const [side, runs] of Object.entries(samples)) {
    for (const metric of ['peakRssKiB', 'peakBodyBytes', 'ms']) {
      const values = runs.map((run) => run[metric]).sort((a, b) => a - b);
      console.log(`${side} ${metric}: median ${values[2]}, range ${values[0]} to ${values.at(-1)}`);
    }
  }
} else {
  assert(['before', 'after'].includes(mode));
  const entry = new URL('../src/state/cover-cache.ts', import.meta.url).href;
  const mocks = new Map(Object.entries({
    nsh: `export function signal(value) { const read = () => value; read.set = next => { value = next; }; read.update = fn => { value = fn(value); }; return read; }
          export const network = () => ({ online: true }); export const untracked = fn => fn();`,
    '../lib/md5': `import { createHash } from 'node:crypto'; export const md5 = input => createHash('md5').update(input).digest('hex');`,
    '../lib/storage': `export const readSetting = async (_, fallback) => fallback; export const writeSetting = async () => {};`,
    './downloads': `export const fileUrl = path => new URL('file://' + path).href;`,
    './servers': `export const useServers = () => { throw Error('pass servers'); };`,
    './settings': `export const coverCacheEnabled = () => true; export const coverCacheMaxDays = () => 14; export const coverCacheMaxMb = () => 512;`,
  }).map(([name, source]) => [name, `data:text/javascript,${encodeURIComponent(source)}`]));
  const baselineSource = mode === 'before' ? execFileSync('git', ['show', `${baseline}:src/state/cover-cache.ts`], { encoding: 'utf8' }) : undefined;
  registerHooks({
    resolve(specifier, context, next) {
      const url = context.parentURL === entry && mocks.get(specifier);
      return url ? { url, shortCircuit: true } : next(specifier, context);
    },
    load(url, context, next) {
      return url === entry && baselineSource !== undefined
        ? { ...next(url, context), source: baselineSource, shortCircuit: true }
        : next(url, context);
    },
  });

  const { createCoverCache } = await import(entry);
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const expected = new Map();
  const saved = new Set();
  let outstanding = 0;
  let peakBodyBytes = 0;
  const cache = createCoverCache({
    root: '/covers',
    servers: { activeId: () => 's', client: () => ({ baseUrl: 'https://music.test', username: 'u', coverUrl: id => `https://music.test/${id}` }) },
    fs: {
      mkdir: async () => {},
      writeFile: async (path, data) => {
        await tick();
        const digest = createHash('sha256').update(data).digest('hex');
        assert.equal(digest, expected.get(path));
        assert(!saved.has(path));
        saved.add(path);
        outstanding -= data.byteLength;
      },
      unlink: async (path) => { assert(saved.delete(path)); },
    },
    fetch: async (url) => ({
      ok: true,
      arrayBuffer: async () => {
        await tick();
        const buffer = new Uint8Array(bytesPerCover).fill(Number(new URL(url).pathname.slice(1)) % 251);
        outstanding += buffer.byteLength;
        peakBodyBytes = Math.max(peakBodyBytes, outstanding);
        return buffer.buffer;
      },
    }),
  });
  const fixture = Buffer.alloc(bytesPerCover);
  for (let i = 0; i < count; i++) {
    const { key } = cache.request(String(i), 300);
    expected.set(`/covers/${key}.img`, createHash('sha256').update(fixture.fill(i % 251)).digest('hex'));
  }
  const start = performance.now();
  for (let i = 0; i < count; i++) assert.equal(cache.lookup(String(i), 300), null);
  while (cache.stats().files < count && performance.now() - start < 10_000) await tick();
  const ms = performance.now() - start;
  assert.deepEqual(cache.stats(), { files: count, bytes: bytesPerCover * count });
  assert.equal(saved.size, count);
  assert.equal(outstanding, 0);
  assert(cache.lookup('0', 300)?.startsWith('file://'));
  console.log(JSON.stringify({ covers: saved.size, peakBodyBytes, peakRssKiB: process.resourceUsage().maxRSS, ms: Math.round(ms * 10) / 10 }));
  await cache.clear();
}
