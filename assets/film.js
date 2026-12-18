/* Film page: live showtimes for one film, by date. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const slug = document.body.dataset.film;
  let data = null, dayIdx = 0;

  const filmDays = () => data.days
    .map(d => ({ date: d.date, versions: d.movies.filter(m => m.slug === slug) }))
    .filter(d => d.versions.length);

  function render() {
    const days = filmDays();
    const strip = $('#date-strip'), box = $('#film-shows');
    const info = data.films[slug] || {};
    const upd = data.fetchedAt ? new Date(data.fetchedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
    $('#film-updated').innerHTML = VC.isStale(data)
      ? `<span class="stale-note">Schedule last updated ${Math.floor(VC.hoursOld(data))} hours ago. Please confirm on <a href="${VC.BOOK}" target="_blank" rel="noopener">TicketNew</a>.</span>`
      : `Live from TicketNew${upd ? ` · Updated ${upd}` : ''}`;
    if (!days.length) {
      strip.hidden = true;
      box.innerHTML = `<div class="empty"><h3>No shows scheduled right now</h3><p>This film has no bookable shows at the moment.</p><a class="btn" href="/#movies"><span>See what's showing →</span></a></div>`;
      return;
    }
    dayIdx = Math.min(dayIdx, days.length - 1);
    strip.hidden = days.length < 2;
    strip.innerHTML = days.map((d, i) => {
      const l = VC.dayLabel(d.date);
      const n = d.versions.reduce((a, v) => a + v.showtimes.length, 0);
      return `<button role="tab" aria-selected="${i === dayIdx}" data-day="${i}"><b>${VC.esc(l.top)}</b><span>${VC.esc(l.bottom)}</span><small>${n} ${n === 1 ? 'show' : 'shows'}</small></button>`;
    }).join('');
    const day = days[dayIdx];
    const tc = VC.timeContext(day.date);
    box.innerHTML = day.versions.map(v => {
      const shows = v.showtimes.filter(s => !VC.isPast(s, tc));
      if (!shows.length) return '';
      return `<div class="lang-block"><span>${VC.esc(v.language)}${v.format ? ' · ' + VC.esc(v.format) : ''}</span>${shows.map(s => VC.showRow(s, { show: s, day: day.date, film: info, version: v, tc })).join('')}</div>`;
    }).join('') || `<div class="empty"><h3>All of today's shows have started</h3><p>Pick another date above.</p></div>`;
  }

  async function load() {
    try { data = await VC.loadSchedule(); render(); }
    catch (e) {
      console.error(e);
      if (!data) $('#film-shows').innerHTML = `<div class="empty"><h3>Live schedule temporarily unavailable</h3><a class="btn" href="${VC.BOOK}" target="_blank" rel="noopener"><span>View showtimes on TicketNew →</span></a></div>`;
    }
  }

  $('#date-strip').addEventListener('click', e => {
    const b = e.target.closest('[data-day]'); if (!b) return;
    dayIdx = +b.dataset.day; render();
  });
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-trailer]');
    if (t) VC.openTrailer(t.dataset.trailer);
    if (e.target.closest('[data-share]')) {
      const title = document.querySelector('h1')?.textContent || 'This film';
      VC.share({ title, text: `${title} at Varadharaja Cinemas, Chitlapakkam`, url: location.pathname });
    }
  });
  VC.bindTrailerModal();

  const prog = document.querySelector('.progress i');
  addEventListener('scroll', () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    prog.style.setProperty('--p', h > 0 ? scrollY / h : 0);
  }, { passive: true });

  VC.registerSW();
  load();
  setInterval(load, 10 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  // keep "past" shows in step with the clock
  setInterval(() => { if (data && !document.hidden) render(); }, 60 * 1000);
})();
