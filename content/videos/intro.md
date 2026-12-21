---
title: "OceanMetrics.io in three minutes"
date: 2026-12-21
summary: "A three-minute tour of Places, Dashboards, Atlas and Data: open tools that build the pattern of the Coding Ocean Indicators paper (place, dataset, method, delivery) as working code."
# The film. `film` is the one name a new cut changes: the mp4 is <params.media>/videos/intro/<film>.mp4 (params.media
# defaults to params.storage, the public storage host), and its poster and captions are served from this repo at
# static/videos/intro/<film>_poster.jpg and <film>.vtt (a caption track from another origin would need CORS).
# A new cut goes up under its own date, so a cached film never plays under new captions; this page's address does
# not change. Rendered from oceanmetrics/videos (oceanmetrics/cues.json): replace the .vtt from its captions.srt,
# and `duration`, `size` and `chapters` from its chapters.txt.
film: oceanmetrics_intro_2026-12-21
duration: "3:00"
size: "1920 × 1080, 40 MB"
recorded: 2026-12-21
chapters:
  - { t: 0,   label: "The question: how is the ocean doing at this place, and how do we know?" }
  - { t: 19,  label: "The paper: Coding Ocean Indicators, and its four parts" }
  - { t: 44,  label: "Places: a gazetteer of nearly fifty thousand places, and a Place page" }
  - { t: 74,  label: "Dashboards: a matrix, a map, then versus now, and a report" }
  - { t: 119, label: "Atlas: OBIS richness, MBON BioTrack and STAC-SDM" }
  - { t: 151, label: "Data: ninety-four collections, open files and open code" }
  - { t: 166, label: "Close: pick a place, build a dashboard, share the report" }
links:
  - label: "Coding Ocean Indicators: Patterns and People (Progress in Physical Geography)"
    url: https://doi.org/10.1177/03091333261510007
  - label: Places
    url: https://oceanmetrics.io/places/
  - label: Dashboards
    url: https://oceanmetrics.io/dashboards/
  - label: Atlas
    url: https://oceanmetrics.io/atlas/
  - label: Data
    url: /data/
  - label: The code, on GitHub
    url: https://github.com/oceanmetrics
---

### The question

Hi, I'm Ben Best, a marine data scientist at Ocean Metrics. Sanctuary managers, scientists and the public ask a
simple question: how is the ocean doing at this place, and how do we know? The answers exist, but they're scattered
across satellites, models, surveys, each with its own server, format and units.

### The paper

With colleagues across MBON, IOOS, NOAA and BOEM, we published a paper called Coding Ocean Indicators in Progress in
Physical Geography. It splits every indicator into four parts: a place, a dataset, a method and a delivery. Ocean
Metrics is that pattern, built as open code. It comes as four tools: Places, Dashboards, Atlas and Data.

### Places

Places is a gazetteer of nearly fifty thousand places, in fifty-two layers: sanctuaries, exclusive economic zones,
lease areas, ecoregions and more. Search for the Florida Keys, and the sanctuary has its own page. Put a layer under
the map: here, daily sea surface temperature from Coral Reef Watch. Below the map are its metrics, each above, within
or below the place's own record, with its trend and the date of its newest data.

### Dashboards

Dashboards put places and metrics side by side: here, all eighteen national marine sanctuaries, with metrics grouped
like their condition reports. The same choice becomes a map. Then versus now: Florida Keys sea temperature in July
2016 against July 2024. Or a report. Every plot has axes, units and its periods: the last five years against the
long-term mean, plus or minus one standard deviation. Every number carries its citation and a way to reproduce it.
Export the report as HTML, Word or PDF, with the QR code back to the live view, or watch these places by email.

### Atlas

The Atlas shows what lives there: fourteen collections of species and biodiversity maps, like OBIS species richness
on the globe. Or the MBON BioTrack indicators from acoustic telemetry, with the citation, license and funders beside
the map, so credit travels with the data. Species distribution models are shared through the STAC-SDM,
spatio-temporal asset catalog species distribution model, standard, which also serves BOEM's Marine Sensitivity
Toolkit.

### Data

Data lists all ninety-four collections behind these tools, each with its source, citation and license. There is no
database server. It is all open, cloud-optimized files, and every line of code is on GitHub.

### Close

So pick your place, build a dashboard, and share the report. Then tell us which place or metric to add next, at
oceanmetrics.io.
