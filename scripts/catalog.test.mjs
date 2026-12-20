// node --test: the rules of scripts/sync-catalog.mjs (the /data/ pages), one small fixture per rule, and a whole build
// over the bucket-shaped fixture tree in scripts/fixtures/catalog/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  aliasTarget, appOf, buildCatalog, cleanContacts, cleanProviders, doiUrl, familyOf, filesOf, filesOffered, finishRows,
  formatBytes, hostingOf, isHidden, jsonLd, licenseOf, main, missingOf, oneLine, pagePath, primaryProvider, reportsHref,
  rowFromCollection, rowFromLink, serialize, storeKey,
} from './sync-catalog.mjs'
import { dirReader } from './counts.mjs'

const HOST = 'https://storage.oceanmetrics.io'
const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'catalog')
const ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/

/** the fixture reader, recording every key read */
function recording() {
  const read = dirReader(FIX), keys = []
  return { keys, read: async k => { keys.push(k); return read(k) } }
}

// ---- licence -------------------------------------------------------------------------------------------------------

test('licence label, class and link: known ids, non-commercial, other, none', () => {
  assert.deepEqual(licenseOf('CC-BY-4.0'), { id: 'CC-BY-4.0', label: 'CC BY 4.0', cls: 'open', url: 'https://spdx.org/licenses/CC-BY-4.0.html' })
  assert.deepEqual(licenseOf('CC-PDDC', { url: 'https://www.usa.gov/publicdomain/label/1.0/' }),
    { id: 'CC-PDDC', label: 'Public domain', cls: 'open', url: 'https://www.usa.gov/publicdomain/label/1.0/' })
  assert.equal(licenseOf('CC-BY-NC-3.0').cls, 'nc')
  assert.equal(licenseOf('CC-BY-NC-ND-4.0').cls, 'nc', 'an unknown NC id is still non-commercial')
  // the document's own licence link wins over the manifest's url and the SPDX page
  assert.equal(licenseOf('CC-BY-4.0', { link: 'https://example.org/terms', url: 'https://example.org/other' }).url, 'https://example.org/terms')
  assert.deepEqual(licenseOf('other'), { id: 'other', label: 'Other terms (see the licence link)', cls: 'other', url: null })
  assert.equal(licenseOf('various').label, 'Various (set per record)')
  assert.deepEqual(licenseOf(null), { id: null, label: null, cls: 'other', url: null })
})

// ---- DOI -----------------------------------------------------------------------------------------------------------

test('DOI link: every written form becomes https://doi.org/<doi>; anything else is null', () => {
  for (const v of ['10.48670/moi-00019', 'doi:10.48670/moi-00019', 'DOI: 10.48670/moi-00019', 'https://doi.org/10.48670/moi-00019',
    'http://dx.doi.org/10.48670/moi-00019', ' https://doi.org/10.48670/moi-00019. ']) assert.equal(doiUrl(v), 'https://doi.org/10.48670/moi-00019', v)
  for (const v of [null, '', 'https://marine.copernicus.eu', 'moi-00019', '11.1/x']) assert.equal(doiUrl(v), null, String(v))
})

// ---- one row by canonical address ----------------------------------------------------------------------------------

test('a collection listed twice (gazetteer-relative and absolute, or by the Atlas and directly) resolves to one row', async () => {
  const cat = await buildCatalog(dirReader(FIX), { host: HOST })
  const obis = cat.rows.filter(r => r.stac === `${HOST}/obis-h3/collection.json`)
  assert.equal(obis.length, 1)
  assert.equal(cat.skipped.duplicate, 1)
  assert.equal(obis[0].path, 'obis-h3')
  // finishRows keeps the first of two rows with one path
  const a = { path: 'x', title: 'A', family: 'grid', aliases: [], providers: [], keywords: [], variables: [], files: [], extent: {}, license: {} }
  assert.deepEqual(finishRows([a, { ...a, title: 'B' }]).map(r => r.title), ['A'])
})

test('page path: the store path without collection.json, lower-cased; another host is filed under its name', () => {
  assert.equal(pagePath(`${HOST}/gazetteer/noaa_sanctuaries/collection.json`, HOST), 'gazetteer/noaa_sanctuaries')
  assert.equal(pagePath(`${HOST}/gazetteer/erddap/jplMURSST41mday/collection.json`, HOST), 'gazetteer/erddap/jplmursst41mday')
  assert.equal(pagePath(`${HOST}/obis-h3/collection.json`, HOST), 'obis-h3')
  assert.equal(pagePath('https://file.example.org/stac/v7/bl/collection.json', HOST), 'example/stac/v7/bl')
  assert.equal(storeKey(`${HOST}/atlas/x/collection.json`, HOST), 'atlas/x/collection.json')
  assert.equal(storeKey('https://file.example.org/stac/x.json', HOST), null, 'another host is never a store key')
})

// ---- aliases -------------------------------------------------------------------------------------------------------

test('an alias (the legacy places collection) gets no page; the collection it stands for names it', async () => {
  const cat = await buildCatalog(dirReader(FIX), { host: HOST })
  assert.equal(cat.rows.find(r => r.path === 'gazetteer/places'), undefined)
  const s = cat.rows.find(r => r.path === 'gazetteer/noaa_sanctuaries')
  assert.equal(s.aliases.length, 1)
  assert.equal(s.aliases[0].id, 'places')
  assert.equal(s.aliases[0].stac, `${HOST}/gazetteer/places/collection.json`)
  assert.match(s.aliases[0].note, /NMS:<code>/)
})

test('a successor-version link makes an alias without the table', () => {
  const doc = { links: [{ rel: 'successor-version', href: '../new_one/collection.json', title: 'renamed' }] }
  assert.deepEqual(aliasTarget('gazetteer/old_one', doc, `${HOST}/gazetteer/old_one/collection.json`, HOST, {}), { of: 'gazetteer/new_one', note: 'renamed' })
  assert.equal(aliasTarget('gazetteer/other', { links: [] }, `${HOST}/gazetteer/other/collection.json`, HOST, {}), null)
})

// ---- restricted and unlisted ---------------------------------------------------------------------------------------

test('a restricted or unlisted collection is never read and never listed', async () => {
  const { keys, read } = recording()
  const cat = await buildCatalog(read, { host: HOST })
  assert.ok(!keys.some(k => /secret_layer|atlas-restricted|unlisted_b/.test(k)), `read: ${keys.join(', ')}`)
  assert.ok(!keys.some(k => /example\.org/.test(k)), 'another host is never fetched')
  const text = JSON.stringify(cat)
  for (const s of ['secret_layer', 'atlas-restricted', 'unlisted_b', 'Restricted thing', 'Unlisted B']) assert.ok(!text.includes(s), s)
  assert.equal(cat.skipped.hidden, 3)
})

test('isHidden: access words on a link, a manifest row or a document, and the restricted prefix', () => {
  assert.equal(isHidden({ 'atlas:access': 'restricted' }), true)
  assert.equal(isHidden(null, { access: 'unlisted' }), true)
  assert.equal(isHidden({ 'gazetteer:access': 'private' }), true)
  assert.equal(isHidden({ href: 'https://storage.oceanmetrics.io/atlas-restricted/01H/collection.json' }), true)
  assert.equal(isHidden({ access: 'public', href: 'https://storage.oceanmetrics.io/atlas/a/collection.json' }), false)
  assert.equal(isHidden(null, undefined), false)
})

// ---- download: false -----------------------------------------------------------------------------------------------

test('download: false gives no file link, from layers.json, the document or the manifest', async () => {
  const cat = await buildCatalog(dirReader(FIX), { host: HOST })
  const eez = cat.rows.find(r => r.path === 'gazetteer/mr_eez')
  assert.equal(eez.download, false)
  assert.deepEqual(eez.files, [])
  assert.ok(!/places\.(parquet|pmtiles)/.test(JSON.stringify(eez)), 'no pmtiles or parquet address anywhere in the row')
  assert.ok(!('distribution' in eez.jsonld))
  assert.equal(eez.doi, 'https://doi.org/10.14284/632', 'the record and its DOI stay')
  const held = cat.rows.find(r => r.path === 'indicators/sources/held_source')
  assert.equal(held.download, false)
  assert.equal(filesOffered({ 'gazetteer:download': false }), false)
  assert.equal(filesOffered({ 'om:download': false }), false)
  assert.equal(filesOffered({}, null), true)
  assert.deepEqual(filesOf({ assets: { places: { href: './places.parquet', roles: ['data'] } } }, `${HOST}/gazetteer/x/collection.json`, false), [])
})

test('the files of a public collection: data assets with format and size; a query template is text, not a link', () => {
  const files = filesOf({ assets: {
    places: { href: './places.parquet', type: 'application/vnd.apache.parquet', 'file:size': 5300000, roles: ['data'] },
    thumb: { href: './t.png', type: 'image/png', roles: ['thumbnail'] },
    grid: { href: 'https://erddap.example.org/griddap/x.parquet?{variable}', type: 'application/vnd.apache.parquet', roles: ['data'] },
  } }, `${HOST}/gazetteer/x/collection.json`, true)
  assert.deepEqual(files.map(f => [f.key, f.format, f.size, f.href, f.template]), [
    ['places', 'Parquet', '5.3 MB', `${HOST}/gazetteer/x/places.parquet`, null],
    ['grid', 'Parquet', null, null, 'https://erddap.example.org/griddap/x.parquet?{variable}'],
  ])
  assert.equal(formatBytes(999), '999 B')
  assert.equal(formatBytes(11620162), '11.6 MB')
  assert.equal(formatBytes(undefined), null)
})

test('hosting: on the storage host, linked to other hosts, or hosted when nothing points elsewhere', () => {
  const base = `${HOST}/gazetteer/x/collection.json`
  assert.equal(hostingOf([{ href: `${HOST}/gazetteer/x/places.parquet` }], {}, base, HOST).hosting, 'hosted')
  assert.deepEqual(hostingOf([{ template: 'https://erddap.example.org/x?{v}' }], {}, base, HOST), { hosting: 'linked', served_by: ['erddap.example.org'] })
  assert.deepEqual(hostingOf([], { links: [{ rel: 'xyz', href: 'https://tiles.example.org/{z}/{x}/{y}.png' }] }, base, HOST), { hosting: 'linked', served_by: ['tiles.example.org'] })
  assert.equal(hostingOf([], { links: [{ rel: 'item', href: './items/a.json' }] }, base, HOST).hosting, 'hosted')
  assert.equal(hostingOf([], {}, base, HOST).hosting, 'hosted')
})

// ---- providers, contacts, words ------------------------------------------------------------------------------------

test('providers: junk names dropped; the one-line provider is the first producer that is not Ocean Metrics', () => {
  const p = cleanProviders([{ name: 'NA', roles: ['producer'] }, { name: 'Ocean Metrics LLC', roles: ['producer', 'host'] }, { name: 'AquaMaps', roles: ['licensor'] }, { name: 'WoRMS', roles: ['producer'] }])
  assert.deepEqual(p.map(x => x.name), ['Ocean Metrics LLC', 'AquaMaps', 'WoRMS'])
  assert.equal(primaryProvider(p), 'WoRMS')
  assert.equal(primaryProvider(cleanProviders([{ name: 'Ocean Metrics LLC', roles: ['host'] }])), 'Ocean Metrics LLC')
  assert.equal(primaryProvider([]), null)
})

test('contacts keep name, organisation and roles, never an email or a phone', () => {
  const c = cleanContacts([{ name: 'A. Person', emails: [{ value: 'someone@example.org' }], phones: [{ value: '+1 555 0100' }], roles: ['pointOfContact'] }, { emails: [{ value: 'x@example.org' }] }])
  assert.deepEqual(c, [{ name: 'A. Person', organization: null, roles: ['pointOfContact'] }])
})

test('no email address anywhere in a built catalog', async () => {
  const cat = await buildCatalog(dirReader(FIX), { host: HOST })
  assert.doesNotMatch(JSON.stringify(cat), ADDRESS)
})

test('oneLine: the first sentence, not cut at U.S. or et al.', () => {
  assert.equal(oneLine('Anchorage areas in U.S. waters, from USCG. More.'), 'Anchorage areas in U.S. waters, from USCG.')
  assert.equal(oneLine('Short. A longer second sentence follows.'), 'Short. A longer second sentence follows.')
  assert.equal(oneLine('Built on Kaschner et al. (2019) models of species range. Next.'), 'Built on Kaschner et al. (2019) models of species range.')
  assert.equal(oneLine(''), '')
  assert.equal(oneLine('x'.repeat(300)).length, 200)
})

// ---- family, app, Dashboards link -------------------------------------------------------------------------------------

test('family of a collection by its place in the store', () => {
  assert.equal(familyOf({ path: 'gazetteer/noaa_sanctuaries' }), 'places')
  assert.equal(familyOf({ path: 'gazetteer/erddap/x', doc: { 'erddap:protocol': 'griddap' } }), 'grid')
  assert.equal(familyOf({ path: 'gazetteer/erddap/x', doc: { 'erddap:protocol': 'tabledap' } }), 'table')
  assert.equal(familyOf({ path: 'gazetteer/stats' }), 'statistics')
  assert.equal(familyOf({ path: 'gazetteer/climatology' }), 'raster')
  assert.equal(familyOf({ path: 'obis-h3', doc: { 'h3:resolutions': [1] } }), 'hex')
  assert.equal(familyOf({ path: 'atlas/aquamaps_eov', doc: {} }), 'species')
  assert.equal(familyOf({ path: 'indicators/sources/x', source: true }), 'source')
})

test('the app that opens a collection', () => {
  assert.equal(appOf({ family: 'places', path: 'gazetteer/noaa_sanctuaries', id: 'noaa_sanctuaries' }).href, 'https://oceanmetrics.io/places/l/noaa_sanctuaries')
  assert.deepEqual(appOf({ family: 'grid', path: 'gazetteer/erddap/jplmursst41mday', id: 'erddap/jplmursst41mday' }),
    { label: 'Dashboards', href: 'https://oceanmetrics.io/dashboards/#view=map&layer=grid:jplmursst41mday' })
  assert.equal(appOf({ family: 'species', path: 'atlas/aquamaps_eov', id: 'aquamaps_eov' }).href, 'https://oceanmetrics.io/atlas/?c=aquamaps_eov')
  assert.equal(appOf({ family: 'species', path: 'example/stac/v7/bl', id: 'bl', linked: true }).href, 'https://oceanmetrics.io/atlas/')
  assert.equal(appOf({ family: 'source', path: 'indicators/sources/x', id: 'x' }), null)
})

test('the Dashboards link selects whole series as series:<id> and the rest by id', () => {
  const ind = [{ id: 'a1', series: 'a' }, { id: 'a2', series: 'a' }, { id: 'b1', series: 'b' }, { id: 'b2', series: 'b' }]
  assert.equal(reportsHref(['a1', 'a2', 'b1'], ind), 'https://oceanmetrics.io/dashboards/#ii=series:a,b1')
  assert.equal(reportsHref([], ind), null)
})

// ---- the whole build ----------------------------------------------------------------------------------------------

test('a build over the fixture tree: rows, families, missing fields, JSON-LD', async () => {
  const cat = await buildCatalog(dirReader(FIX), { host: HOST, now: new Date('2026-12-20T00:00:00Z') })
  // grouped by family, then by title
  assert.deepEqual(cat.rows.map(r => `${r.family} ${r.path}`), [
    'places gazetteer/mr_eez', 'places gazetteer/noaa_sanctuaries', 'grid gazetteer/erddap/sst_grid', 'hex obis-h3',
    'species example/stac/v7/thing', 'species atlas/species_a',
    'source indicators/sources/held_source', 'source indicators/sources/bgc_hindcast',
  ])
  assert.deepEqual(cat.families.map(f => [f.id, f.count]), [['places', 2], ['grid', 1], ['hex', 1], ['species', 2], ['source', 2]])

  const grid = cat.rows.find(r => r.path === 'gazetteer/erddap/sst_grid')
  assert.equal(grid.doi, 'https://doi.org/10.5067/GHGMR-4FJ04', 'the manifest states the DOI the STAC does not')
  assert.equal(grid.counts.indicators, 1)
  assert.equal(grid.time_step, 'monthly')
  assert.deepEqual(grid.variables, [{ name: 'sst', unit: 'degree_C', description: 'Sea surface temperature' }])
  assert.equal(grid.hosting, 'linked')

  const s = cat.rows.find(r => r.path === 'gazetteer/noaa_sanctuaries')
  assert.equal(s.citation, 'NOAA ONMS. Sanctuaries, v2.0.0. Ocean Metrics gazetteer, 2026.', 'layers.json states the citation')
  assert.equal(s.summary, 'The 18 sites of the U.S. National Marine Sanctuary System.')
  assert.equal(s.counts.places, 18)
  assert.deepEqual(s.missing, ['doi', 'keywords', 'time'])
  assert.equal(s.jsonld['@type'], 'Dataset')
  assert.equal(s.jsonld.url, 'https://oceanmetrics.io/data/gazetteer/noaa_sanctuaries/')
  assert.equal(s.jsonld.license, 'https://www.copyright.gov/title17/92chap1.html#105')
  assert.deepEqual(s.jsonld.distribution.map(d => d.encodingFormat), ['Parquet', 'PMTiles'])

  const sp = cat.rows.find(r => r.path === 'atlas/species_a')
  assert.equal(sp.doi, 'https://doi.org/10.1234/abc.5')
  assert.equal(sp.license.cls, 'nc')
  assert.deepEqual(sp.variables, [{ name: 'value', unit: 'score', description: 'mixed' }])

  const linked = cat.rows.find(r => r.path === 'example/stac/v7/thing')
  assert.equal(linked.linked_only, true)
  assert.equal(linked.title, 'Linked thing')
  assert.ok(linked.missing.includes('license') && linked.missing.includes('citation'))

  const src = cat.rows.find(r => r.path === 'indicators/sources/bgc_hindcast')
  assert.equal(src.id, 'BGC_HINDCAST')
  assert.deepEqual(src.providers.map(p => p.name), ['Copernicus Marine Service'], 'the provider named NA is dropped and the duplicate is one')
  assert.deepEqual(src.extent, { bbox: null, start: '1993-01-01', end: '2026-08-01' })
  assert.equal(src.indicators_href, 'https://oceanmetrics.io/dashboards/#ii=series:bgc')
  assert.equal(src.stac, null)
  assert.equal(src.described_in, `${HOST}/indicators/indicators.json`)
})

test('missingOf names exactly the absent wanted fields', () => {
  const full = { description: 'd', providers: [{}], license: { id: 'x' }, citation: 'c', doi: 'd', keywords: ['k'], extent: { bbox: [0, 0, 1, 1], start: '2000-01-01' }, variables: [{}], updated: 'u', version: 'v' }
  assert.deepEqual(missingOf(full), [])
  assert.deepEqual(missingOf({ ...full, keywords: [], extent: { bbox: null, start: null, end: null } }), ['keywords', 'bbox', 'time'])
})

test('JSON-LD without files, licence or extent leaves those keys out', () => {
  const row = rowFromLink({ href: 'https://file.example.org/stac/v7/x/collection.json', title: 'X', host: HOST })
  const ld = jsonLd(row, 'https://oceanmetrics.io/data/example/stac/v7/x/')
  assert.deepEqual(Object.keys(ld).sort(), ['@context', '@type', 'description', 'identifier', 'includedInDataCatalog', 'isAccessibleForFree', 'name', 'url'])
})

test('main writes one row per line, and keeps the last good file when the host fails', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-'))
  try {
    const out = join(dir, 'catalog.json')
    assert.equal(await main(['--src', FIX, '--out', out]), 0)
    const text = readFileSync(out, 'utf8')
    const cat = JSON.parse(text)
    assert.equal(cat.count, 8)
    assert.equal(text.split('\n').filter(l => l.startsWith('  {"path":')).length, 8, 'one row per line')
    assert.equal(serialize(cat), text)
    assert.equal(await main(['--src', join(dir, 'nowhere'), '--out', out]), 0)
    assert.equal(readFileSync(out, 'utf8'), text, 'the last good file stays')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a row from a collection: relative files resolve against the collection, contacts lose their emails', async () => {
  const doc = JSON.parse(readFileSync(join(FIX, 'atlas/species_a/collection.json'), 'utf8'))
  const row = rowFromCollection({ doc, href: `${HOST}/atlas/species_a/collection.json`, host: HOST })
  assert.deepEqual(row.files.map(f => [f.href, f.format, f.size]), [[`${HOST}/atlas/species_a/score.tif`, 'GeoTIFF (COG)', '7.1 MB']])
  assert.deepEqual(row.contacts, [{ name: 'A. Person', organization: null, roles: ['pointOfContact'] }])
  assert.equal(row.hosting, 'hosted')
})
