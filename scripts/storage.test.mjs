// node --test: the one storage host, and no S3 in anything the repo runs or serves (scripts/check-no-s3.mjs)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_STORAGE_HOST, STORAGE_HOST as CATALOG_HOST, S3_PATH_STYLE, S3_VIRTUAL_HOST } from '@oceanmetrics/catalog/storage'
import { FEEDS, STORAGE_HOST } from '../static/js/alerts.js'
import { ALLOW, BUILD_ALLOW, S3_RE, SKIP, checkNoS3, findS3, scan } from './check-no-s3.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('one storage host: hugo.yaml params.storage, alerts.js and the pinned catalog agree', () => {
  const m = readFileSync(join(ROOT, 'hugo.yaml'), 'utf8').match(/^  storage:\s*(\S+)\s*$/m)
  assert.ok(m, 'hugo.yaml sets params.storage')
  assert.equal(m[1], 'https://storage.oceanmetrics.io')
  assert.equal(STORAGE_HOST, m[1], 'static/js/alerts.js STORAGE_HOST')
  assert.equal(CATALOG_HOST, m[1], '@oceanmetrics/catalog/storage STORAGE_HOST')
  assert.equal(DEFAULT_STORAGE_HOST, m[1], 'the pinned catalog reads the storage host by default (scripts/counts.mjs)')
  assert.equal(FEEDS, `${m[1]}/indicators/feeds/`)
})

test('the alerts page takes its feeds folder from the site param, not a literal host', () => {
  const html = readFileSync(join(ROOT, 'layouts/alerts/list.html'), 'utf8')
  assert.match(html, /\$feeds := printf "%s\/indicators\/feeds\/" \(strings\.TrimSuffix "\/" site\.Params\.storage\)/)
  assert.doesNotMatch(html, /https:\/\/storage\.oceanmetrics\.io\//, 'no storage url typed into the template')
})

test('S3_RE: every form of the bucket address, and nothing else', () => {
  for (const s of [
    S3_PATH_STYLE, S3_VIRTUAL_HOST, `${S3_PATH_STYLE}/indicators/feeds/all.xml`,
    'https://s3.amazonaws.com/some-bucket/x', 'https://bucket.s3.us-west-2.amazonaws.com/x', 'https://s3-us-west-2.amazonaws.com/b/x',
    's3://any-bucket/key', 'aws s3 ls oceanmetrics.io-public', 'OM_S3_BUCKET=oceanmetrics.io-public',
  ]) assert.match(s, S3_RE, s)
  for (const s of [
    'https://storage.oceanmetrics.io/indicators/feeds/all.xml', 'https://oceanmetrics.io/public/', 'oceanmetrics-io-public-enam',
    'the css3 spec', 'https://aws.amazon.com/', 'items3://x',
  ]) assert.doesNotMatch(s, S3_RE, s)
})

test('findS3 and scan: line numbers, the skip list, text files only', () => {
  assert.deepEqual(findS3(`ok\nfetch('${S3_PATH_STYLE}/a.json')\nok`), [{ line: 2, text: `fetch('${S3_PATH_STYLE}/a.json')` }])
  const fix = join(ROOT, 'scripts', 'fixtures', 'no-s3')
  assert.deepEqual(scan(fix, ['clean.js', 'reader.js', 'image.png']).map((h) => `${h.file}:${h.line}`), ['reader.js:2'])
  assert.deepEqual(scan(fix, ['clean.js', 'reader.js'], [{ re: /^reader\.js$/ }]), [])
})

test('nothing the repo runs or serves names the S3 host or the bucket', () => {
  const hits = checkNoS3(ROOT)
  assert.deepEqual(hits.map((h) => `${h.file}:${h.line}: ${h.text}`), [])
  assert.deepEqual(ALLOW, [], 'the allow-list is empty: add an entry only with a reason')
  for (const s of [...SKIP, ...ALLOW, ...BUILD_ALLOW]) assert.ok(s.re instanceof RegExp && s.why.length > 10, 'every skipped path has a reason')
})

test('a build is scanned whole, but for the one schema copy that says a manifest may be an s3:// url', () => {
  assert.equal(BUILD_ALLOW.length, 1)
  assert.match('schemas/om-notebook/v1.0.0/schema.json', BUILD_ALLOW[0].re)
  assert.doesNotMatch('schemas/layer/v1.0.0/schema.json', BUILD_ALLOW[0].re)
  assert.doesNotMatch('alerts/index.html', BUILD_ALLOW[0].re)
  const fix = join(ROOT, 'scripts', 'fixtures', 'no-s3')
  assert.deepEqual(checkNoS3(ROOT, fix).map((h) => `${h.file}:${h.line}`), ['reader.js:2'], 'a build dir: every text file, no source skip list')
})
