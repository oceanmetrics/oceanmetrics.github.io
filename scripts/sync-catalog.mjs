#!/usr/bin/env node
// the collections catalog behind /data/: one normalised row per collection that Ocean Metrics publishes, read from the
// published catalogs on the storage host at build time and written to data/catalog.json. Hugo turns each row into a page
// (content/data/_content.gotmpl, layouts/data/) and the list at /data/.
//
//   node scripts/sync-catalog.mjs [--out data/catalog.json] [--src <dir>]
//
// what it reads, by GET, from the storage host (OM_STORAGE through @oceanmetrics/catalog/storage, the rule counts.mjs uses;
// a setting that names the retired S3 bucket is refused):
//   gazetteer/catalog.json and each child collection        (places, ERDDAP grids, statistics, Then vs Now rasters)
//   gazetteer/index/layers.json                              (the places manifest: citation, version, counts, access)
//   atlas/catalog.json and each child collection on the host (species and biodiversity layers)
//   obis-h3/collection.json                                  (also a child of the Atlas: one row, by canonical address)
//   indicators/indicators.json                               (the datasets the indicators are computed from; those with
//                                                             no STAC of their own get a row from the manifest alone)
// a child on another host (the MarineSensitivity collections the Atlas links) is never fetched: its row says what the
// link says and is marked linked, not hosted. a child marked restricted or unlisted (on its link, in layers.json, or in a
// restricted prefix) is never fetched and never listed.
//
// data/catalog.json is committed, like data/counts.json: deploy.yml runs this before hugo, and if the host does not
// answer the committed file (the last good catalog) stays and the build goes on with a warning. --src reads the same keys
// from a local folder (the tests' fixtures). the pure functions are exported for scripts/catalog.test.mjs.

import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { storageUrl, STORAGE_ENV } from '@oceanmetrics/catalog/storage'
import { countsHost, dirReader, hostReader } from './counts.mjs'

// ---- constants ----------------------------------------------------------------------------------------------------

/** the store keys read first; the children are found from these */
export const KEYS = {
  gazetteer:  'gazetteer/catalog.json',
  layers:     'gazetteer/index/layers.json',
  atlas:      'atlas/catalog.json',
  obis:       'obis-h3/collection.json',
  indicators: 'indicators/indicators.json',
}

/** the families, in the order the list shows them */
export const FAMILIES = [
  { id: 'places',     label: 'Places',                   what: 'Boundaries of sanctuaries, EEZs, lease areas and other places, one polygon per place.' },
  { id: 'grid',       label: 'Gridded layers',           what: 'Satellite and model grids, served by ERDDAP and read a slice at a time.' },
  { id: 'statistics', label: 'Place statistics',         what: 'Statistics of the grids over the places, computed ahead and stored as Parquet.' },
  { id: 'raster',     label: 'Rasters',                  what: 'Cloud-optimized GeoTIFFs: daily sea surface temperature around the sanctuaries and its climatologies.' },
  { id: 'table',      label: 'Observation tables',       what: 'Tables of observations, served by ERDDAP.' },
  { id: 'hex',        label: 'Hexagon layers (H3)',      what: 'Indicators on the H3 hexagon grid.' },
  { id: 'species',    label: 'Species and biodiversity', what: 'Species distributions and biodiversity layers drawn by the Atlas.' },
  { id: 'source',     label: 'Indicator sources',        what: 'Datasets the indicators in Reports are computed from. The indicators manifest describes them; they have no STAC collection of their own yet.' },
]

/** the apps that draw a collection, and their addresses (absolute: they are other apps, deployed apart from this site) */
export const APPS = {
  places:  { label: 'Places',  base: 'https://oceanmetrics.io/places/' },
  reports: { label: 'Reports', base: 'https://oceanmetrics.io/indicators/' },
  atlas:   { label: 'Atlas',   base: 'https://oceanmetrics.io/atlas/' },
  erddapPlaces: { label: 'erddap-places', base: 'https://oceanmetrics.io/erddap-places/' },
}

/**
 * collections that are another name for a collection with a page of their own: they get no page, and the page of the
 * one they stand for names them. the gazetteer does not yet write a `successor-version` link on the legacy `places`
 * collection (NMS: ids), so this table says it; its own description and noaa_sanctuaries' say they are the same 18 sites.
 * a `successor-version` or `latest-version` link in a document is read the same way (aliasTarget).
 */
export const ALIASES = {
  'gazetteer/places': { of: 'gazetteer/noaa_sanctuaries', note: 'The legacy collection of the same 18 sites, with ids NMS:<code>. NMS:<code> and ONMS:<code> name the same place.' },
}

/** the fields a collection page wants; a row lists those its source does not state in `missing` */
export const WANTED = ['description', 'providers', 'license', 'citation', 'doi', 'keywords', 'bbox', 'time', 'variables', 'updated', 'version']

const HIDDEN_ACCESS = new Set(['restricted', 'unlisted', 'private'])
const RESTRICTED_PATH = /(^|\/)atlas-restricted\//
const OM_NAME = /^ocean ?metrics( llc)?$/i

// ---- small rules --------------------------------------------------------------------------------------------------

const str = v => (typeof v === 'string' ? v.trim() : '')
const uniq = a => [...new Set(a)]

/** a DOI in any of its written forms (`10.x/y`, `doi:10.x/y`, a doi.org or dx.doi.org url) -> `https://doi.org/10.x/y`; else null */
export function doiUrl(v) {
  const s = str(v).replace(/^doi:\s*/i, '')
  const m = s.match(/^(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i)
  return m ? `https://doi.org/${m[1].replace(/[.,;]+$/, '')}` : null
}

const KNOWN_LICENSES = {
  'CC-BY-4.0':    { label: 'CC BY 4.0', cls: 'open' },
  'CC-BY-3.0':    { label: 'CC BY 3.0', cls: 'open' },
  'CC-BY-SA-4.0': { label: 'CC BY-SA 4.0', cls: 'open' },
  'CC0-1.0':      { label: 'CC0 1.0 (no rights reserved)', cls: 'open' },
  'CC-PDDC':      { label: 'Public domain', cls: 'open' },
  'ODBL-1.0':     { label: 'ODbL 1.0', cls: 'open' },
  'CC-BY-NC-3.0': { label: 'CC BY-NC 3.0 (non-commercial)', cls: 'nc' },
  'CC-BY-NC-4.0': { label: 'CC BY-NC 4.0 (non-commercial)', cls: 'nc' },
  'CC-BY-NC-SA-4.0': { label: 'CC BY-NC-SA 4.0 (non-commercial)', cls: 'nc' },
}
/** the licence classes of the facet */
export const LICENSE_CLASSES = { open: 'Open', nc: 'Non-commercial', other: 'Other or not stated' }

/** an SPDX-style id -> its page; null for `other`, `various`, `proprietary` or anything that is not a plain id */
export const spdxUrl = id => (/^[A-Za-z0-9.+-]+$/.test(id) && !/^(other|various|proprietary)$/i.test(id) ? `https://spdx.org/licenses/${id}.html` : null)

/**
 * the licence as a page shows it: the id as stated, a label, its class (open, nc, other) and a link: the document's own
 * `license` link, else the manifest's `license_url`, else the SPDX page of a plain id
 */
export function licenseOf(id, { link = null, url = null } = {}) {
  const raw = str(id)
  if (!raw) return { id: null, label: null, cls: 'other', url: link ?? url ?? null }
  const known = KNOWN_LICENSES[raw.toUpperCase()]
  const nc = /-NC(-|$)/i.test(raw)
  const label = known?.label ?? (/^other$/i.test(raw) ? 'Other terms (see the licence link)' : /^various$/i.test(raw) ? 'Various (set per record)' : raw)
  const cls = known?.cls ?? (nc ? 'nc' : /^(CC-BY|CC0|ODC-BY|PDDL)/i.test(raw) ? 'open' : 'other')
  return { id: raw, label, cls, url: link ?? url ?? spdxUrl(raw) }
}

/** `11620162` -> `11.6 MB` (decimal units); null for no size */
export function formatBytes(n) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return null
  if (n < 1000) return `${Math.round(n)} B`
  const units = ['kB', 'MB', 'GB', 'TB']
  let v = n, i = -1
  do { v /= 1000; i++ } while (v >= 999.95 && i < units.length - 1)
  return `${v.toFixed(1)} ${units[i]}`
}

/** a media type -> the format word a reader knows */
export function formatOf(type, href = '') {
  const t = str(type).toLowerCase()
  if (t.includes('geotiff') || /\.tiff?$/i.test(href)) return t.includes('cloud-optimized') ? 'GeoTIFF (COG)' : 'GeoTIFF'
  if (t.includes('parquet') || /\.parquet$/i.test(href)) return 'Parquet'
  if (t.includes('pmtiles') || /\.pmtiles$/i.test(href)) return 'PMTiles'
  if (t.includes('mapbox.style')) return 'Map style (JSON)'
  if (t.includes('json')) return 'JSON'
  if (t.includes('csv')) return 'CSV'
  if (t.includes('markdown')) return 'Markdown'
  if (t.startsWith('image/')) return t.slice(6).toUpperCase()
  return t || null
}

/** the first sentence of a description (two when the first is short), cut to one line. a full stop ends a sentence
 *  only before a space and a capital, and not after a one-letter abbreviation (`U.S.`) or `e.g.`, `i.e.`, `et al.`, `etc.` */
export function oneLine(text, max = 200) {
  const flat = str(text).replace(/\s+/g, ' ')
  if (!flat) return ''
  const ends = []
  for (const m of flat.matchAll(/[.!?](?=\s+["'(\[A-Z0-9]|$)/g)) {
    const before = flat.slice(0, m.index + 1)
    if (m[0] === '.' && /(?:^|[\s.(])(?:[A-Za-z]|e\.g|i\.e|al|etc|vs|approx|ca|cf|no|Fig)\.$/.test(before)) continue
    ends.push(m.index + 1)
  }
  const first = ends[0] ?? flat.length
  let s = flat.slice(0, first)
  if (s.length < 40 && ends[1]) s = flat.slice(0, ends[1])
  s = s.trim()
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s
}

/** a provider list without emails or junk names (`NA`), each { name, roles, url } */
export function cleanProviders(list) {
  return (Array.isArray(list) ? list : []).map(p => ({
    name: str(p?.name), roles: (p?.roles ?? []).map(str).filter(Boolean), url: str(p?.url) || null,
  })).filter(p => p.name && !/^(na|n\/a|null|none|unknown)$/i.test(p.name))
}

/** the provider a one-line summary names: the first producer, else licensor, else the first; Ocean Metrics only when it is the only one */
export function primaryProvider(providers) {
  const others = providers.filter(p => !OM_NAME.test(p.name))
  const pool = others.length ? others : providers
  return (pool.find(p => p.roles.includes('producer')) ?? pool.find(p => p.roles.includes('licensor')) ?? pool[0])?.name ?? null
}

/** contacts as a page may show them: name, organisation and roles; never an email, phone or address */
export const cleanContacts = list => (Array.isArray(list) ? list : []).map(c => ({
  name: str(c?.name) || null, organization: str(c?.organization) || null, roles: (c?.roles ?? []).map(str).filter(Boolean),
})).filter(c => c.name || c.organization)

/** is this collection hidden (restricted or unlisted)? from a link, a document or a layers.json row, before or after reading */
export function isHidden(...metas) {
  for (const m of metas) {
    if (!m) continue
    for (const k of ['access', 'gazetteer:access', 'atlas:access', 'om:access']) if (HIDDEN_ACCESS.has(str(m[k]).toLowerCase())) return true
    if (m.unlisted === true || m['om:unlisted'] === true) return true
    if (typeof m.href === 'string' && RESTRICTED_PATH.test(m.href)) return true
  }
  return false
}

/** are files offered? false when any source says `download: false` (layers.json, the manifest, `gazetteer:download`, `om:download`) */
export const filesOffered = (...metas) => !metas.some(m => m && (m.download === false || m['gazetteer:download'] === false || m['om:download'] === false))

/** resolve an href against the document it is in */
export function resolveHref(href, base) {
  try { return new URL(href, base).href } catch { return null }
}

/** the page path of a canonical STAC address: the store path without `collection.json`, lower-cased (Hugo lowercases paths);
 *  a collection on another host is filed under that host's name (`marinesensitivity/stac/v7/bl`) */
export function pagePath(href, host) {
  const u = new URL(href)
  let p = u.pathname.replace(/^\/+/, '').replace(/\/collection\.json$/, '').replace(/\.json$/, '')
  if (u.origin !== new URL(host).origin) {
    const labels = u.hostname.split('.')
    p = `${labels.length >= 2 ? labels[labels.length - 2] : u.hostname}/${p}`
  }
  return p.toLowerCase()
}

/** the store key of an href on the storage host, else null (another host is never fetched) */
export function storeKey(href, host) {
  try {
    const u = new URL(href), h = new URL(host)
    return u.origin === h.origin ? decodeURIComponent(u.pathname.replace(/^\/+/, '')) : null
  } catch { return null }
}

/** the family of a collection */
export function familyOf({ path, doc, source = false }) {
  if (source) return 'source'
  if (path.startsWith('gazetteer/erddap/')) return doc?.['erddap:protocol'] === 'tabledap' ? 'table' : 'grid'
  if (/^gazetteer\/(stats|series)$/.test(path)) return 'statistics'
  if (/^gazetteer\/(rasters|climatology)$/.test(path)) return 'raster'
  if (path.startsWith('gazetteer/')) return 'places'
  if (doc?.['h3:resolutions'] || (doc?.stac_extensions ?? []).some(e => /\/schemas\/h3\//.test(e))) return 'hex'
  return 'species'
}

/** the collection this one stands for, from a `successor-version` / `latest-version` link or the ALIASES table; null if none */
export function aliasTarget(path, doc, base, host, aliases = ALIASES) {
  const link = (doc?.links ?? []).find(l => l?.rel === 'successor-version' || l?.rel === 'latest-version')
  if (link) {
    const href = resolveHref(link.href, base)
    if (href) return { of: pagePath(href, host), note: str(link.title) || null }
  }
  return aliases[path] ?? null
}

/** the app that draws a collection and its link */
export function appOf({ family, path, id, linked = false, indicatorsHref = null }) {
  const dir = path.split('/').pop()
  if (family === 'places') return { label: APPS.places.label, href: `${APPS.places.base}l/${encodeURIComponent(id)}` }
  if (family === 'grid') return { label: APPS.reports.label, href: `${APPS.reports.base}#view=map&layer=grid:${dir}` }
  if (family === 'raster' || path === 'gazetteer/series') return { label: `${APPS.erddapPlaces.label} (Then vs Now)`, href: `${APPS.erddapPlaces.base}?noredirect=1#lens=then-now` }
  if (family === 'statistics' || family === 'table') return { label: APPS.erddapPlaces.label, href: `${APPS.erddapPlaces.base}?noredirect=1${family === 'table' ? `#dataset=erddap/${dir}` : ''}` }
  if (family === 'source') return indicatorsHref ? { label: APPS.reports.label, href: indicatorsHref } : null
  if (linked) return { label: APPS.atlas.label, href: APPS.atlas.base }
  return { label: APPS.atlas.label, href: `${APPS.atlas.base}?c=${encodeURIComponent(id)}` }
}

/**
 * the Reports link that selects a set of indicators: whole series as `series:<id>`, the rest by id
 * (`indicators` is the manifest's list; `ids` the ones to select)
 */
export function reportsHref(ids, indicators) {
  if (!ids.length) return null
  const want = new Set(ids)
  const bySeries = new Map()
  for (const i of indicators) if (i.series) bySeries.set(i.series, [...(bySeries.get(i.series) ?? []), i.id])
  const parts = [], covered = new Set()
  for (const [s, members] of bySeries) if (members.every(m => want.has(m))) { parts.push(`series:${s}`); members.forEach(m => covered.add(m)) }
  for (const id of ids) if (!covered.has(id)) parts.push(id)
  return `${APPS.reports.base}#ii=${parts.join(',')}`
}

const STEP_WORDS = { P1D: 'daily', P8D: '8-day', P1M: 'monthly', P1Y: 'yearly', P7D: 'weekly' }

/** the variables a document states: datacube variables, else table columns, else the model's value unit */
export function variablesOf(doc) {
  const cube = doc?.['cube:variables']
  if (cube && typeof cube === 'object') {
    return Object.entries(cube).map(([name, v]) => ({ name, unit: str(v?.unit) || null, description: str(v?.description) || null }))
  }
  if (Array.isArray(doc?.['table:columns'])) {
    return doc['table:columns'].map(c => ({ name: str(c?.name), unit: str(c?.unit) || null, description: str(c?.description) || null, type: str(c?.type) || null })).filter(c => c.name)
  }
  if (doc?.['sdm:value_unit']) return [{ name: 'value', unit: str(doc['sdm:value_unit']), description: str(doc['sdm:response_type']) || null }]
  return []
}

/**
 * the files a page may list: data assets (and Parquet tables of metadata, such as a registry) on any host, never when
 * files are not offered; a query template is kept as text, not as a link
 */
export function filesOf(doc, base, offered) {
  if (!offered) return []
  const out = []
  for (const [key, a] of Object.entries(doc?.assets ?? {})) {
    const roles = a?.roles ?? []
    const isData = roles.some(r => ['data', 'reference', 'visual'].includes(r)) || ['places', 'places-tiles'].includes(key) ||
      (roles.includes('metadata') && formatOf(a?.type, a?.href) === 'Parquet')
    if (!isData || !a?.href) continue
    const template = /[{}]/.test(a.href)
    out.push({
      key, title: str(a.title) || key, format: formatOf(a.type, a.href), size: formatBytes(a['file:size']),
      href: template ? null : resolveHref(a.href, base), template: template ? a.href : null,
    })
  }
  return out
}

/**
 * where the data lives: `hosted` when a data file or an Item is on the storage host; `linked` when the data (files or map
 * tiles) are served only by other hosts, named in `served_by`; `hosted` again when the document names no data elsewhere
 */
export function hostingOf(files, doc, base, host) {
  const h = new URL(host).host
  const hostOf = x => { try { return new URL(x).host } catch { return null } }
  const hrefs = files.map(f => f.href ?? f.template).filter(Boolean).map(x => resolveHref(x.replace(/\{[^}]*\}/g, 'x'), base)).filter(Boolean)
  const items = (doc?.links ?? []).filter(l => l?.rel === 'item').map(l => resolveHref(l.href, base)).filter(Boolean)
  if ([...hrefs, ...items].some(x => hostOf(x) === h)) return { hosting: 'hosted', served_by: [] }
  const tiles = (doc?.links ?? []).filter(l => ['xyz', 'wms', 'wmts', 'pmtiles'].includes(l?.rel)).map(l => resolveHref(l.href, base))
  const hosts = uniq([...hrefs, ...tiles].map(hostOf).filter(Boolean)).filter(x => x !== h)
  return hosts.length ? { hosting: 'linked', served_by: hosts } : { hosting: 'hosted', served_by: [] }
}

/** the wanted fields a row does not state */
export function missingOf(row) {
  const has = {
    description: !!row.description, providers: row.providers.length > 0, license: !!row.license?.id, citation: !!row.citation,
    doi: !!row.doi, keywords: row.keywords.length > 0, bbox: !!row.extent?.bbox, time: !!(row.extent?.start || row.extent?.end),
    variables: row.variables.length > 0, updated: !!row.updated, version: !!row.version,
  }
  return WANTED.filter(k => !has[k])
}

/** schema.org Dataset for the page's head, from the row */
export function jsonLd(row, pageUrl) {
  const org = p => ({ '@type': 'Organization', name: p.name, ...(p.url ? { url: p.url } : {}) })
  const creators = row.providers.filter(p => p.roles.includes('producer') || p.roles.includes('licensor'))
  const ld = {
    '@context': 'https://schema.org/', '@type': 'Dataset', name: row.title, description: row.description || row.summary || row.title, url: pageUrl,
    ...(row.stac || row.doi ? { identifier: [row.doi, row.stac].filter(Boolean) } : {}),
    ...(row.license?.url ? { license: row.license.url } : row.license?.id ? { license: row.license.id } : {}),
    ...(creators.length ? { creator: creators.map(org) } : {}),
    ...(row.providers.some(p => p.roles.includes('host')) ? { publisher: row.providers.filter(p => p.roles.includes('host')).map(org) } : {}),
    ...(row.keywords.length ? { keywords: row.keywords } : {}),
    ...(row.citation ? { citation: row.citation } : {}),
    ...(row.version ? { version: row.version } : {}),
    ...(row.updated ? { dateModified: row.updated } : {}),
    ...(row.extent?.start || row.extent?.end ? { temporalCoverage: `${row.extent.start ?? '..'}/${row.extent.end ?? '..'}` } : {}),
    ...(row.extent?.bbox ? { spatialCoverage: { '@type': 'Place', geo: { '@type': 'GeoShape', box: `${row.extent.bbox[1]} ${row.extent.bbox[0]} ${row.extent.bbox[3]} ${row.extent.bbox[2]}` } } } : {}),
    ...(row.variables.length ? { variableMeasured: row.variables.slice(0, 40).map(v => v.unit ? { '@type': 'PropertyValue', name: v.name, unitText: v.unit } : v.name) } : {}),
    ...(row.files.some(f => f.href) ? { distribution: row.files.filter(f => f.href).map(f => ({ '@type': 'DataDownload', contentUrl: f.href, ...(f.format ? { encodingFormat: f.format } : {}) })) } : {}),
    isAccessibleForFree: true,
    includedInDataCatalog: { '@type': 'DataCatalog', name: 'Ocean Metrics data', url: 'https://oceanmetrics.io/data/' },
  }
  return ld
}

const day = s => (str(s) ? str(s).slice(0, 10) : null)

// ---- one row from a STAC collection -----------------------------------------------------------------------------------

/**
 * a row from a collection document. `href` is its canonical address, `layer` its layers.json row (places), `uses` the
 * manifest indicators that name it as their dataset, `host` the storage host
 */
export function rowFromCollection({ doc, href, host, layer = null, uses = [], indicators = [], linkTitle = null }) {
  const path = pagePath(href, host)
  const family = familyOf({ path, doc })
  const offered = filesOffered(doc, layer)
  const providers = cleanProviders(doc.providers)
  const licenseLink = (doc.links ?? []).find(l => l?.rel === 'license')
  const ext = doc.extent ?? {}
  const bbox = Array.isArray(ext.spatial?.bbox?.[0]) ? ext.spatial.bbox[0] : (Array.isArray(layer?.bbox) ? layer.bbox : null)
  const [start, end] = ext.temporal?.interval?.[0] ?? [null, null]
  const citation = str(doc['sci:citation']) || str(layer?.citation) || str(doc.citation) || null
  const references = []
  if (str(doc.citation) && str(doc.citation) !== citation) references.push({ citation: str(doc.citation), doi: null })
  for (const p of doc['sci:publications'] ?? []) if (str(p?.citation)) references.push({ citation: str(p.citation), doi: doiUrl(p.doi) })
  const citeAs = (doc.links ?? []).find(l => l?.rel === 'cite-as')
  // the document's own DOI first; else the one the indicators manifest states for this collection
  const doi = doiUrl(doc['sci:doi']) ?? doiUrl(citeAs?.href) ?? doiUrl(layer?.raster?.link) ?? doiUrl(doc['gazetteer:raster']?.link) ??
    uses.map(u => doiUrl(u.dataset?.doi)).find(Boolean) ?? null
  const files = filesOf(doc, href, offered)
  const items = (doc.links ?? []).filter(l => l?.rel === 'item').length
  const step = doc['cube:dimensions']?.time?.step
  const id = str(doc.id) || path.split('/').pop()
  const slug = layer?.slug ?? path.split('/').pop()
  const indicatorsHref = reportsHref(uses.map(u => u.id), indicators)
  const row = {
    path, id: slug, stac_id: id,
    title: str(doc.title) || str(layer?.title) || str(linkTitle) || id,
    summary: oneLine(doc.description),
    description: str(doc.description) || null,
    family,
    providers, provider: primaryProvider(providers),
    contacts: cleanContacts(doc.contacts),
    license: licenseOf(doc.license ?? layer?.license, { link: licenseLink ? resolveHref(licenseLink.href, href) : null, url: str(layer?.license_url) || null }),
    citation, doi, references,
    keywords: uniq((doc.keywords ?? []).map(str).filter(Boolean)),
    extent: { bbox: bbox && bbox.length >= 4 ? bbox.slice(0, 4).map(Number) : null, start: day(start), end: day(end) },
    variables: variablesOf(doc),
    time_step: STEP_WORDS[step] ?? (str(step) || null),
    cadence: str(doc['om:cadence']) || str(doc['gazetteer:cadence']) || null,
    updated: day(doc.updated) ?? day(layer?.updated),
    version: str(doc.version) || str(layer?.version) || null,
    deprecated: doc.deprecated === true,
    terms_note: str(doc['atlas:note']) || null,
    status: doc['gazetteer:status'] ? { value: str(doc['gazetteer:status'].value), date: day(doc['gazetteer:status'].date), source: str(doc['gazetteer:status'].source) || null } : null,
    counts: {
      places: family === 'places' ? (layer?.n ?? doc['geoparquet:feature_count'] ?? doc['table:row_count'] ?? null) : null,
      rows: family !== 'places' && Number.isFinite(doc['table:row_count']) ? doc['table:row_count'] : null,
      items: items || null,
      models: doc['atlas:registry_stats']?.n_models ?? null,
      indicators: uses.length || null,
    },
    stac: href,
    described_in: null,
    download: offered,
    files,
    source_links: (doc.links ?? []).filter(l => ['via', 'about', 'describedby'].includes(l?.rel) && /^https?:/.test(resolveHref(l.href, href) ?? ''))
      .map(l => ({ rel: l.rel, title: str(l.title) || null, href: resolveHref(l.href, href) }))
      .filter((l, i, a) => a.findIndex(x => x.href === l.href) === i),
    indicators_href: indicatorsHref,
    aliases: [],
  }
  Object.assign(row, hostingOf(files, doc, href, host))
  row.app = appOf({ family, path, id: family === 'places' ? slug : id, indicatorsHref })
  return row
}

/** a row for a collection on another host that is linked and never fetched: what the link says, the rest not stated */
export function rowFromLink({ href, title, host, family = 'species' }) {
  const path = pagePath(href, host)
  const row = {
    path, id: path.split('/').pop(), stac_id: null, title: str(title) || path.split('/').pop(), summary: '', description: null, family,
    providers: [], provider: null, contacts: [], license: licenseOf(null), citation: null, doi: null, references: [], keywords: [],
    extent: { bbox: null, start: null, end: null }, variables: [], time_step: null, cadence: null, updated: null, version: null,
    deprecated: false, status: null, counts: { places: null, rows: null, items: null, models: null, indicators: null },
    stac: href, described_in: null, download: true, files: [], source_links: [], indicators_href: null, aliases: [],
    hosting: 'linked', served_by: [new URL(href).host], linked_only: true,
  }
  row.app = appOf({ family, path, id: row.id, linked: true })
  return row
}

/** a row for a dataset the indicators manifest describes and no STAC does (`ind` are the indicators that use it) */
export function rowFromManifestDataset({ dataset, ind, indicators, host, manifestHref }) {
  const id = str(dataset.id)
  const path = `indicators/sources/${id}`.toLowerCase()
  const providers = cleanProviders(dataset.providers)
  const offered = filesOffered(dataset)
  const ranges = ind.map(i => i.time_range).filter(r => Array.isArray(r) && r.length === 2)
  const start = ranges.length ? ranges.map(r => r[0]).sort()[0] : null
  const end = ranges.length ? ranges.map(r => r[1]).sort().at(-1) : null
  const vars = []
  for (const i of ind) if (!vars.some(v => v.name === (i.variable ?? i.id) && v.unit === (i.unit ?? null))) vars.push({ name: i.variable ?? i.id, unit: i.unit ?? null, description: str(i.title) || null })
  const indicatorsHref = reportsHref(ind.map(i => i.id), indicators)
  const via = str(dataset.via)
  const row = {
    path, id, stac_id: null, title: str(dataset.title) || id,
    summary: `${str(dataset.title) || id}: the source of ${ind.length} indicator${ind.length === 1 ? '' : 's'} in Reports.`,
    description: null, family: 'source', providers, provider: primaryProvider(providers), contacts: [],
    license: licenseOf(dataset.license, { url: str(dataset.license_url) || null }),
    citation: str(dataset.citation) || null, doi: doiUrl(dataset.doi), references: [],
    // the manifest's category tags are ours, not the source's keywords: none are claimed
    keywords: [],
    extent: { bbox: null, start: day(start), end: day(end) }, variables: vars,
    time_step: null, cadence: null, updated: null, version: null, deprecated: false, status: null,
    counts: { places: null, rows: null, items: null, models: null, indicators: ind.length },
    stac: null, described_in: manifestHref, download: offered, files: [],
    source_links: via ? [{ rel: 'via', title: 'Where the values come from', href: via }] : [],
    indicators_href: indicatorsHref, aliases: [],
    hosting: 'linked', served_by: uniq(providers.filter(p => p.roles.includes('producer') && p.url).map(p => { try { return new URL(p.url).host } catch { return null } }).filter(Boolean)),
  }
  row.app = appOf({ family: 'source', path, id, indicatorsHref })
  return row
}

// ---- the whole catalog --------------------------------------------------------------------------------------------

/** finish the rows: aliases folded into their targets, one row per path, sorted by family then title, `missing` and JSON-LD */
export function finishRows(rows, aliasOf = new Map()) {
  const byPath = new Map()
  for (const r of rows) if (!byPath.has(r.path)) byPath.set(r.path, r)
  for (const [path, a] of aliasOf) {
    const target = byPath.get(a.of), alias = byPath.get(path)
    if (!target || !alias) continue
    target.aliases.push({ id: alias.id, title: alias.title, stac: alias.stac, note: a.note ?? null })
    byPath.delete(path)
  }
  const order = new Map(FAMILIES.map((f, i) => [f.id, i]))
  const out = [...byPath.values()].sort((a, b) => (order.get(a.family) - order.get(b.family)) || a.title.localeCompare(b.title))
  for (const r of out) {
    r.missing = missingOf(r)
    r.jsonld = jsonLd(r, `https://oceanmetrics.io/data/${r.path}/`)
  }
  return out
}

/** every row of data/catalog.json, from a reader `read(key) -> Promise<ArrayBuffer>`; `host` is the storage host */
export async function buildCatalog(read, { host, now = new Date(), log = () => {} } = {}) {
  const json = async k => JSON.parse(new TextDecoder().decode(await read(k)))
  const url = k => storageUrl(k, { host })
  const [gaz, layersDoc, atlas, manifest] = await Promise.all([json(KEYS.gazetteer), json(KEYS.layers), json(KEYS.atlas), json(KEYS.indicators)])
  const layerRows = Array.isArray(layersDoc) ? layersDoc : layersDoc?.layers ?? []
  const layerBySlug = new Map(layerRows.map(r => [r.slug ?? r.collection, r]))
  const indicators = manifest?.indicators ?? []

  // the manifest's datasets: those with a STAC are matched to its row by address; the rest get a row of their own
  const usesByHref = new Map(), sourceSets = new Map()
  for (const i of indicators) {
    const d = i.dataset
    if (!d?.id) continue
    if (d.stac) { const h = resolveHref(d.stac, url(KEYS.indicators)); usesByHref.set(h, [...(usesByHref.get(h) ?? []), i]) }
    else { const s = sourceSets.get(d.id) ?? { dataset: d, ind: [] }; s.ind.push(i); sourceSets.set(d.id, s) }
  }

  // the children to read, in order: the gazetteer's, the Atlas's, then obis-h3 (a duplicate address is read once)
  const queue = []
  for (const l of gaz.links ?? []) if (l?.rel === 'child') queue.push({ link: l, base: url(KEYS.gazetteer), from: 'gazetteer' })
  for (const l of atlas.links ?? []) if (l?.rel === 'child') queue.push({ link: l, base: url(KEYS.atlas), from: 'atlas' })
  queue.push({ link: { rel: 'child', href: url(KEYS.obis) }, base: url(KEYS.obis), from: 'obis' })

  const rows = [], aliasOf = new Map(), seen = new Set(), skipped = { hidden: 0, failed: 0, duplicate: 0 }, failures = []
  for (const { link, base, from } of queue) {
    const href = resolveHref(link.href, base)
    if (!href) continue
    if (seen.has(href)) { skipped.duplicate++; continue }
    seen.add(href)
    const key = storeKey(href, host)
    const slug = key?.match(/^gazetteer\/([^/]+)\/collection\.json$/)?.[1] ?? null
    const layer = slug ? layerBySlug.get(slug) ?? null : null
    // restricted or unlisted: decided from the link and the manifest row, before any read
    if (isHidden({ ...link, href }, layer)) { skipped.hidden++; continue }
    if (!key) { rows.push(rowFromLink({ href, title: link.title, host, family: from === 'atlas' ? 'species' : 'species' })); continue }
    let doc
    try { doc = await json(key) } catch (e) { skipped.failed++; failures.push(`${key}: ${e.message}`); continue }
    if (isHidden(doc)) { skipped.hidden++; continue }
    const row = rowFromCollection({ doc, href, host, layer, uses: usesByHref.get(href) ?? [], indicators, linkTitle: link.title })
    const alias = aliasTarget(row.path, doc, href, host)
    if (alias) aliasOf.set(row.path, alias)
    rows.push(row)
  }
  for (const { dataset, ind } of sourceSets.values()) {
    if (isHidden(dataset)) { skipped.hidden++; continue }
    rows.push(rowFromManifestDataset({ dataset, ind, indicators, host, manifestHref: url(KEYS.indicators) }))
  }
  const out = finishRows(rows, aliasOf)
  const paths = out.map(r => r.path)
  const clash = paths.find((p, i) => paths.indexOf(p) !== i)
  if (clash) throw new Error(`two collections share the page path ${clash}`)
  for (const f of failures) log(`could not read ${f}`)
  const families = FAMILIES.map(f => ({ ...f, count: out.filter(r => r.family === f.id).length })).filter(f => f.count > 0)
  return {
    generated: now.toISOString(), host,
    read: Object.values(KEYS).map(url),
    count: out.length, families, skipped,
    license_classes: LICENSE_CLASSES,
    rows: out,
  }
}

/** the file's text: the header fields pretty, then one row per line, so a diff shows which collections changed */
export function serialize(cat) {
  const { rows, ...head } = cat
  const top = JSON.stringify(head, null, 1).replace(/\n}$/, '')
  return `${top},\n "rows": [\n${rows.map(r => '  ' + JSON.stringify(r)).join(',\n')}\n ]\n}\n`
}

/** build and write; on any failure keep the file that is there (the last good catalog) and say so */
export async function main(argv = process.argv.slice(2)) {
  const opt = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null }
  const out = opt('--out') ?? 'data/catalog.json'
  const src = opt('--src')
  const picked = countsHost(process.env[STORAGE_ENV.node])
  if (picked.refused) console.log(`::warning title=catalog::${STORAGE_ENV.node} names the retired S3 bucket: reading ${picked.host} instead`)
  try {
    const cat = await buildCatalog(src ? dirReader(src) : hostReader(picked.host), { host: picked.host, log: m => console.log(`::warning title=catalog::${m}`) })
    await writeFile(out, serialize(cat))
    console.log(`catalog: ${cat.count} collections (${cat.families.map(f => `${f.count} ${f.id}`).join(', ')}); ` +
      `skipped ${cat.skipped.hidden} hidden, ${cat.skipped.duplicate} duplicate, ${cat.skipped.failed} unreadable -> ${out}`)
    return 0
  } catch (e) {
    console.log(`::warning title=catalog::kept the last good ${out}: ${e.message}`)
    return 0
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main()
