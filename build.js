// Builds the site into dist/. No packages needed: just run `node build.js`.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'dist');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.json'), 'utf8').replace(/^\uFEFF/, ''));
const siteUrl = (cfg.url || process.env.URL || '').replace(/\/+$/, '');
const gaId = (cfg.googleAnalyticsId || '').trim();

function fail(msg) {
  console.error('\nERROR: ' + msg + '\n');
  process.exit(1);
}
if (gaId && !/^G-[A-Z0-9]+$/.test(gaId)) fail(`site.json: googleAnalyticsId must look like G-XXXXXXXXXX (got "${gaId}")`);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const plain = (s) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*+/g, '');

function inline(s) {
  return esc(s)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
      const name = src.replace(/^images\//, '');
      const local = src.startsWith('images/') && fs.existsSync(path.join(ROOT, src));
      return local ? picture(name, '(max-width: 47rem) calc(100vw - 2.5rem), 44rem', `alt="${alt}"`) : `<img src="${src}" alt="${alt}" loading="lazy">`;
    })
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');
}

// Wraps the leading amount of an ingredient so the 1x/2x/3x buttons can change it.
function scalable(text) {
  const m = text.match(/^(\d+ \d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)(?= )(.*)$/);
  if (!m) return inline(text);
  const n = m[1].split(' ').reduce((t, x) => { const [a, b] = x.split('/'); return t + Number(a) / Number(b || 1); }, 0);
  let rest = inline(m[2]).replace(/\((\d+) sticks?\)/, (_, k) => `(<span data-q="${k}">${k}</span> stick<span data-plural="s" data-n="${k}">${k > 1 ? 's' : ''}</span>)`);
  rest = rest.replace(/^ to (\d+)/, (_, k) => ` to <span data-q="${k}">${k}</span>`);
  if (n <= 1) rest = rest.replace(/\b(cup|can|bell pepper|onion(?! powder)|celery stick|bunch|box|tub|container|lime)\b/, (w) => `${w}<span data-plural="${/^(bunch|box)$/.test(w) ? 'es' : 's'}" data-n="${n}"></span>`);
  return `<span data-q="${n}">${m[1]}</span>${rest}`;
}

const INGREDIENTS = /^(المقادير|المكونات|ingr[ée]dients?)/i;
const STEPS = /^(الطريقة|طريقة التحضير|التحضير|pr[ée]paration|[ée]tapes|steps|method|instructions)/i;

// Small Markdown reader: headings, lists, paragraphs, bold, italic, links, images.
function parseBody(text) {
  const html = [], ingredients = [], steps = [];
  let section = '', list = null, para = [];
  const flushPara = () => { if (para.length) html.push(`<p>${inline(para.join(' '))}</p>`); para = []; };
  const flushList = () => {
    if (!list) return;
    const check = list.tag === 'ul' && INGREDIENTS.test(section);
    const items = list.items.map((i) => check
      ? `<li><label><input type="checkbox"><span>${scalable(i)}</span></label></li>`
      : `<li>${inline(i)}</li>`).join('');
    html.push(`<${list.tag}${check ? ' class="ingredients"' : list.tag === 'ol' ? ' class="steps"' : ''}>${items}</${list.tag}>`);
    if (INGREDIENTS.test(section)) ingredients.push(...list.items.map(plain));
    if (STEPS.test(section)) steps.push(...list.items.map(plain));
    list = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const h = line.match(/^(#{2,3})\s+(.+)$/);
    const li = line.match(/^(?:([-*])|[\d٠-٩]+[.)])\s+(.+)$/);
    if (!line) { flushPara(); continue; }
    if (h) {
      flushPara(); flushList();
      if (h[1].length === 2) section = h[2];
      html.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
    } else if (li) {
      flushPara();
      const tag = li[1] ? 'ul' : 'ol';
      if (list && list.tag !== tag) flushList();
      list = list || { tag, items: [] };
      list.items.push(li[2]);
    } else { flushList(); para.push(line); }
  }
  flushPara(); flushList();
  return { html: html.join('\n'), ingredients, steps };
}

// ?v=... changes when a file changes, so browsers can safely keep files for a long time.
const hash = (f) => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex').slice(0, 10);
const versions = {};
const v = (f) => `${f}?v=${versions[f] || (versions[f] = hash(f))}`;
const webFile = path.join(ROOT, 'images/web/manifest.json');
const web = fs.existsSync(webFile) ? JSON.parse(fs.readFileSync(webFile, 'utf8')) : {};
// Light copies are used only if they were made from the photo that is there now.
function widths(name) {
  if (!web[name] || web[name].hash !== hash('images/' + name)) return [];
  return web[name].widths.map((w) => [w, `images/web/${name.replace(/\.[^.]+$/, '')}-${w}.webp`]).filter(([, f]) => fs.existsSync(path.join(ROOT, f)));
}
function picture(name, sizes, attrs) {
  if (/^https?:/.test(name)) return `<img src="${esc(name)}" ${attrs}>`;
  const set = widths(name);
  return `<img ${set.length ? `srcset="${set.map(([w, f]) => `${v(f)} ${w}w`).join(', ')}" sizes="${sizes}" ` : ''}src="${v('images/' + name)}" ${attrs}>`;
}

const seen = new Set(['index', '404']);
function load(dir, kind) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full).filter((f) => f.endsWith('.md') && !f.startsWith('_')).map((f) => {
    const where = `${dir}/${f}`;
    const src = fs.readFileSync(path.join(full, f), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const m = src.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!m) fail(`${where}: the file must start with a block between two --- lines`);
    const meta = {};
    for (const l of m[1].split('\n')) {
      const i = l.indexOf(':');
      if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim();
    }
    const slug = f.slice(0, -3);
    if (!/^[a-z0-9-]+$/.test(slug)) fail(`${where}: use only a-z, 0-9 and - in the file name, e.g. harira.md`);
    if (seen.has(slug)) fail(`${where}: another page already uses the name "${slug}"`);
    seen.add(slug);
    if (!meta.title) fail(`${where}: "title:" is missing`);
    if (kind !== 'page' && !/^\d{4}-\d{2}-\d{2}$/.test(meta.date || '')) fail(`${where}: "date:" must look like 2026-12-28`);
    for (const k of ['prep', 'cook', 'chill', 'rest', 'servings']) {
      if (meta[k] && !/^\d+$/.test(meta[k])) fail(`${where}: "${k}:" must be a plain number`);
    }
    if (meta.image && !/^https?:/.test(meta.image) && !fs.existsSync(path.join(ROOT, 'images', meta.image))) {
      fail(`${where}: images/${meta.image} does not exist`);
    }
    return { ...meta, slug, kind, ...parseBody(m[2]) };
  });
}

const recipes = load('recipes', 'recipe');
const articles = load('articles', 'article');
const pages = load('pages', 'page');
const posts = [...recipes, ...articles].sort((a, b) => `${b.date} ${b.time || ''}`.localeCompare(`${a.date} ${a.time || ''}`) || a.slug.localeCompare(b.slug));

const imgSrc = (p) => (/^https?:/.test(p.image) ? p.image : 'images/' + encodeURIComponent(p.image));
const small = (p) => { const s = /^https?:/.test(p.image) ? null : widths(p.image)[0]; return s ? v(s[1]) : imgSrc(p); };
const minutes = (p) => Number(p.prep || 0) + Number(p.cook || 0) + Number(p.chill || 0) + Number(p.rest || 0);
const fmtTime = (n) => {
  const h = Math.floor(n / 60), m = n % 60;
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ');
};
const fmtDate = (d) => new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d));
const category = (p) => p.category || (p.kind === 'article' ? 'Articles' : 'Recipes');

const gaBlock = !gaId ? '' : `
<div class="consent" id="consent" role="region" aria-label="Cookies" hidden>
  <p>We use Google Analytics to see how many people visit and from which countries. Is that OK? <a href="privacy.html">Privacy</a></p>
  <div><button type="button" data-consent="yes">Accept</button><button type="button" data-consent="no">Decline</button></div>
</div>
<script>
(function () {
  var ID = ${JSON.stringify(gaId)}, box = document.getElementById('consent');
  function get() { try { return localStorage.getItem('consent'); } catch (e) { return null; } }
  function set(v) { try { localStorage.setItem('consent', v); } catch (e) {} }
  function start() {
    if (window.gtag) return;
    var s = document.createElement('script');
    s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    gtag('js', new Date()); gtag('config', ID);
  }
  // Visitors in Europe are asked first. Elsewhere Analytics starts directly,
  // unless the visitor declined or their browser sends a "do not share" signal.
  var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  var ask = !tz || /^(Europe|Atlantic)\\/|^Asia\\/(Nicosia|Famagusta)$|^Africa\\/Ceuta$/.test(tz);
  var choice = get();
  if (choice === 'yes') start();
  else if (choice !== 'no' && !navigator.globalPrivacyControl) { if (ask) box.hidden = false; else start(); }
  box.addEventListener('click', function (e) {
    var v = e.target.getAttribute('data-consent'); if (!v) return;
    var wasOn = !!window.gtag;
    set(v); box.hidden = true;
    if (v === 'yes') start(); else if (wasOn) location.reload();
  });
  document.getElementById('cookie-settings').addEventListener('click', function () { box.hidden = false; });
})();
</script>`;

// The styles go inside each page, so the browser can draw it without waiting for another file.
const css = fs.readFileSync(path.join(ROOT, 'assets/style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '')
  .replace(/url\(([^)]+)\)/g, (_, f) => `url(${v('assets/' + f)})`);

function layout({ title, description, file, body, head = '', image }) {
  const full = title === cfg.name ? title : `${title} | ${cfg.name}`;
  const abs = siteUrl ? `${siteUrl}/${file === 'index.html' ? '' : file.replace(/\.html$/, '')}` : '';
  return `<!DOCTYPE html>
<html lang="${esc(cfg.lang)}" dir="${esc(cfg.dir)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${cfg.googleSiteVerification ? `<meta name="google-site-verification" content="${esc(cfg.googleSiteVerification)}">` : ''}
<title>${esc(full)}</title>
<meta name="description" content="${esc(description || cfg.description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description || cfg.description)}">
${abs ? `<link rel="canonical" href="${esc(abs)}">\n<meta property="og:url" content="${esc(abs)}">` : ''}
${image ? `<meta property="og:image" content="${esc(image)}">` : ''}
<link rel="preload" href="${v('assets/young-serif-latin-400-normal.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="icon" href="assets/icon.png" type="image/png">
<link rel="apple-touch-icon" href="assets/icon.png">
<style>${css}</style>
${head}
</head>
<body>
<header class="top"><a class="brand" href="index.html"><img src="${v('assets/logo.png')}" alt="${esc(cfg.name)}" width="300" height="300"></a>
<nav><a href="index.html#recipes">Recipes</a>${pages.filter((p) => p.menu === 'yes').map((p) => `<a href="${p.slug}.html">${esc(p.title)}</a>`).join('')}</nav></header>
<main>
${body}
</main>
<footer><span>© ${new Date().getFullYear()} ${esc(cfg.name)}</span>
<span>${pages.filter((p) => p.menu !== 'yes').map((p) => `<a href="${p.slug}.html">${esc(p.title)}</a>`).join(' ')}${gaId ? ' <button type="button" id="cookie-settings">Cookie settings</button>' : ''}</span></footer>
${gaBlock}
</body>
</html>`;
}

function card(p) {
  const t = minutes(p);
  return `<li data-cat="${esc(category(p))}" data-text="${esc([p.title, p.description, category(p), ...p.ingredients].join(' '))}">
<a class="card" href="${p.slug}.html">${p.image ? `${picture(p.image, '(max-width: 36rem) calc(100vw - 2.5rem), 23rem', 'alt="" width="1200" height="900" loading="lazy"')}` : `<span class="card-blank"><img src="${v('assets/sprig.png')}" alt="" loading="lazy"></span>`}
<span class="card-meta"><span>${esc(category(p))}</span>${t ? `<span>${fmtTime(t)}</span>` : ''}</span>
<strong>${esc(p.title)}</strong><span class="card-text">${esc(p.description || '')}</span></a></li>`;
}

function indexPage() {
  const cats = [...new Set(posts.map(category))];
  const f = posts[0];
  const lead = f ? `<a class="lead" href="${f.slug}.html">
<span class="lead-text"><span>Newest recipe</span><strong>${esc(f.title)}</strong><span>${esc(f.description || '')}</span><span class="button">See the recipe</span></span>
${f.image ? `${picture(f.image, '(max-width: 52rem) calc(100vw - 2.5rem), 39rem', 'alt="" width="1200" height="900" fetchpriority="high"')}` : ''}</a>` : '';
  const tiles = cats.map((c) => {
    const inCat = posts.filter((p) => category(p) === c);
    const pic = [...inCat].reverse().find((p) => p.image);
    return `<button type="button" class="tile" data-c="${esc(c)}" aria-pressed="false">${pic ? `${picture(pic.image, '7rem', 'alt="" width="1200" height="900" loading="lazy"')}` : `<span class="tile-blank"><img src="${v('assets/sprig.png')}" alt=""></span>`}<span>${esc(c)}</span></button>`;
  }).join('');
  const picks = recipes.map((p) => ({ t: p.title, d: p.description || '', u: `${p.slug}.html`, i: p.image ? small(p) : '', m: fmtTime(minutes(p)), n: minutes(p) }));
  const tip = articles.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  return `<h1 class="tagline">${esc(cfg.tagline)}</h1>
${lead}
<section class="picker" aria-labelledby="picker-h">
<div class="picker-ask"><h2 id="picker-h">Can't decide what to cook?</h2>
<p>Tell us how long you have and we'll pick something.</p>
<div class="chips" role="group" aria-label="Time available"><button type="button" data-max="30" aria-pressed="false">30 min</button><button type="button" data-max="60" aria-pressed="true">1 hour</button><button type="button" data-max="9999" aria-pressed="false">All day</button></div>
<button type="button" class="button" id="pick">Pick a recipe</button></div>
<a class="picker-result" id="picked" href="#recipes" aria-live="polite"></a>
</section>
<section id="recipes" aria-labelledby="recipes-h">
<div class="section-head"><h2 id="recipes-h">All recipes</h2>
<input type="search" id="q" placeholder="Search a recipe or ingredient" aria-label="Search"></div>
<div class="tiles">${tiles}</div>
<ul class="grid" id="list">${posts.map(card).join('\n')}</ul>
<p id="none" hidden>Nothing found. Try another word.</p>
</section>
${tip ? `<aside class="tip"><img src="${v('assets/sprig.png')}" alt=""><div><h2>${esc(tip.title)}</h2><p>${esc(tip.description || '')}</p><a href="${tip.slug}.html">Read the tip</a></div></aside>` : ''}
<script>
(function () {
  var q = document.getElementById('q'), items = [].slice.call(document.querySelectorAll('#list > li'));
  var tiles = [].slice.call(document.querySelectorAll('[data-c]')), cat = '', head = document.getElementById('recipes-h');
  function run() {
    var n = q.value.trim().toLowerCase(), shown = 0;
    items.forEach(function (li) {
      var ok = (!cat || li.dataset.cat === cat) && li.dataset.text.toLowerCase().indexOf(n) > -1;
      li.hidden = !ok; if (ok) shown++;
    });
    head.textContent = cat || 'All recipes';
    document.getElementById('none').hidden = shown > 0;
  }
  q.addEventListener('input', run);
  tiles.forEach(function (b) { b.addEventListener('click', function () {
    cat = cat === b.dataset.c ? '' : b.dataset.c;
    tiles.forEach(function (x) { x.setAttribute('aria-pressed', String(x.dataset.c === cat)); });
    run();
  }); });

  var all = ${JSON.stringify(picks).replace(/</g, '\\u003c')}, max = 60, last = null, out = document.getElementById('picked');
  var chips = [].slice.call(document.querySelectorAll('[data-max]'));
  function pick() {
    var pool = all.filter(function (r) { return r.n <= max; });
    if (pool.length > 1) pool = pool.filter(function (r) { return r !== last; });
    var r = last = pool[Math.floor(Math.random() * pool.length)];
    out.textContent = '';
    if (!r) { out.textContent = 'Nothing that quick yet. Try a longer time.'; out.removeAttribute('href'); return; }
    out.href = r.u;
    if (r.i) { var im = document.createElement('img'); im.src = r.i; im.alt = ''; im.width = 600; im.height = 450; out.appendChild(im); }
    var box = document.createElement('span'), st = document.createElement('strong'), tm = document.createElement('span');
    st.textContent = r.t; tm.textContent = 'Ready in ' + r.m; box.appendChild(st); box.appendChild(tm); out.appendChild(box);
  }
  chips.forEach(function (b) { b.addEventListener('click', function () {
    max = Number(b.dataset.max); chips.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); pick();
  }); });
  document.getElementById('pick').addEventListener('click', pick);
  pick();
})();
</script>`;
}

function postPage(p) {
  const facts = [
    p.prep && ['Prep', fmtTime(Number(p.prep))],
    p.cook && ['Cook', fmtTime(Number(p.cook))],
    p.chill && ['Chill', fmtTime(Number(p.chill))],
    p.rest && ['Rest', fmtTime(Number(p.rest))],
    minutes(p) && ['Total', fmtTime(minutes(p))],
    p.servings && [p.makes ? 'Makes' : 'Serves', `<span data-q="${p.servings}">${p.servings}</span>${p.makes ? ' ' + esc(p.makes) : ''}`],
  ].filter(Boolean);
  const more = posts.filter((x) => x !== p).sort((a, b) => (category(b) === category(p)) - (category(a) === category(p))).slice(0, 3);
  const isRecipe = p.kind === 'recipe' && p.ingredients.length;
  const pin = siteUrl && p.image && !/^https?:/.test(p.image)
    ? `https://www.pinterest.com/pin/create/button/?url=${encodeURIComponent(`${siteUrl}/${p.slug}`)}&media=${encodeURIComponent(`${siteUrl}/${fs.existsSync(path.join(ROOT, `images/${p.slug}-pin.jpg`)) ? `images/${p.slug}-pin.jpg` : imgSrc(p)}`)}&description=${encodeURIComponent(p.title)}` : '';
  // On recipes the ingredients list becomes a side panel with the scaling buttons.
  let html = p.html, panel = '';
  if (isRecipe) {
    html = html.replace(/<h2>[^<]*<\/h2>\n(<ul class="ingredients">[\s\S]*?<\/ul>)\n?/, (_, ul) => { panel = ul; return ''; });
    panel = `<section class="panel" aria-labelledby="ing"><h2 id="ing">Ingredients</h2>
<div class="chips" role="group" aria-label="Recipe size">${[1, 2, 3].map((n) => `<button type="button" data-x="${n}" aria-pressed="${n === 1}">${n}x</button>`).join('')}</div>
${panel}<p class="panel-note" id="scale-note" hidden>The steps are written for 1x. Bigger batches may need more pans or time.</p></section>`;
  }
  return `<article class="${isRecipe ? 'recipe' : 'text'}">
<header class="post-head"><div><p>${esc(category(p))}</p>
<h1>${esc(p.title)}</h1>
${p.description ? `<p class="intro">${esc(p.description)}</p>` : ''}
${facts.length ? `<dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}
${isRecipe ? `<div class="actions">${pin ? `<a class="button" href="${esc(pin)}" target="_blank" rel="noopener">Save to Pinterest</a>` : ''}<button type="button" class="button plain" id="print">Print</button><button type="button" class="button plain" id="awake" aria-pressed="false" hidden>Keep screen on</button></div>` : ''}</div>
${p.image ? `${picture(p.image, '(max-width: 52rem) calc(100vw - 2.5rem), 36rem', `class="hero" alt="${esc(p.title)}" width="1200" height="900" fetchpriority="high"`)}` : ''}</header>
<div class="columns">${panel}<div class="body">${html}</div></div>
</article>
${more.length ? `<section class="more"><h2>More to cook and read</h2><ul class="grid">${more.map(card).join('')}</ul></section>` : ''}
${isRecipe ? `<script>
(function () {
  var F = [[0, ''], [1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 3, '1/3'], [3 / 8, '3/8'], [1 / 2, '1/2'], [5 / 8, '5/8'], [2 / 3, '2/3'], [3 / 4, '3/4'], [7 / 8, '7/8'], [1, '']];
  function show(n) {
    var w = Math.floor(n + 1e-6), d = n - w, best = F[0];
    F.forEach(function (f) { if (Math.abs(f[0] - d) < Math.abs(best[0] - d)) best = f; });
    if (best[0] === 1) w++;
    return [w || '', best[1]].filter(String).join(' ');
  }
  var btns = [].slice.call(document.querySelectorAll('[data-x]'));
  btns.forEach(function (b) { b.addEventListener('click', function () {
    var x = Number(b.dataset.x);
    btns.forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
    [].forEach.call(document.querySelectorAll('[data-q]'), function (e) { e.textContent = show(Number(e.dataset.q) * x); });
    [].forEach.call(document.querySelectorAll('[data-plural]'), function (e) { e.textContent = Number(e.dataset.n) * x > 1 ? e.dataset.plural : ''; });
    document.getElementById('scale-note').hidden = x === 1;
  }); });
  document.getElementById('print').addEventListener('click', function () { window.print(); });
  var awake = document.getElementById('awake'), lock = null;
  if ('wakeLock' in navigator) {
    awake.hidden = false;
    awake.addEventListener('click', function () {
      if (lock) { lock.release(); return; }
      navigator.wakeLock.request('screen').then(function (l) {
        lock = l; awake.setAttribute('aria-pressed', 'true'); awake.textContent = 'Screen stays on';
        l.addEventListener('release', function () { lock = null; awake.setAttribute('aria-pressed', 'false'); awake.textContent = 'Keep screen on'; });
      }).catch(function () {});
    });
  }
})();
</script>` : ''}`;
}

function structured(p) {
  const image = p.image ? (/^https?:/.test(p.image) ? p.image : siteUrl && `${siteUrl}/${imgSrc(p)}`) : '';
  const base = { '@context': 'https://schema.org', datePublished: p.date, description: p.description, author: { '@type': 'Organization', name: cfg.name }, ...(image ? { image: [image] } : {}) };
  if (p.kind === 'article') return { ...base, '@type': 'Article', headline: p.title };
  return {
    ...base, '@type': 'Recipe', name: p.title, recipeCategory: category(p),
    ...(p.prep ? { prepTime: `PT${p.prep}M` } : {}), ...(p.cook ? { cookTime: `PT${p.cook}M` } : {}),
    ...(minutes(p) ? { totalTime: `PT${minutes(p)}M` } : {}), ...(p.servings ? { recipeYield: p.makes ? `${p.servings} ${p.makes}` : p.servings } : {}),
    recipeIngredient: p.ingredients, recipeInstructions: p.steps.map((text) => ({ '@type': 'HowToStep', text })),
  };
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const d of ['assets', 'images']) if (fs.existsSync(path.join(ROOT, d))) fs.cpSync(path.join(ROOT, d), path.join(OUT, d), { recursive: true });
const write = (f, s) => fs.writeFileSync(path.join(OUT, f), s);

write('index.html', layout({ title: cfg.name, file: 'index.html', body: indexPage() }));
for (const p of posts) {
  if (p.kind === 'recipe' && (!p.ingredients.length || !p.steps.length)) console.warn(`Note: recipes/${p.slug}.md has no "## Ingredients" or "## Method" list, so Google may not read it as a recipe.`);
  const s = structured(p);
  write(`${p.slug}.html`, layout({ title: p.title, description: p.description, file: `${p.slug}.html`, body: postPage(p), head: jsonLd(s), image: s.image && s.image[0] }));
}
for (const p of pages) write(`${p.slug}.html`, layout({ title: p.title, description: p.description, file: `${p.slug}.html`, body: `<article class="text"><header class="post-head"><h1>${esc(p.title)}</h1></header><div class="body">${p.html}</div></article>` }));
write('404.html', layout({ title: 'Page not found', file: '404.html', head: '<meta name="robots" content="noindex">', body: '<h1 class="tagline">This page does not exist</h1><p><a href="index.html">Back to the recipes</a></p>' }).replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="/">'));
write('robots.txt', `User-agent: *\nAllow: /\n${siteUrl ? `Sitemap: ${siteUrl}/sitemap.xml\n` : ''}`);
if (siteUrl) write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', ...posts.map((p) => p.slug), ...pages.map((p) => p.slug)].map((u) => `<url><loc>${esc(siteUrl)}/${u}</loc></url>`).join('\n')}\n</urlset>\n`);

console.log(`Done: ${recipes.length} recipes, ${articles.length} articles. Google Analytics: ${gaId || 'off (add the ID in site.json)'}`);
