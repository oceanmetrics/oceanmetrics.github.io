// /data/: filter the server-rendered list of collections in place, and the Copy button of a collection's citation.
// No dependency. The list reads whole without this script; the filter form stays hidden until it runs.
// Text: every word must appear in the row's title, provider line, summary or data-terms (ids, keywords, providers,
// variables). Facets: family and licence (pills, ORed within a facet), provider (select), doi and files (on/off); across
// facets ANDed. State round-trips to the URL: /data/?q=sst&family=grid,raster&licence=open&provider=<slug>&doi=1&files=1
(function () {
  // ---- the Copy button of a citation (collection pages) ----
  [].forEach.call(document.querySelectorAll('[data-copy]'), function (btn) {
    var src = document.getElementById(btn.getAttribute('data-copy'));
    if (!src || !navigator.clipboard) return;
    btn.hidden = false;
    var label = btn.querySelector('span');
    btn.addEventListener('click', function () {
      navigator.clipboard.writeText(src.textContent.trim()).then(function () {
        if (label) label.textContent = 'Copied';
        setTimeout(function () { if (label) label.textContent = 'Copy'; }, 2000);
      });
    });
  });

  // ---- the list ----
  var form = document.querySelector('[data-filter]');
  if (!form) return;
  var rows = [].slice.call(document.querySelectorAll('[data-row]'));
  var groups = [].slice.call(document.querySelectorAll('[data-group]'));
  var pills = [].slice.call(form.querySelectorAll('[data-pill]'));
  var qEl = form.querySelector('[data-q]');
  var provEl = form.querySelector('[data-provider]');
  var countEl = form.querySelector('[data-count]');
  var emptyEl = document.querySelector('[data-empty]');
  var clears = [].slice.call(document.querySelectorAll('[data-clear]'));
  var LISTS = ['family', 'licence'];
  var FLAGS = ['doi', 'files'];
  var state;

  rows.forEach(function (r) {
    r._text = (r.textContent + ' ' + (r.getAttribute('data-terms') || '')).toLowerCase().replace(/\s+/g, ' ');
  });

  function blank() { return { q: '', family: [], licence: [], provider: '', doi: false, files: false }; }

  function readUrl() {
    var p = new URLSearchParams(location.search);
    state = blank();
    state.q = (p.get('q') || '').trim();
    LISTS.forEach(function (f) { state[f] = (p.get(f) || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean); });
    state.provider = p.get('provider') || '';
    FLAGS.forEach(function (f) { state[f] = p.get(f) === '1'; });
  }

  function writeUrl() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    LISTS.forEach(function (f) { if (state[f].length) p.set(f, state[f].join(',')); });
    if (state.provider) p.set('provider', state.provider);
    FLAGS.forEach(function (f) { if (state[f]) p.set(f, '1'); });
    var qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }

  function matches(r) {
    var d = r.dataset;
    if (state.family.length && state.family.indexOf(d.family) === -1) return false;
    if (state.licence.length && state.licence.indexOf(d.licence) === -1) return false;
    if (state.provider && d.provider !== state.provider) return false;
    if (state.doi && d.doi !== '1') return false;
    if (state.files && d.files !== '1') return false;
    var words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    for (var i = 0; i < words.length; i++) if (r._text.indexOf(words[i]) === -1) return false;
    return true;
  }

  function active() {
    return !!(state.q || state.family.length || state.licence.length || state.provider || state.doi || state.files);
  }

  function render() {
    var shown = 0;
    rows.forEach(function (r) { var ok = matches(r); r.hidden = !ok; if (ok) shown++; });
    groups.forEach(function (g) {
      var n = g.querySelectorAll('[data-row]:not([hidden])').length;
      g.hidden = n === 0;
      var c = g.querySelector('[data-group-count]');
      if (c) c.textContent = n;
    });
    pills.forEach(function (p) {
      var f = p.dataset.facet;
      var on = FLAGS.indexOf(f) !== -1 ? state[f] : state[f].indexOf(p.dataset.value) !== -1;
      p.classList.toggle('is-active', on);
      p.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (qEl && qEl.value !== state.q && document.activeElement !== qEl) qEl.value = state.q;
    if (provEl) provEl.value = state.provider;
    var on = active();
    countEl.textContent = on ? shown + ' of ' + rows.length + ' collections' : rows.length + ' collections';
    clears.forEach(function (el) { el.hidden = !on; });
    if (emptyEl) emptyEl.hidden = shown !== 0;
    writeUrl();
  }

  pills.forEach(function (p) {
    p.addEventListener('click', function () {
      var f = p.dataset.facet;
      if (FLAGS.indexOf(f) !== -1) state[f] = !state[f];
      else { var i = state[f].indexOf(p.dataset.value); if (i === -1) state[f].push(p.dataset.value); else state[f].splice(i, 1); }
      render();
    });
  });
  var t;
  qEl.addEventListener('input', function () {
    clearTimeout(t);
    t = setTimeout(function () { state.q = qEl.value.trim(); render(); }, 120);
  });
  provEl.addEventListener('change', function () { state.provider = provEl.value; render(); });
  clears.forEach(function (el) {
    el.addEventListener('click', function () { state = blank(); qEl.value = ''; render(); qEl.focus(); });
  });
  window.addEventListener('popstate', function () { readUrl(); render(); });

  form.hidden = false;
  readUrl();
  render();
})();
