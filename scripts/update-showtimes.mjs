// Updates showtimes.json (and the film pages) from the cinema's TicketNew page.
//
// TicketNew's page embeds its full schedule as JSON (__NEXT_DATA__): every show with its own
// session id, seat availability and prices, for each bookable date. We read that directly.
// If it can't be read, we fall back to the older text scraper (update-showtimes-jina.mjs),
// which only knows today's shows.

import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { buildFilmPages } from './build-film-pages.mjs';

const CINEMA_ID = 1037507;
const SOURCE = `https://ticketnew.com/movies/chennai/varadaraja-cinemas-4k-rgb-laser-dolby-atmos-chennai-c/${CINEMA_ID}`;
const THEATRE = 'Varadaraja Cinemas 4K RGB Laser Dolby Atmos, Chennai';
const ADDRESS = '190/2B, 1st Main Rd, Jothi Nagar, Chitlapakkam, Chennai, Tamil Nadu 600064, India';
const PLACEHOLDER = '/assets/posters/placeholder.svg';
const MAX_DAYS = 7;
const DETAILS_REFRESH_HOURS = 24;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const slug = v => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function istToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

async function fetchNextData(url) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'en-IN,en;q=0.9' } });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const html = await res.text();
      const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      if (!m) throw new Error(`No __NEXT_DATA__ in ${url}`);
      return JSON.parse(m[1]);
    } catch (e) { lastErr = e; await sleep(1500 * attempt); }
  }
  throw lastErr;
}

// Find the cinemaSessions entry for one date, wherever TicketNew keeps it this week.
function sessionsBlock(next, date) {
  const key = `${CINEMA_ID}${date}`;
  const pp = next?.props?.pageProps ?? {};
  const direct = pp.initialState?.movies?.cinemaSessions?.[key] ?? pp.data?.serverState?.cinemaSessions?.[key];
  if (direct) return direct;
  const stack = [pp];
  while (stack.length) {
    const o = stack.pop();
    if (!o || typeof o !== 'object') continue;
    if (o[key]?.arrangedSessions) return o[key];
    stack.push(...Object.values(o));
  }
  return null;
}

// TicketNew showTime is UTC ("2026-12-19T00:30"); the cinema runs on India time.
function istClock(showTime) {
  const d = new Date(showTime + 'Z');
  return d.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).replace(/\u202f/g, ' ');
}

function bookingUrl(s, date) {
  const fid = String(s.fid).toLowerCase(), mid = String(s.mid).toLowerCase();
  return `https://ticketnew.com/movies/seat-layout/${fid}?encsessionid=${s.cid ?? CINEMA_ID}-${s.sid}-${mid}-${fid}` +
    `&fromdate=${date}&freeseating=false&fromsessions=true&type=CINEMAS`;
}

function toShow(s, date) {
  const prices = [...new Set((s.areas ?? []).map(a => a.price).filter(p => typeof p === 'number'))].sort((a, b) => a - b);
  const classes = (s.areas ?? []).map(a => ({ label: a.label, price: a.price, available: a.sAvail ?? null, total: a.sTotal ?? null }))
    .filter((a, i, arr) => arr.findIndex(b => b.label === a.label && b.price === a.price) === i);
  return {
    time: istClock(s.showTime),
    startsAt: new Date(s.showTime + 'Z').toISOString(),
    audi: s.audi || '',
    status: { G: 'available', Y: 'filling', O: 'filling', R: 'almost-full' }[s.statusColor] ?? 'available',
    seatsAvailable: s.avail ?? null,
    seatsTotal: s.total ?? null,
    prices,
    classes,
    subtitle: s.subtitle || null,
    bookingUrl: bookingUrl(s, date),
  };
}

function parseDay(block, date) {
  const films = [];
  const versions = [];
  for (const group of block.arrangedSessions ?? []) {
    const f = group.data ?? {};
    const title = f.label || f.name || group.entityName;
    if (!title) continue;
    films.push({
      contentId: f.contentId ?? group.entityCode,
      title,
      rating: f.censor || '',
      duration: f.duration || null,
      genres: f.grn || f.genre || [],
      releaseDate: f.releaseDate || null,
      languages: (f.languages || f.lang || '').split(',').map(x => x.trim()).filter(Boolean),
      remotePoster: f.appImgPath || null,
      bookingStatus: f.bookingStatus || null,
    });
    const byVersion = new Map();
    for (const s of group.sessions ?? []) {
      const k = `${s.lang}|${s.scrnFmt || ''}`;
      if (!byVersion.has(k)) byVersion.set(k, []);
      byVersion.get(k).push(s);
    }
    for (const [k, list] of byVersion) {
      const [language, format] = k.split('|');
      list.sort((a, b) => a.showTime.localeCompare(b.showTime));
      versions.push({
        title, contentId: f.contentId ?? group.entityCode, slug: slug(title),
        rating: f.censor || '', language, format,
        showtimes: list.map(s => toShow(s, date)),
      });
    }
  }
  return { films, versions };
}

async function savePoster(url, name) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!r.ok) return null;
    const type = (r.headers.get('content-type') || '').split(';')[0].toLowerCase();
    if (!type.startsWith('image/')) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 8000) return null;
    const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
    await fs.mkdir('assets/posters', { recursive: true });
    await fs.writeFile(`assets/posters/${name}.${ext}`, buf);
    return `/assets/posters/${name}.${ext}`;
  } catch { return null; }
}

// Synopsis, trailers and cast from the film's TicketNew detail page.
async function fetchDetails(film) {
  const url = `https://ticketnew.com/movies/${slug(film.title)}-movie-detail-${film.contentId}`;
  const next = await fetchNextData(url);
  let synopsis = '', videos = [], cast = [], crew = [];
  const stack = [next?.props?.pageProps];
  while (stack.length) {
    const o = stack.pop();
    if (!o || typeof o !== 'object') continue;
    if (!synopsis && typeof o.summary === 'string' && o.summaryHeader) synopsis = o.summary;
    if (!videos.length && Array.isArray(o.videoData)) videos = o.videoData;
    if (!cast.length && Array.isArray(o.castData)) cast = o.castData;
    if (!crew.length && Array.isArray(o.crewData)) crew = o.crewData;
    stack.push(...Object.values(o));
  }
  const yt = v => (String(v?.videoUrl || '').match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/) || [])[1];
  const trailers = videos.map(v => ({ id: yt(v), title: v.title || '' })).filter(v => v.id);
  // prefer an English/original trailer, then the first one
  const trailer = trailers.find(t => !/hindi|telugu|kannada|malayalam|tamil/i.test(t.title)) || trailers[0] || null;
  return {
    detailUrl: url,
    synopsis,
    trailer: trailer?.id || null,
    cast: cast.slice(0, 8).map(c => c.name).filter(Boolean),
    crew: crew.slice(0, 4).map(c => ({ name: c.name, role: c.role || c.designation || '' })).filter(c => c.name),
    detailsUpdatedAt: new Date().toISOString(),
  };
}

async function main() {
  const prev = await fs.readFile('showtimes.json', 'utf8').then(JSON.parse).catch(() => ({}));
  const prevFilms = prev.films ?? {};

  const today = istToday();
  const first = await fetchNextData(`${SOURCE}?fromdate=${today}`);
  const firstBlock = sessionsBlock(first, today);
  const dates = (firstBlock?.data?.sessionDates ?? [today]).filter(d => d >= today).slice(0, MAX_DAYS);
  if (!dates.length) throw new Error('TicketNew listed no session dates');

  const days = [];
  const filmInfo = new Map();
  for (const date of dates) {
    const block = date === today && firstBlock ? firstBlock : sessionsBlock(await fetchNextData(`${SOURCE}?fromdate=${date}`), date);
    if (!block) { console.warn(`No sessions block for ${date}`); continue; }
    const { films, versions } = parseDay(block, date);
    for (const f of films) if (!filmInfo.has(f.contentId)) filmInfo.set(f.contentId, f);
    if (versions.length) days.push({ date, movies: versions });
    await sleep(600);
  }
  if (!days.length || !days[0].movies.length) throw new Error('TicketNew data had no shows');

  // Film records: poster (cached locally) and details (refreshed daily).
  const films = {};
  for (const f of filmInfo.values()) {
    const key = slug(f.title);
    const old = prevFilms[key] ?? {};
    let poster = old.poster && old.poster !== PLACEHOLDER && existsSync('.' + old.poster) ? old.poster : null;
    if (!poster) {
      const legacy = (prev.movies ?? []).find(m => slug(m.title) === key && m.poster && m.poster !== PLACEHOLDER && existsSync('.' + m.poster));
      poster = legacy?.poster ?? null;
    }
    if (!poster && f.remotePoster) poster = await savePoster(f.remotePoster, key);
    let details = { detailUrl: old.detailUrl, synopsis: old.synopsis, trailer: old.trailer, cast: old.cast, crew: old.crew, detailsUpdatedAt: old.detailsUpdatedAt };
    const age = Date.now() - Date.parse(old.detailsUpdatedAt || 0);
    if (!(age < DETAILS_REFRESH_HOURS * 3600e3)) {
      try { details = await fetchDetails(f); await sleep(600); }
      catch (e) { console.warn(`Details failed for ${f.title}: ${e.message}`); }
    }
    films[key] = {
      slug: key, contentId: f.contentId, title: f.title, rating: f.rating, duration: f.duration,
      genres: f.genres, languages: f.languages, releaseDate: f.releaseDate, bookingStatus: f.bookingStatus,
      poster: poster || PLACEHOLDER, posterRemote: f.remotePoster || old.posterRemote || null, ...details,
    };
  }

  // Older clients read `movies` (today's list) with a poster on each entry.
  for (const day of days) for (const m of day.movies) m.poster = films[m.slug]?.poster || PLACEHOLDER;

  const payload = {
    source: SOURCE, theatre: THEATRE, address: ADDRESS,
    sourceMode: 'ticketnew-data',
    fetchedAt: new Date().toISOString(),
    dataDate: days[0].date,
    refreshIntervalMinutes: 30,
    days,
    films,
    movies: days[0].movies.map(m => ({ ...m, bookingUrl: SOURCE })),
  };
  await fs.writeFile('showtimes.json.tmp', JSON.stringify(payload, null, 2) + '\n');
  await fs.rename('showtimes.json.tmp', 'showtimes.json');
  await buildFilmPages(payload);

  console.log(`Published ${days.length} day(s), ${Object.keys(films).length} films`);
  for (const d of days) console.log(`- ${d.date}: ${d.movies.reduce((n, m) => n + m.showtimes.length, 0)} shows`);
}

main().catch(err => {
  console.error('TicketNew data read failed, falling back to the text scraper:', err);
  try {
    execFileSync(process.execPath, ['scripts/update-showtimes-jina.mjs'], { stdio: 'inherit' });
  } catch {
    process.exit(1); // both sources failed: GitHub emails the repo owner about the failed run
  }
});
