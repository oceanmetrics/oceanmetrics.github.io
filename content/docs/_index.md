---
title: Docs
eyebrow: Docs
summary: Where each Ocean Metrics app keeps its documentation, what a Place page is, the schemas, the brand kit and the entry point of every catalog.
description: Documentation index for the Ocean Metrics apps, schemas, brand kit and data catalogs.
layout: docs
place:
  title: The Place page, in three lines
  lines:
    - One address per place. Every place in the gazetteer has a page at <code>/places/p/&lt;id&gt;/</code>, built from the same stable identifier that the catalogs and the metrics use.
    - The page holds the map with the place outlined, the layers that cover it, its metadata, licence, attribution and citation, and downloads. Metric cards and the atlas layers for the place join it in the build weeks to 2026-12-10.
    - 'Example: the Channel Islands National Marine Sanctuary (CINMS, id <code>NMS:CINMS</code>) lives at <code>/places/p/NMS:CINMS/</code>.'
  example: https://oceanmetrics.io/places/p/NMS:CINMS/
  example_label: Open the CINMS page
apps:
  - name: Places
    what: The marine gazetteer and the Place page.
    app: https://oceanmetrics.io/places/
    readme: https://github.com/oceanmetrics/places#readme
    folder: https://github.com/oceanmetrics/places/tree/main/web/docs
    folder_label: web/docs
    live: https://oceanmetrics.io/places/docs/
    live_label: Docs page (STAC, layers.json, URL grammar, DuckDB, Python and R recipes)
  - name: Dashboards
    what: Many places and many metrics in one view, as a matrix, a map or a report to save, share, embed and watch. (It was called Indicators, then Reports; the old address forwards here.)
    app: https://oceanmetrics.io/dashboards/
    readme: https://github.com/oceanmetrics/dashboards#readme
    folder: https://github.com/oceanmetrics/dashboards/tree/main/docs
    folder_label: docs
    note: No docs page of its own. One place with everything measured there is its page in Places. The Help menu in the app explains how to read a cell, lists the keyboard shortcuts and five views to try (the Maps section above); the README holds the rest.
  - name: Atlas
    what: The layer browser, one codebase with a skin per organization.
    app: https://oceanmetrics.io/atlas/
    readme: https://github.com/oceanmetrics/atlas#readme
    folder: https://github.com/oceanmetrics/atlas/tree/main/docs
    folder_label: docs
    note: No docs page of its own. The About panel and the Docs link sit in the top bar of the app; the Docs link opens the README, or the docs of a release when the atlas is showing one.
more:
  - name: ERDDAP Places
    app: https://oceanmetrics.io/erddap-places/
    readme: https://github.com/oceanmetrics/erddap-places#readme
    folder: https://github.com/oceanmetrics/erddap-places/tree/main/docs
  - name: OBIS Hex
    app: https://oceanmetrics.io/obis-hex/
    readme: https://github.com/oceanmetrics/obis-hex#readme
    folder: https://github.com/oceanmetrics/obis-hex/tree/main/docs
  - name: Workflows
    app: https://oceanmetrics.io/workflows/
    readme: https://github.com/oceanmetrics/workflows#readme
  - name: Platform packages (npm)
    readme: https://github.com/oceanmetrics/platform#readme
metric:
  title: Metric or indicator?
  lines:
    - A <strong>metric</strong> is one dataset summarised over one place, through time, such as sea surface temperature in the Florida Keys National Marine Sanctuary as a monthly mean. Dashboards shows metrics.
    - An <strong>indicator</strong> is a measure that a group has vetted. It may combine several datasets, calculations and reference points. A metric is not an indicator in that sense.
    - When Ocean Metrics shows an indicator that someone else defined, such as a UN SDG indicator or an ONMS condition report indicator, it keeps their word and says whose it is.
    - Some published file names still say indicators, for example <code>storage.oceanmetrics.io/indicators/indicators.json</code>. They keep their names so that links and programs keep working.
catalogs:
  intro: The catalogs are static files on <code>storage.oceanmetrics.io</code>, served from Cloudflare R2 since the storage cutover of 2026-10-23, with CORS open and range requests answered, so a browser, DuckDB or a STAC client reads them where they are.
  rows:
    - name: Places gazetteer
      file: layers.json
      what: One row per map layer. Schema <a href="/schemas/">places-layers</a>.
      url: https://storage.oceanmetrics.io/gazetteer/index/layers.json
    - name: Metrics
      file: indicators.json
      what: The metrics manifest the Dashboards app reads. The file keeps its published name, indicators.json.
      url: https://storage.oceanmetrics.io/indicators/indicators.json
    - name: Atlas
      file: catalog.json
      what: The STAC root of the atlas collections.
      url: https://storage.oceanmetrics.io/atlas/catalog.json
    - name: OBIS H3
      file: collection.json
      what: The obis-h3 release as one STAC collection on the H3 grid. Schema <a href="/schemas/">h3</a>.
      url: https://storage.oceanmetrics.io/obis-h3/collection.json
---
