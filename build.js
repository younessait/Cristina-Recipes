// Builds the site into dist/. No packages needed: just run `node build.js`.
const fs = require('fs');
const path = require('path');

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
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img src="$2" alt="$1" loading="lazy">')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');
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
      ? `<li><label><input type="checkbox"><span>${inline(i)}</span></label></li>`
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
    for (const k of ['prep', 'cook', 'servings']) {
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
const posts = [...recipes, ...articles].sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));

const imgSrc = (p) => (/^https?:/.test(p.image) ? p.image : 'images/' + encodeURIComponent(p.image));
const minutes = (p) => Number(p.prep || 0) + Number(p.cook || 0);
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
<link rel="preload" href="assets/lalezar-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="icon" href="assets/icon.png" type="image/png">
<link rel="apple-touch-icon" href="assets/icon.png">
<link rel="stylesheet" href="assets/style.css">
${head}
</head>
<body>
<header class="top"><a class="brand" href="index.html"><img src="assets/logo.png" alt="${esc(cfg.name)}" width="300" height="300"></a>
<nav>${pages.filter((p) => p.menu === 'yes').map((p) => `<a href="${p.slug}.html">${esc(p.title)}</a>`).join('')}</nav></header>
<main>
${body}
</main>
<footer><span>© ${new Date().getFullYear()} ${esc(cfg.name)}</span>
<span>${pages.filter((p) => p.menu !== 'yes').map((p) => `<a href="${p.slug}.html">${esc(p.title)}</a>`).join(' ')}${gaId ? ' <button type="button" id="cookie-settings">Cookie settings</button>' : ''}</span></footer>
${gaBlock}
</body>
</html>`;
}

function row(p) {
  const t = minutes(p);
  return `<li data-cat="${esc(category(p))}" data-text="${esc([p.title, p.description, category(p), ...p.ingredients].join(' '))}">
<a href="${p.slug}.html">${p.image ? `<img src="${esc(imgSrc(p))}" alt="" loading="lazy">` : ''}
<span class="row-text"><strong>${esc(p.title)}</strong><span>${esc(p.description || '')}</span></span>
<span class="row-meta"><span>${esc(category(p))}</span>${t ? `<b>${fmtTime(t)}</b>` : ''}</span></a></li>`;
}

function indexPage() {
  const cats = [...new Set(posts.map(category))];
  const f = posts[0];
  const lead = f ? `<a class="lead" href="${f.slug}.html">
<span class="lead-text"><span>Newest</span><strong>${esc(f.title)}</strong><span>${esc(f.description || '')}</span></span>
${f.image ? `<img src="${esc(imgSrc(f))}" alt="">` : minutes(f) ? `<span class="lead-time"><b>${minutes(f)}</b> minutes</span>` : ''}</a>` : '';
  return `<h1 class="tagline">${esc(cfg.tagline)}</h1>
${lead}
<div class="tools"><input type="search" id="q" placeholder="Search a recipe or ingredient" aria-label="Search">
<div class="cats"><button type="button" data-c="" aria-pressed="true">All</button>${cats.map((c) => `<button type="button" data-c="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join('')}</div></div>
<ul class="list" id="list">${posts.map(row).join('\n')}</ul>
<p id="none" hidden>Nothing found. Try another word.</p>
<script>
(function () {
  var q = document.getElementById('q'), items = [].slice.call(document.querySelectorAll('#list > li'));
  var btns = [].slice.call(document.querySelectorAll('[data-c]')), cat = '';
  function norm(s) { return s.toLowerCase().replace(/[\\u064B-\\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي'); }
  function run() {
    var n = norm(q.value.trim()), shown = 0;
    items.forEach(function (li) {
      var ok = (!cat || li.dataset.cat === cat) && norm(li.dataset.text).indexOf(n) > -1;
      li.hidden = !ok; if (ok) shown++;
    });
    document.getElementById('none').hidden = shown > 0;
  }
  q.addEventListener('input', run);
  btns.forEach(function (b) { b.addEventListener('click', function () {
    cat = b.dataset.c;
    btns.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    run();
  }); });
})();
</script>`;
}

function postPage(p) {
  const facts = [
    p.prep && ['Prep', fmtTime(Number(p.prep))],
    p.cook && ['Cook', fmtTime(Number(p.cook))],
    p.servings && ['Serves', p.servings],
  ].filter(Boolean);
  const more = posts.filter((x) => x !== p).sort((a, b) => (category(b) === category(p)) - (category(a) === category(p))).slice(0, 3);
  return `<article>
<header class="post-head"><p>${esc(category(p))}, ${fmtDate(p.date)}</p>
<h1>${esc(p.title)}</h1>
${p.description ? `<p class="intro">${esc(p.description)}</p>` : ''}
${facts.length ? `<dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}</header>
${p.image ? `<img class="hero" src="${esc(imgSrc(p))}" alt="${esc(p.title)}">` : ''}
<div class="body">${p.html}</div>
</article>
${more.length ? `<section class="more"><h2>More to cook and read</h2><ul class="list">${more.map(row).join('')}</ul></section>` : ''}`;
}

function structured(p) {
  const image = p.image ? (/^https?:/.test(p.image) ? p.image : siteUrl && `${siteUrl}/${imgSrc(p)}`) : '';
  const base = { '@context': 'https://schema.org', datePublished: p.date, description: p.description, author: { '@type': 'Organization', name: cfg.name }, ...(image ? { image: [image] } : {}) };
  if (p.kind === 'article') return { ...base, '@type': 'Article', headline: p.title };
  return {
    ...base, '@type': 'Recipe', name: p.title, recipeCategory: category(p),
    ...(p.prep ? { prepTime: `PT${p.prep}M` } : {}), ...(p.cook ? { cookTime: `PT${p.cook}M` } : {}),
    ...(minutes(p) ? { totalTime: `PT${minutes(p)}M` } : {}), ...(p.servings ? { recipeYield: p.servings } : {}),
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
for (const p of pages) write(`${p.slug}.html`, layout({ title: p.title, description: p.description, file: `${p.slug}.html`, body: `<article><header class="post-head"><h1>${esc(p.title)}</h1></header><div class="body">${p.html}</div></article>` }));
write('404.html', layout({ title: 'Page not found', file: '404.html', head: '<meta name="robots" content="noindex">', body: '<h1 class="tagline">This page does not exist</h1><p><a href="index.html">Back to the recipes</a></p>' }).replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="/">'));
write('robots.txt', `User-agent: *\nAllow: /\n${siteUrl ? `Sitemap: ${siteUrl}/sitemap.xml\n` : ''}`);
if (siteUrl) write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', ...posts.map((p) => p.slug), ...pages.map((p) => p.slug)].map((u) => `<url><loc>${esc(siteUrl)}/${u}</loc></url>`).join('\n')}\n</urlset>\n`);

console.log(`Done: ${recipes.length} recipes, ${articles.length} articles. Google Analytics: ${gaId || 'off (add the ID in site.json)'}`);
