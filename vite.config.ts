import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const filesIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/'))
    .sort();

/** Adds the content security policy, the licence notices and the offline service worker. */
function shell(): Plugin {
  let base = '/';
  let publicDir = '';
  let root = '';
  return {
    name: 'shell',
    apply: 'build',
    configResolved(c) {
      ({ base, publicDir, root } = c);
    },
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const dir = join(root, 'licenses');
        const notices = filesIn(dir)
          .map((f) => readFileSync(join(dir, f), 'utf8').trim())
          .join(`\n\n${'='.repeat(72)}\n\n`);
        this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: `${notices}\n` });

        const hash = createHash('sha256').update(notices);
        const files = new Set(['licenses.txt']);
        for (const f of Object.values(bundle).sort((a, b) => a.fileName.localeCompare(b.fileName))) {
          if (f.fileName.endsWith('.map')) continue;
          files.add(f.fileName);
          hash.update(f.fileName).update(f.type === 'chunk' ? f.code : f.source);
        }
        for (const f of filesIn(publicDir)) {
          files.add(f);
          hash.update(f).update(readFileSync(join(publicDir, f)));
        }
        files.delete('index.html');
        const urls = [base, ...[...files].map((f) => base + f)];
        const worker = readFileSync(join(root, 'src/sw.js'), 'utf8');
        hash.update(worker);
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: worker.replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12))).replace("['__FILES__']", JSON.stringify(urls)),
        });
      },
    },
  };
}

export default defineConfig({
  base: '/Blackjack/',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  plugins: [shell()],
  // Some tests play a few hundred thousand rounds.
  test: { testTimeout: 60_000 },
});
