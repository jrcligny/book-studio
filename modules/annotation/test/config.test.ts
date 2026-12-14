import assert from 'node:assert/strict';
import test from 'node:test';
import { assertRuntime, config } from '../src/lib/config.ts';

const books = { BOOKS_PATH: '/books', DATABASE_URL: 'postgres://annot:annot@127.0.0.1:5432/annot' };

test('production refuses dev, unset, and proxy without an allowlist', () => {
  assert.throws(() => assertRuntime(config({ NODE_ENV: 'production', AUTH_MODE: 'dev', ...books })), /AUTH_MODE=dev/);
  assert.throws(() => assertRuntime(config({ NODE_ENV: 'production', ...books })), /AUTH_MODE=proxy/);
  assert.throws(
    () => assertRuntime(config({ NODE_ENV: 'production', AUTH_MODE: 'proxy', ...books })),
    /AUTH_ALLOWED_USERS/,
  );
  assert.equal(config({ NODE_ENV: 'production' }).authMode, '');
  assert.equal(config({}).authMode, 'dev');
  assert.doesNotThrow(() =>
    assertRuntime(
      config({
        NODE_ENV: 'production',
        AUTH_MODE: 'proxy',
        AUTH_ALLOWED_USERS: 'jrcligny',
        ...books,
      }),
    ),
  );
});

test('BOOKS_REF overrides BOOKS_BRANCH and defaults to main', () => {
  assert.equal(config({ BOOKS_REF: 'release', BOOKS_BRANCH: 'main' }).booksBranch, 'release');
  assert.equal(config({ BOOKS_BRANCH: 'develop' }).booksBranch, 'develop');
  assert.equal(config({}).booksBranch, 'main');
  assert.equal(config({}).booksPath, '/books');
});
