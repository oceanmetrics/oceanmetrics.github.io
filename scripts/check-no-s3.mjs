// the storage check: nothing this repo runs or serves names the retired S3 bucket. every published file is read from
// the public storage host (hugo.yaml params.storage; Cloudflare R2 behind the storage Worker), and the bucket
// `oceanmetrics.io-public` on S3 is being frozen and then deleted, so a reader left on it would break.
//
//   node scripts/check-no-s3.mjs            the repo's tracked files (git ls-files), minus SKIP below
//   node scripts/check-no-s3.mjs public     every text file of a build (the site Hugo wrote)
//
// exit 0 when nothing is found, 1 with one line per finding. scripts/storage.test.mjs runs both the rule and the scan.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

// the pattern is assembled from parts, so this file passes its own scan
const AWS = ['amazon', 'aws'].join('')
const BUCKET = ['oceanmetrics.io', 'public'].join('-')
/** an S3 endpoint host (any region, path-style or virtual-hosted), an s3:// url, or the bucket's name */
export const S3_RE = new RegExp(
  `(?:[a-z0-9.-]+\\.)?s3[.-](?:[a-z0-9-]+\\.)?${AWS}\\.com|\\bs3://|${BUCKET.replaceAll('.', '\\.')}`, 'i')

/**
 * tracked paths the source scan leaves out, each with its reason. these are not executed and not served:
 * a test names the bucket to prove it is refused, and prose may tell the history.
 */
export const SKIP = [
  { re: /^scripts\/[^/]+\.test\.mjs$/, why: 'tests: they name the bucket to assert it is refused or rewritten' },
  { re: /^scripts\/fixtures\//,        why: 'test fixtures, read only by the tests' },
  { re: /^(README|PLAN|PRODUCT|DESIGN)\.md$/, why: 'repository docs (history of the storage move), not served' },
  { re: /^package-lock\.json$/,        why: 'the lockfile: registry tarball urls and integrity hashes only' },
  { re: /^scripts\/check-no-s3\.mjs$/, why: 'this file: its comments and reasons describe what the pattern matches' },
]
/** tracked paths that may name the bucket although they run or are served: none. add { re, why } only with a reason. */
export const ALLOW = []
/** files of a build that may match, each with its reason */
export const BUILD_ALLOW = [
  { re: /^schemas\/om-notebook\/v\d+\.\d+\.\d+\/schema\.json$/,
    why: 'a byte-for-byte copy of a schema of the pinned @oceanmetrics/catalog, served at its $id: a field description says a manifest may be "an s3:// or https:// URL" (any bucket; no host, nothing is fetched)' },
]

const TEXT = /\.(html?|m?js|css|json|xml|ya?ml|toml|txt|md|py|sh|svg|webmanifest|map)$/i
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])

/** the findings of `text`: [{ line, text }] for every line that names S3 */
export const findS3 = (text) => String(text).split('\n').flatMap((l, i) => (S3_RE.test(l) ? [{ line: i + 1, text: l.trim().slice(0, 160) }] : []))

/** the findings over files: `files` are paths relative to `root`; `skip` lists { re } to leave out */
export function scan(root, files, skip = []) {
  const out = []
  for (const f of files) {
    if (!TEXT.test(f) || skip.some((s) => s.re.test(f))) continue
    for (const hit of findS3(readFileSync(join(root, f), 'utf8'))) out.push({ file: f, ...hit })
  }
  return out
}

/** the tracked files of the repo at `root` */
export const tracked = (root) => execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)

/** scan the repo's tracked files (no `dir`) or every text file of the build in `dir` */
export function checkNoS3(root, dir = null) {
  if (dir) return scan(dir, walk(dir).map((f) => relative(dir, f)), BUILD_ALLOW)
  return scan(root, tracked(root), [...SKIP, ...ALLOW])
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] ?? null
  const hits = checkNoS3(process.cwd(), dir)
  for (const h of hits) console.error(`check-no-s3: ${h.file}:${h.line}: ${h.text}`)
  console.log(hits.length ? `check-no-s3: FAIL (${hits.length} in ${dir ?? 'the tracked files'})` : `check-no-s3: ok (${dir ?? 'the tracked files'} name no S3 host or bucket)`)
  process.exit(hits.length ? 1 : 0)
}
