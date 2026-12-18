/* Helpers shared by the home page (app.js) and the film pages (film.js). */
window.VC = (() => {
  'use strict';
  const BOOK = 'https://ticketnew.com/movies/chennai/varadaraja-cinemas-4k-rgb-laser-dolby-atmos-chennai-c/1037507';
  const PLACEHOLDER = '/assets/posters/placeholder.svg';
  const STALE_HOURS = 3;

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = v => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

  /* ---------- India time ---------- */
  function istNow() {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const g = t => p.find(x => x.type === t)?.value;
    return { iso: `${g('year')}-${g('month')}-${g('day')}`, min: +g('hour') * 60 + +g('minute'), sec: +g('second') };
  }
  const isoShift = (iso, days) => new Date(Date.parse(iso + 'T12:00:00Z') + days * 864e5).toISOString().slice(0, 10);
  // minutes since midnight of the schedule day; shows before 5 AM count as the same night
  function toMin(t) {
    const m = String(t).match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (!m) return NaN;
    let h = +m[1] % 12; if (/pm/i.test(m[3])) h += 12;
    const v = h * 60 + +m[2];
    return v < 300 ? v + 1440 : v;
  }
  const prettyDate = (iso, o = { weekday: 'long', day: 'numeric', month: 'long' }) => {
    try { return new Date(iso + 'T12:00:00+05:30').toLocaleDateString('en-IN', o); } catch { return iso; }
  };
  function dayLabel(iso) {
    const t = istNow().iso;
    if (iso === t) return { top: 'Today', bottom: prettyDate(iso, { day: 'numeric', month: 'short' }) };
    if (iso === isoShift(t, 1)) return { top: 'Tomorrow', bottom: prettyDate(iso, { day: 'numeric', month: 'short' }) };
    return { top: prettyDate(iso, { weekday: 'short' }), bottom: prettyDate(iso, { day: 'numeric', month: 'short' }) };
  }
  /* Past shows only exist on today's schedule; after midnight the previous night's late shows still count. */
  function timeContext(dayIso) {
    const now = istNow();
    if (!dayIso || dayIso > now.iso) return { mode: 'future', nowMin: -1, sec: now.sec };
    if (dayIso === now.iso) return { mode: 'today', nowMin: now.min, sec: now.sec };
    if (now.min < 300 && dayIso === isoShift(now.iso, -1)) return { mode: 'today', nowMin: now.min + 1440, sec: now.sec };
    return { mode: 'stale', nowMin: -1, sec: now.sec };
  }
  const isPast = (show, tc) => tc.mode === 'today' && toMin(show.time) <= tc.nowMin;
  const fmtDur = m => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '');

  /* ---------- data ---------- */
  async function fetchJSON(url) {
    const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'ts=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    if (!Array.isArray(d.movies) || !d.movies.length) throw new Error('empty schedule');
    return d;
  }
  async function loadSchedule() {
    let d;
    try { d = await fetchJSON('/api/showtimes'); } catch { d = await fetchJSON('/showtimes.json'); }
    return normalize(d);
  }
  // Works with both the multi-day format and the older today-only format.
  function normalize(d) {
    const days = Array.isArray(d.days) && d.days.length ? d.days : [{ date: d.dataDate, movies: d.movies }];
    const films = d.films || {};
    for (const day of days) for (const m of day.movies) {
      m.slug = m.slug || slug(m.title);
      if (!films[m.slug]) films[m.slug] = { slug: m.slug, title: m.title, rating: m.rating, poster: m.poster, legacy: true };
    }
    const today = istNow().iso;
    // drop days that are fully in the past (e.g. an old cached file)
    const live = days.filter(x => x.date >= isoShift(today, -1));
    return { ...d, days: live.length ? live : days, films };
  }
  const posterOf = f => (f?.poster && f.poster !== PLACEHOLDER ? f.poster : '');
  const hasPage = f => !!(f && !f.legacy && f.contentId);
  const filmUrl = f => `/movie/${f.slug}/`;
  const hoursOld = d => (d?.fetchedAt ? (Date.now() - Date.parse(d.fetchedAt)) / 36e5 : 0);
  const isStale = d => hoursOld(d) > STALE_HOURS;

  /* ---------- shows ---------- */
  function status(show) {
    switch (show.status) {
      case 'almost-full': return { cls: 'st-red', label: 'Almost full' };
      case 'filling': return { cls: 'st-amber', label: 'Filling fast' };
      case 'available': return { cls: 'st-green', label: 'Available' };
      default: return { cls: '', label: '' };
    }
  }
  function priceText(show) {
    const p = show.prices || [];
    if (!p.length) return '';
    return p[0] === p[p.length - 1] ? `₹${p[0]}` : `₹${p[0]}–${p[p.length - 1]}`;
  }
  function seatsText(show) {
    return show.seatsAvailable != null && show.seatsTotal ? `${show.seatsAvailable} of ${show.seatsTotal} seats left` : '';
  }
  const bookUrl = show => show.bookingUrl && show.bookingUrl.includes('seat-layout') ? show.bookingUrl : BOOK;

  /* ---------- share & calendar ---------- */
  async function share({ title, text, url }) {
    const full = new URL(url || location.href, location.origin).href;
    if (navigator.share) {
      try { await navigator.share({ title, text, url: full }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    window.open('https://wa.me/?text=' + encodeURIComponent(`${text}\n${full}`), '_blank', 'noopener');
  }
  function showStart(show, dayIso) {
    if (show.startsAt) return new Date(show.startsAt);
    const m = toMin(show.time);
    return new Date(Date.parse(dayIso + 'T00:00:00+05:30') + m * 60e3);
  }
  function downloadIcs(show, dayIso, film, version) {
    const start = showStart(show, dayIso);
    const end = new Date(start.getTime() + ((film?.duration || 150) + 15) * 60e3);
    const f = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Varadharaja Cinemas//Showtimes//EN', 'BEGIN:VEVENT',
      `UID:${f(start)}-${slug(film?.title || 'show')}@varadharaja`, `DTSTAMP:${f(new Date())}`,
      `DTSTART:${f(start)}`, `DTEND:${f(end)}`,
      `SUMMARY:${(film?.title || 'Movie')} at Varadharaja Cinemas`,
      `DESCRIPTION:${[version?.language, version?.format, show.audi].filter(Boolean).join(' · ')}\\nBook: ${bookUrl(show)}`,
      'LOCATION:Varadharaja Cinemas\\, 190/2B 1st Main Road\\, Jothi Nagar\\, Chitlapakkam\\, Chennai 600064',
      'BEGIN:VALARM', 'TRIGGER:-PT60M', 'ACTION:DISPLAY', 'DESCRIPTION:Movie in 1 hour', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
    a.download = `${slug(film?.title || 'movie')}-${show.time.replace(/\W+/g, '')}.ics`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ---------- show rows (dialog + film pages) ---------- */
  const rows = new Map();
  // One bookable show: time, screen, seat status, price, Book and Add to calendar.
  function showRow(show, ctx) {
    const id = rows.size; rows.set(id, ctx);
    const st = status(show), price = priceText(show), seats = seatsText(show);
    const past = ctx.tc && isPast(show, ctx.tc);
    return `<div class="show-row${past ? ' past' : ''}">
      <div class="sr-time"><b>${esc(show.time)}</b><span>${esc(show.audi || '')}</span></div>
      <div class="sr-info">${st.label ? `<span class="st ${st.cls}">${st.label}</span>` : ''}${seats ? `<small>${esc(seats)}</small>` : ''}${price ? `<small class="price">${esc(price)}</small>` : ''}</div>
      <div class="sr-act">
        <button class="icon-btn" type="button" data-ics="${id}" aria-label="Add ${esc(show.time)} to calendar" title="Add to calendar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/></svg></button>
        ${past ? '<span class="sr-done">Started</span>' : `<a class="book-sm" href="${esc(bookUrl(show))}" target="_blank" rel="noopener">Book</a>`}
      </div>
    </div>`;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-ics]'); if (!b) return;
    const c = rows.get(+b.dataset.ics); if (!c) return;
    downloadIcs(c.show, c.day, c.film, c.version);
    toast('Calendar event downloaded ✓');
  });

  /* ---------- trailer ---------- */
  function openTrailer(id) {
    const dlg = document.getElementById('trailer-modal');
    if (!dlg || !id) return;
    document.getElementById('trailer-slot').innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0" title="Trailer" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
    dlg.showModal();
    document.body.classList.add('modal-open');
  }
  function bindTrailerModal() {
    const dlg = document.getElementById('trailer-modal');
    if (!dlg) return;
    dlg.addEventListener('close', () => { document.getElementById('trailer-slot').innerHTML = ''; if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open'); });
    dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
  }

  /* ---------- misc ---------- */
  let toastT;
  function toast(msg) {
    const el = document.getElementById('toast'); if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function registerSW() {
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
    }
  }

  return { BOOK, showRow, esc, slug, istNow, toMin, prettyDate, dayLabel, timeContext, isPast, fmtDur, loadSchedule, normalize, posterOf, hasPage, filmUrl, hoursOld, isStale, status, priceText, seatsText, bookUrl, share, downloadIcs, openTrailer, bindTrailerModal, toast, registerSW };
})();
