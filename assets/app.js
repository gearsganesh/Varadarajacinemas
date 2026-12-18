/* Varadharaja Cinemas: live schedule + interactions */
(() => {
  'use strict';

  const BOOK = 'https://ticketnew.com/movies/chennai/varadaraja-cinemas-4k-rgb-laser-dolby-atmos-chennai-c/1037507';
  const PLACEHOLDER = '/assets/posters/placeholder.svg';
  const ADDRESS = 'Varadharaja Cinemas, 190/2B, 1st Main Road, Jothi Nagar, Chitlapakkam, Chennai 600064';
  const SHOW_LEN = 165; // assumed show length in minutes, for the timeline and "now playing"
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- time helpers (always India time) ---------- */
  function istNow() {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const g = t => p.find(x => x.type === t)?.value;
    return { iso: `${g('year')}-${g('month')}-${g('day')}`, min: +g('hour') * 60 + +g('minute'), sec: +g('second') };
  }
  function toMin(t) {
    const m = String(t).match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (!m) return NaN;
    let h = +m[1] % 12; if (/pm/i.test(m[3])) h += 12;
    let v = h * 60 + +m[2];
    if (v < 5 * 60) v += 1440; // shows after midnight belong to the same schedule day
    return v;
  }
  const slotOf = m => { const x = m % 1440; return x < 720 ? 'morning' : x < 960 ? 'afternoon' : x < 1200 ? 'evening' : 'night'; };
  const fmtCountdown = mins => mins >= 60 ? `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m` : `${mins} min`;
  const prettyDate = iso => { try { return new Date(iso + 'T12:00:00+05:30').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }); } catch { return iso; } };

  /* ---------- state ---------- */
  const state = { data: null, films: [], lang: 'all', slot: 'all', hidePast: true, view: 'cards', sig: '' };

  function groupFilms(movies) {
    const map = new Map();
    for (const m of movies) {
      const key = m.title.trim().toLowerCase();
      if (!map.has(key)) map.set(key, { title: m.title, rating: m.rating, poster: m.poster && m.poster !== PLACEHOLDER ? m.poster : '', versions: [] });
      const f = map.get(key);
      if (!f.poster && m.poster && m.poster !== PLACEHOLDER) f.poster = m.poster;
      f.versions.push({
        language: m.language || '', format: m.format || '',
        shows: (m.showtimes || []).map(s => ({ time: s.time, audi: s.audi || '', min: toMin(s.time) })).filter(s => !isNaN(s.min)).sort((a, b) => a.min - b.min)
      });
    }
    return [...map.values()];
  }

  /* Which shows are in the past, and which is the next one? */
  function timeContext() {
    const now = istNow();
    const d = state.data?.dataDate;
    let mode = 'today';
    if (!d || d > now.iso) mode = 'future'; else if (d < now.iso) mode = 'stale';
    // after midnight, the previous day's schedule still has its late-night shows running
    let nowMin = now.min;
    if (mode === 'stale' && now.min < 300) { const y = new Date(Date.now() - 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); if (y === d) { mode = 'today'; nowMin = now.min + 1440; } }
    return { mode, nowMin, sec: now.sec };
  }
  const isPast = (s, tc) => tc.mode === 'today' && s.min <= tc.nowMin;

  function allShows() {
    const out = [];
    for (const f of state.films) for (const v of f.versions) for (const s of v.shows) out.push({ film: f, v, s });
    return out.sort((a, b) => a.s.min - b.s.min);
  }
  function nextShow(tc) {
    if (tc.mode !== 'today') return null;
    return allShows().find(x => x.s.min > tc.nowMin) || null;
  }

  /* ---------- data ---------- */
  async function fetchJSON(url) {
    const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'ts=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    if (!Array.isArray(d.movies) || !d.movies.length) throw new Error('empty schedule');
    return d;
  }
  async function load() {
    try {
      let d;
      try { d = await fetchJSON('/api/showtimes'); } catch { d = await fetchJSON('/showtimes.json'); }
      state.data = d;
      state.films = groupFilms(d.movies);
      buildLangFilter();
      renderAll(true);
    } catch (e) {
      console.error('Cinema schedule:', e);
      if (!state.data) renderError();
    }
  }

  /* ---------- rendering ---------- */
  function renderError() {
    $('#movie-grid').innerHTML = `<div class="empty"><h3>Live schedule temporarily unavailable</h3><p>Please check TicketNew for today's movies and showtimes.</p><a class="btn" href="${BOOK}" target="_blank" rel="noopener"><span>View live showtimes →</span></a></div>`;
    $('#schedule-date').textContent = 'Live schedule connection unavailable';
    $('#hero-status').textContent = 'Showtimes on TicketNew';
    $('.chip .pulse')?.classList.add('off');
  }

  function buildLangFilter() {
    const langs = [...new Set(state.films.flatMap(f => f.versions.map(v => v.language)).filter(Boolean))];
    if (state.lang !== 'all' && !langs.includes(state.lang)) state.lang = 'all';
    const g = $('[data-filter="lang"]');
    g.innerHTML = `<button class="fchip${state.lang === 'all' ? ' active' : ''}" data-value="all">All languages</button>` +
      langs.map(l => `<button class="fchip${state.lang === l ? ' active' : ''}" data-value="${esc(l)}">${esc(l)}</button>`).join('');
  }

  function visibleShows(v, tc) {
    return v.shows.filter(s => (state.slot === 'all' || slotOf(s.min) === state.slot) && (!state.hidePast || !isPast(s, tc)));
  }

  function chip(s, tc, next) {
    const past = isPast(s, tc);
    const cls = 'time' + (past ? ' past' : '') + (next && next.s === s ? ' next' : '');
    return `<a class="${cls}" href="${BOOK}" target="_blank" rel="noopener" aria-label="Book ${esc(s.time)}${s.audi ? ', ' + esc(s.audi) : ''}">${esc(s.time)}${s.audi ? `<em>${esc(s.audi.replace(/audi\s*/i, 'AUDI '))}</em>` : ''}</a>`;
  }

  function renderCards(tc, next, animate) {
    const grid = $('#movie-grid');
    const cards = [];
    state.films.forEach((f, idx) => {
      const versions = f.versions.filter(v => state.lang === 'all' || v.language === state.lang)
        .map(v => ({ v, shows: visibleShows(v, tc) })).filter(x => x.shows.length);
      if (!versions.length) return;
      const formats = [...new Set(f.versions.map(v => v.format).filter(Boolean))];
      const upcoming = tc.mode === 'today' ? f.versions.flatMap(v => v.shows).filter(s => s.min > tc.nowMin).sort((a, b) => a.min - b.min)[0] : null;
      const soon = upcoming && upcoming.min - tc.nowMin <= 90 ? `<span class="badge soon">In ${fmtCountdown(upcoming.min - tc.nowMin)}</span>` : '';
      cards.push(`<article class="card movie spot" tabindex="0" role="button" aria-label="${esc(f.title)}: showtimes" data-film="${idx}" style="--i:${cards.length}">
        <div class="poster">
          ${f.poster ? `<img src="${esc(f.poster)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}
          <div class="glare"></div>
          <div class="badges">${formats.map(x => `<span class="badge fmt">${esc(x)}</span>`).join('')}${f.rating ? `<span class="badge">${esc(f.rating)}</span>` : ''}${soon}</div>
          <div class="poster-title">${esc(f.title)}</div>
        </div>
        <div class="movie-info">
          ${versions.map(({ v, shows }) => `<div class="lang-block"><span>${esc(v.language)}${v.format ? ' · ' + esc(v.format) : ''}</span><div class="showtimes">${shows.map(s => chip(s, tc, next)).join('')}</div></div>`).join('')}
        </div>
      </article>`);
    });
    grid.classList.toggle('no-anim', !animate);
    grid.innerHTML = cards.length ? cards.join('') : `<div class="empty"><h3>No shows match these filters</h3><p>${state.hidePast && tc.mode === 'today' ? "Today's shows in this slot may be over. Try another time or language, or check tomorrow's schedule on TicketNew." : 'Try another time or language.'}</p><a class="btn" href="${BOOK}" target="_blank" rel="noopener"><span>See all dates on TicketNew →</span></a></div>`;
    if (!animate) $$('.movie', grid).forEach(c => (c.style.animation = 'none'));
  }

  function renderTimeline(tc) {
    const wrap = $('#timeline');
    const rows = new Map();
    for (const x of allShows()) {
      if (state.lang !== 'all' && x.v.language !== state.lang) continue;
      if (state.slot !== 'all' && slotOf(x.s.min) !== state.slot) continue;
      const a = (x.s.audi || 'AUDI ?').toUpperCase().replace(/\s+/, ' ');
      if (!rows.has(a)) rows.set(a, []);
      rows.get(a).push(x);
    }
    if (!rows.size) { wrap.innerHTML = '<div class="empty"><h3>No shows match these filters</h3></div>'; return; }
    const audis = [...rows.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const mins = [...rows.values()].flat().map(x => x.s.min);
    const start = Math.floor(Math.min(...mins) / 60) * 60;
    const end = Math.ceil((Math.max(...mins) + SHOW_LEN) / 60) * 60;
    const pct = m => ((m - start) / (end - start)) * 100;
    let hours = '';
    for (let h = start; h <= end; h += 60) {
      const hh = (h / 60) % 24, lbl = hh === 0 ? '12 AM' : hh === 12 ? '12 PM' : hh > 12 ? `${hh - 12} PM` : `${hh} AM`;
      hours += `<span style="left:${pct(h)}%">${lbl}</span>`;
    }
    const rowHtml = audis.map(a => {
      const list = rows.get(a).sort((p, q) => p.s.min - q.s.min);
      return `<div class="tl-row"><div class="tl-label">${esc(a)}</div><div class="tl-track">${list.map((x, i) => {
        const nxt = list[i + 1]?.s.min ?? Infinity;
        const len = Math.max(40, Math.min(SHOW_LEN, nxt - x.s.min - 8));
        const fi = state.films.indexOf(x.film);
        return `<button class="tl-show${isPast(x.s, tc) ? ' past' : ''}" data-film="${fi}" style="left:${pct(x.s.min)}%;width:${pct(x.s.min + len) - pct(x.s.min)}%" title="${esc(x.film.title)} · ${esc(x.v.language)} ${esc(x.v.format)} · ${esc(x.s.time)}"><b>${esc(x.film.title)}</b><small>${esc(x.s.time)} · ${esc(x.v.language)}</small></button>`;
      }).join('')}</div></div>`;
    }).join('');
    const now = tc.mode === 'today' && tc.nowMin >= start && tc.nowMin <= end ? `<div class="tl-now" style="left:calc(92px + (100% - 92px) * ${pct(tc.nowMin) / 100})"></div>` : '';
    wrap.innerHTML = `<div class="tl-inner"><div class="tl-hours">${hours}</div>${rowHtml}${now}</div>`;
  }

  function renderHero(tc, next) {
    const d = state.data;
    const shows = allShows();
    const left = tc.mode === 'today' ? shows.filter(x => x.s.min > tc.nowMin).length : shows.length;
    $('.chip .pulse')?.classList.toggle('off', tc.mode !== 'today');
    $('#hero-status').textContent = tc.mode === 'stale'
      ? `Schedule for ${prettyDate(d.dataDate)}`
      : `Live · ${state.films.length} films · ${left} ${left === 1 ? 'show' : 'shows'} ${tc.mode === 'today' ? 'left today' : 'scheduled'}`;
    const upd = d.fetchedAt ? new Date(d.fetchedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
    $('#schedule-date').textContent = `${prettyDate(d.dataDate)}${upd ? ` · Updated ${upd}` : ''}`;

    const box = $('#next-show');
    if (next) {
      box.hidden = false;
      box.dataset.film = state.films.indexOf(next.film);
      $('#ns-title').textContent = next.film.title;
      $('#ns-meta').textContent = `${next.s.time} · ${next.v.language}${next.v.format ? ' ' + next.v.format : ''}${next.s.audi ? ' · ' + next.s.audi : ''}`;
      const secs = (next.s.min - tc.nowMin) * 60 - tc.sec;
      const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
      $('#ns-count').innerHTML = `<small>in</small> ${h ? `${h}<small>h</small> ` : ''}${String(m).padStart(h ? 2 : 1, '0')}<small>m</small> ${String(s).padStart(2, '0')}<small>s</small>`;
    } else box.hidden = true;
  }

  function renderScreens(tc) {
    $$('.screen-live').forEach(el => {
      const n = el.dataset.audi;
      const list = allShows().filter(x => (x.s.audi.match(/\d+/) || [])[0] === n);
      if (!list.length || tc.mode !== 'today') { el.innerHTML = list.length ? `<span class="lbl up">First show</span><b>${esc(list[0].film.title)} · ${esc(list[0].s.time)}</b>` : ''; return; }
      const playing = [...list].reverse().find(x => x.s.min <= tc.nowMin && tc.nowMin < x.s.min + SHOW_LEN);
      const up = list.find(x => x.s.min > tc.nowMin);
      el.innerHTML = playing ? `<span class="lbl">● Now playing</span><b>${esc(playing.film.title)}</b>` : up ? `<span class="lbl up">Up next · ${esc(up.s.time)}</span><b>${esc(up.film.title)}</b>` : '<span class="lbl up">Done for today</span>';
    });
  }

  let heroBuilt = false;
  function buildHeroExtras() {
    if (heroBuilt) return; heroBuilt = true;
    const posters = [...new Set(state.films.map(f => f.poster).filter(Boolean))].slice(0, 8);
    const stack = $('#hero-stack');
    if (posters.length) {
      stack.innerHTML = posters.map((p, i) => `<div class="hp" data-pos="${i < 3 ? i : 'out'}" style="background-image:url('${esc(p)}')"></div>`).join('') + '<div class="reflect"></div>';
      if (posters.length > 1 && !reduced) {
        let k = 0;
        setInterval(() => {
          if (document.hidden) return;
          k = (k + 1) % posters.length;
          $$('.hp', stack).forEach((el, i) => {
            const pos = (i - k + posters.length) % posters.length;
            el.dataset.pos = pos === posters.length - 1 ? 'out' : pos < 3 ? pos : 'hidden';
          });
        }, 4200);
      }
    }
    const titles = state.films.map(f => `<span class="hl">${esc(f.title)}</span>`).join('');
    const base = '<span>4K RGB LASER</span><span>DOLBY ATMOS</span><span>4 SCREENS</span><span>SINCE 1979</span>';
    $('#marquee').innerHTML = (titles + base).repeat(2);
  }

  function renderAll(animate) {
    if (!state.data) return;
    const tc = timeContext();
    const next = nextShow(tc);
    buildHeroExtras();
    renderHero(tc, next);
    renderScreens(tc);
    if (state.view === 'cards') renderCards(tc, next, animate); else renderTimeline(tc);
    state.sig = signature(tc);
  }
  // only re-render the lists when a show has started (otherwise just tick the countdown)
  const signature = tc => tc.mode + ':' + allShows().filter(x => x.s.min <= tc.nowMin).length;

  setInterval(() => {
    if (!state.data || document.hidden) return;
    const tc = timeContext();
    if (signature(tc) !== state.sig) renderAll(false);
    else renderHero(tc, nextShow(tc));
  }, 1000);

  // let pointer tilt take over once the entrance animation is done
  $('#movie-grid').addEventListener('animationend', e => { if (e.target.classList.contains('movie')) e.target.style.animation = 'none'; });

  /* ---------- modal ---------- */
  const modal = $('#movie-modal');
  function openFilm(i) {
    const f = state.films[i]; if (!f) return;
    const tc = timeContext(), next = nextShow(tc);
    $('#modal-poster').style.backgroundImage = f.poster ? `url('${f.poster.replace(/'/g, '%27')}')` : '';
    $('#modal-meta').textContent = [f.rating, [...new Set(f.versions.map(v => v.format))].join(' / ')].filter(Boolean).join(' · ');
    $('#modal-title').textContent = f.title;
    $('#modal-shows').innerHTML = f.versions.map(v => `<div class="lang-block"><span>${esc(v.language)}${v.format ? ' · ' + esc(v.format) : ''}</span><div class="showtimes">${v.shows.map(s => chip(s, tc, next)).join('')}</div></div>`).join('');
    $('#modal-book').href = BOOK;
    if (typeof modal.showModal === 'function') { modal.showModal(); document.body.classList.add('modal-open'); }
    else window.open(BOOK, '_blank', 'noopener');
  }
  modal.addEventListener('close', () => document.body.classList.remove('modal-open'));
  modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('[data-close]')) modal.close(); });

  document.addEventListener('click', e => {
    if (e.target.closest('a.time')) return;
    const card = e.target.closest('[data-film]');
    if (card && !modal.contains(card)) openFilm(+card.dataset.film);
  });
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.movie[data-film], .next-show[data-film]')) { e.preventDefault(); openFilm(+e.target.dataset.film); }
  });

  /* ---------- filters & view ---------- */
  $('#filters').addEventListener('click', e => {
    const b = e.target.closest('.fchip'); if (!b) return;
    const g = b.closest('.filter-group');
    $$('.fchip', g).forEach(x => x.classList.toggle('active', x === b));
    state[g.dataset.filter] = b.dataset.value;
    renderAll(true);
  });
  $('#hide-past').addEventListener('change', e => { state.hidePast = e.target.checked; renderAll(true); });

  const vt = $('.view-toggle'), pill = $('.vt-pill');
  function placePill() { const b = $('[aria-selected="true"]', vt); pill.style.width = b.offsetWidth + 'px'; pill.style.transform = `translateX(${b.offsetLeft - 4}px)`; }
  vt.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    $$('button', vt).forEach(x => x.setAttribute('aria-selected', x === b));
    state.view = b.dataset.view;
    $('#movie-grid').hidden = state.view !== 'cards';
    $('#timeline').hidden = state.view !== 'timeline';
    $('#hide-past').closest('.toggle').style.visibility = state.view === 'cards' ? '' : 'hidden';
    placePill(); renderAll(true);
  });

  /* ---------- nav: scrolled state, hide on scroll down, progress, spy ---------- */
  const nav = $('#nav'), prog = $('.progress i'), fab = $('.fab');
  let lastY = scrollY, ticking = false;
  function onScroll() {
    const y = scrollY, h = document.documentElement.scrollHeight - innerHeight;
    nav.classList.toggle('scrolled', y > 40);
    const drawerOpen = $('#drawer').classList.contains('open');
    nav.classList.toggle('hide', !drawerOpen && y > innerHeight * .9 && y > lastY + 4);
    if (y < lastY - 4) nav.classList.remove('hide');
    lastY = y;
    prog.style.setProperty('--p', h > 0 ? y / h : 0);
    fab.classList.toggle('show', y > innerHeight * .7);
    ticking = false;
  }
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();

  const indicator = $('.links-indicator');
  function moveIndicator(a) {
    $$('.links a').forEach(x => x.classList.toggle('active', x === a));
    if (!a) { indicator.style.opacity = 0; return; }
    indicator.style.opacity = 1;
    indicator.style.width = a.offsetWidth + 'px';
    indicator.style.transform = `translateX(${a.offsetLeft}px)`;
  }
  const spy = new IntersectionObserver(entries => {
    entries.forEach(en => { if (en.isIntersecting) moveIndicator($(`.links a[data-spy="${en.target.id}"]`)); });
  }, { rootMargin: '-45% 0px -50% 0px' });
  $$('section[id]').forEach(s => spy.observe(s));
  new IntersectionObserver(([en]) => { if (en.isIntersecting) moveIndicator(null); }, { threshold: .4 }).observe($('.hero'));

  /* ---------- mobile drawer ---------- */
  const burger = $('#burger'), drawer = $('#drawer');
  function setDrawer(open) {
    drawer.classList.toggle('open', open);
    drawer.setAttribute('aria-hidden', !open);
    burger.setAttribute('aria-expanded', open);
    burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    document.body.style.overflow = open ? 'hidden' : '';
    if (open) nav.classList.remove('hide');
  }
  burger.addEventListener('click', () => setDrawer(!drawer.classList.contains('open')));
  drawer.addEventListener('click', e => { if (e.target.closest('a[href^="#"]')) setDrawer(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && drawer.classList.contains('open')) setDrawer(false); });

  /* ---------- reveal + counters ---------- */
  function countUp(el) {
    const to = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0), t0 = performance.now(), dur = 1600;
    const fmt = v => dec ? v.toFixed(dec) : Math.round(v).toLocaleString('en-IN');
    if (reduced) { el.textContent = fmt(to); return; }
    (function step(t) { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 4); el.textContent = fmt(to * e); if (p < 1) requestAnimationFrame(step); })(t0);
  }
  const revealer = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      en.target.classList.add('in');
      $$('[data-count]', en.target).forEach(countUp);
      if (en.target.matches('[data-count]')) countUp(en.target);
      revealer.unobserve(en.target);
    });
  }, { threshold: .12, rootMargin: '0px 0px -40px 0px' });
  function startReveals() { $$('.reveal').forEach(el => revealer.observe(el)); }

  /* ---------- pointer effects (desktop only) ---------- */
  if (fine && !reduced) {
    const glow = $('.cursor-glow');
    addEventListener('pointermove', e => {
      glow.style.setProperty('--cx', e.clientX + 'px');
      glow.style.setProperty('--cy', e.clientY + 'px');
      const sp = e.target.closest?.('.spot');
      if (sp) { const r = sp.getBoundingClientRect(); sp.style.setProperty('--mx', e.clientX - r.left + 'px'); sp.style.setProperty('--my', e.clientY - r.top + 'px'); }
      const t = e.target.closest?.('.tilt, .movie');
      if (t) {
        const r = t.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5;
        t.style.transform = `perspective(900px) rotateX(${(-py * 6).toFixed(2)}deg) rotateY(${(px * 8).toFixed(2)}deg) translateY(-4px)`;
        const g = $('.glare', t); if (g) { g.style.setProperty('--gx', (px + .5) * 100 + '%'); g.style.setProperty('--gy', (py + .5) * 100 + '%'); }
      }
    }, { passive: true });
    document.addEventListener('pointerout', e => {
      const t = e.target.closest?.('.tilt, .movie');
      if (t && !t.contains(e.relatedTarget)) t.style.transform = '';
    });
    // magnetic buttons
    document.addEventListener('pointermove', e => {
      const m = e.target.closest?.('.magnetic'); if (!m) return;
      const r = m.getBoundingClientRect();
      m.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .18}px, ${(e.clientY - r.top - r.height / 2) * .25}px)`;
    }, { passive: true });
    document.addEventListener('pointerout', e => { const m = e.target.closest?.('.magnetic'); if (m && !m.contains(e.relatedTarget)) m.style.transform = ''; });
  }

  /* ---------- lazy map ---------- */
  const mapEl = $('#map');
  new IntersectionObserver(([en], obs) => {
    if (!en.isIntersecting) return; obs.disconnect();
    const f = document.createElement('iframe');
    f.src = `https://www.google.com/maps?q=${mapEl.dataset.lat},${mapEl.dataset.lng}&z=17&output=embed`;
    f.title = 'Varadharaja Cinemas location map'; f.loading = 'lazy'; f.referrerPolicy = 'no-referrer-when-downgrade'; f.allowFullscreen = true;
    f.addEventListener('load', () => $('.map-placeholder', mapEl)?.remove());
    mapEl.appendChild(f);
  }, { rootMargin: '400px' }).observe(mapEl);

  /* ---------- misc ---------- */
  const toastEl = $('#toast'); let toastT;
  function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), 2400); }
  $('#copy-address').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(ADDRESS); toast('Address copied ✓'); } catch { toast(ADDRESS); }
  });
  $('#year').textContent = new Date().getFullYear();

  /* ---------- boot ---------- */
  const t0 = performance.now();
  function finishIntro() {
    if (!document.body.classList.contains('is-loading')) return;
    document.body.classList.remove('is-loading');
    startReveals(); placePill();
  }
  addEventListener('load', () => setTimeout(finishIntro, Math.max(0, 900 - (performance.now() - t0))));
  setTimeout(finishIntro, 2500); // never block on slow assets
  addEventListener('resize', () => { placePill(); moveIndicator($('.links a.active')); }, { passive: true });

  load();
  setInterval(load, 10 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
