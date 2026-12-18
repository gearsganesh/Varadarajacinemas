// Writes one static page per film at movie/<slug>/index.html.
// The page carries the film's own title, description, preview image and structured data
// (for Google and link previews); its showtimes load live from /api/showtimes.

import fs from 'node:fs/promises';
import path from 'node:path';

const OUT = 'movie';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dur = m => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '');

function page(f) {
  const meta = [f.rating, dur(f.duration), (f.genres || []).join(', ')].filter(Boolean).join(' · ');
  const langs = (f.languages || []).join(', ');
  const desc = (f.synopsis || `${f.title} showtimes at Varadharaja Cinemas, Chitlapakkam, Chennai.`).slice(0, 300);
  const poster = f.poster && !f.poster.endsWith('placeholder.svg') ? f.poster : '';
  const shareImage = f.posterRemote || ''; // link previews need an absolute URL
  const ld = {
    '@context': 'https://schema.org', '@type': 'Movie', name: f.title,
    ...(shareImage && { image: shareImage }), ...(f.synopsis && { description: f.synopsis }),
    ...(f.duration && { duration: `PT${Math.floor(f.duration / 60)}H${f.duration % 60}M` }),
    ...(f.genres?.length && { genre: f.genres }), ...(f.releaseDate && { dateCreated: f.releaseDate }),
    ...(f.rating && { contentRating: f.rating }),
    ...(f.cast?.length && { actor: f.cast.map(name => ({ '@type': 'Person', name })) }),
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(f.title)} · Showtimes &amp; Tickets · Varadharaja Cinemas, Chitlapakkam</title>
<meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="#070707">
<meta property="og:type" content="video.movie">
<meta property="og:title" content="${esc(f.title)} at Varadharaja Cinemas">
<meta property="og:description" content="${esc(desc)}">
${shareImage ? `<meta property="og:image" content="${esc(shareImage)}">` : ''}
<link rel="icon" type="image/png" href="/assets/favicon-64.png">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700&family=Playfair+Display:ital,wght@0,500;0,600;1,500&family=Space+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/app.css">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
</head>
<body class="film-page" data-film="${esc(f.slug)}">
<div class="progress" aria-hidden="true"><i></i></div>
<div class="grain" aria-hidden="true"></div>

<nav class="nav scrolled" id="nav" aria-label="Primary">
  <a href="/" class="brand" aria-label="Varadharaja Cinemas home"><img class="logo" src="/assets/varadharaja-header-logo.png" alt="Varadharaja Cinemas" width="270" height="54"></a>
  <div class="nav-actions">
    <a class="btn" href="/#movies"><span>All films</span></a>
  </div>
</nav>

<main class="site-content">
  <header class="film-hero">
    ${poster ? `<div class="film-backdrop" style="background-image:url('${esc(poster)}')" aria-hidden="true"></div>` : ''}
    <div class="film-hero-inner">
      ${poster ? `<img class="film-poster" src="${esc(poster)}" alt="${esc(f.title)} poster" width="300" height="450">` : ''}
      <div class="film-head">
        <a class="crumb" href="/#movies">← Now showing</a>
        <h1>${esc(f.title)}</h1>
        <div class="film-meta">${esc(meta)}</div>
        ${langs ? `<div class="film-langs">${(f.languages || []).map(l => `<span class="badge">${esc(l)}</span>`).join('')}</div>` : ''}
        ${f.synopsis ? `<p class="film-synopsis">${esc(f.synopsis)}</p>` : ''}
        <div class="actions">
          <a class="primary" href="#showtimes"><span>Showtimes</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
          ${f.trailer ? `<button class="btn" type="button" data-trailer="${esc(f.trailer)}"><span>▶ Watch trailer</span></button>` : ''}
          <button class="btn" type="button" data-share><span>Share</span></button>
        </div>
      </div>
    </div>
  </header>

  <section class="section" id="showtimes">
    <div class="head"><div><div class="eyebrow">Book your seats</div><h2>Showtimes</h2><div class="sub" id="film-updated">Loading live schedule…</div></div></div>
    <div class="date-strip" id="date-strip" role="tablist" aria-label="Choose a date"></div>
    <div class="film-shows" id="film-shows"><div class="skeleton" style="height:180px"></div></div>
    <p class="fineprint">Seat status and prices come from TicketNew and refresh every 30 minutes. Booking opens on TicketNew.</p>
  </section>

  ${f.cast?.length ? `<section class="section">
    <div class="head"><div><div class="eyebrow">On screen</div><h2>Cast</h2></div></div>
    <ul class="cast">${f.cast.map(n => `<li><span aria-hidden="true">${esc(n.split(/\s+/).map(w => w[0]).slice(0, 2).join(''))}</span>${esc(n)}</li>`).join('')}</ul>
    ${f.crew?.length ? `<p class="crew">${f.crew.map(c => `${esc(c.role ? c.role + ': ' : '')}${esc(c.name)}`).join(' · ')}</p>` : ''}
  </section>` : ''}

  <footer class="footer">
    <div><b>VARADHARAJA CINEMAS</b><br>190/2B, 1st Main Road, Jothi Nagar, Chitlapakkam, Chennai 600064</div>
    <nav aria-label="Footer"><a href="/#movies">Movies</a> · <a href="/#experience">Experience</a> · <a href="/#abinta">Abinta</a> · <a href="/#contact">Contact</a></nav>
    <div><a href="tel:+914422231290">044 2223 1290</a></div>
  </footer>
</main>

<dialog class="modal trailer-modal" id="trailer-modal" aria-label="Trailer">
  <div class="trailer-frame"><button class="modal-close" type="button" aria-label="Close" data-close>×</button><div id="trailer-slot"></div></div>
</dialog>
<div class="toast" id="toast" role="status" aria-live="polite"></div>

<script src="/assets/shared.js"></script>
<script src="/assets/film.js" defer></script>
<script type="module" src="/assets/global-cinematic-wave.js"></script>
</body>
</html>
`;
}

export async function buildFilmPages(data) {
  const films = Object.values(data?.films ?? {});
  if (!films.length) return;
  await fs.mkdir(OUT, { recursive: true });
  const keep = new Set();
  for (const f of films) {
    if (!f.slug) continue;
    keep.add(f.slug);
    const dir = path.join(OUT, f.slug);
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'index.html');
    const html = page(f);
    const old = await fs.readFile(file, 'utf8').catch(() => '');
    if (old !== html) await fs.writeFile(file, html);
  }
  // films no longer showing: remove their pages
  for (const name of await fs.readdir(OUT)) {
    if (!keep.has(name)) await fs.rm(path.join(OUT, name), { recursive: true, force: true });
  }
}

// Run directly: node scripts/build-film-pages.mjs
if (import.meta.url === `file://${process.argv[1]}`) {
  const data = JSON.parse(await fs.readFile('showtimes.json', 'utf8'));
  await buildFilmPages(data);
  console.log('Film pages written');
}
