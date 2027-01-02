'use strict';
// Ratings and notes. Everything is stored on the phone first and uploaded to the group when possible.
// The database only hands out a day's entries to members who have rated that day (database.rules.json).
const Notes = (() => {
  const KEY = 'notes-v1', CODE = /^[A-HJ-NP-Z2-9]{8}$/;
  const enabled = !!(FIREBASE.apiKey && FIREBASE.databaseURL);
  // entries: day index -> { s: stars, n: note, h: heard, t: changed, dirty }
  const state = Object.assign({ name: '', group: '', memberDirty: false, auth: null, members: {}, entries: {}, others: {}, heard: {}, heardSynced: false, linked: false }, read());
  let current = null; // refs of the panel on screen
  let problem = '';
  let linking = false; // no sync while this device switches accounts

  function read() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
  function store() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.error(e); } }

  // --- Firebase over REST ---
  async function post(url, body, type) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': type }, body });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error?.message || `HTTP ${r.status}`), { status: r.status });
    return j;
  }
  let signingIn = null;
  function signIn() {
    if (state.auth && state.auth.expires > Date.now() + 60000) return Promise.resolve(state.auth);
    return signingIn ||= renewSession().finally(() => { signingIn = null; });
  }
  async function renewSession() {
    const put = (uid, token, refresh, seconds) => { state.auth = { uid, token, refresh, expires: Date.now() + seconds * 1000 }; store(); return state.auth; };
    if (state.auth) {
      try {
        const j = await post(`https://securetoken.googleapis.com/v1/token?key=${FIREBASE.apiKey}`,
          new URLSearchParams({ grant_type: 'refresh_token', refresh_token: state.auth.refresh }).toString(), 'application/x-www-form-urlencoded');
        return put(j.user_id, j.id_token, j.refresh_token, +j.expires_in);
      } catch (e) {
        // Only a definitely lost account is replaced; network trouble is not.
        if (!/USER_NOT_FOUND|INVALID_REFRESH_TOKEN|TOKEN_EXPIRED|USER_DISABLED/.test(e.message)) throw e;
        markAllDirty();
      }
    }
    const j = await post(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE.apiKey}`, '{"returnSecureToken":true}', 'application/json');
    return put(j.localId, j.idToken, j.refreshToken, +j.expiresIn);
  }
  async function db(method, path, body, group = state.group) {
    const { token } = await signIn();
    const r = await fetch(`${FIREBASE.databaseURL.replace(/\/$/, '')}/groups/${group}${path}.json?auth=${token}`,
      { method, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.status === 401 && state.auth) state.auth.expires = 0; // fetch a fresh token next time
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    return r.json();
  }
  function markAllDirty() {
    state.memberDirty = true;
    for (const e of Object.values(state.entries)) e.dirty = true;
  }

  // --- Sync ---
  let running = null, again = false;
  function sync() {
    if (!enabled || !state.group || linking) return Promise.resolve();
    if (running) { again = true; return running; }
    return running = (async () => {
      do { again = false; await syncOnce(); } while (again && !problem);
    })().finally(() => { running = null; });
  }
  async function syncOnce() {
    const group = state.group;
    try {
      const { uid } = await signIn();
      if (state.memberDirty) {
        const name = state.name;
        await db('PUT', `/members/${uid}`, name);
        if (state.name === name) state.memberDirty = false;
      }
      const sent = Object.entries(state.entries).filter(([, e]) => e.dirty).map(([i, e]) => [e, e.t, i]);
      if (sent.length) {
        const patch = {};
        for (const [e, , i] of sent) patch[`days/d${+i + 1}/${uid}`] = { s: e.s || null, n: e.n || null, h: !!e.h, t: e.t };
        for (const [e, , i] of sent) patch[`heard/d${+i + 1}/${uid}`] = e.h ? true : null;
        await db('PATCH', '', patch);
        for (const [e, t] of sent) if (e.t === t) e.dirty = false; // not changed again meanwhile
      }
      const i = current?.day;
      if (i !== undefined) {
        const clean = () => !state.entries[i]?.dirty;
        // A linked device may have rated on our behalf; the database refuses (401) if nobody has.
        const rated = clean() && (state.entries[i]?.s || state.linked);
        const [heard, members, day] = await Promise.all([
          db('GET', `/heard/d${i + 1}`), db('GET', '/members'), rated ? db('GET', `/days/d${i + 1}`).catch(e => { if (e.status === 401 && state.linked) return null; throw e; }) : null]);
        if (state.group !== group || state.auth?.uid !== uid) return;
        state.heard[i] = heard || {};
        state.members = members || {};
        if (state.linked && clean()) {
          const mine = day?.[uid], e = state.entries[i];
          if (mine && mine.t > (e?.t || 0)) state.entries[i] = { s: mine.s, n: mine.n || '', h: !!mine.h, t: mine.t };
          else if (!!state.heard[i][uid] !== !!e?.h) state.entries[i] = { ...e, h: !!state.heard[i][uid], t: e?.t || 1 };
        }
        if (rated) {
          delete day?.[uid];
          state.others[i] = day || {};
        }
      }
      problem = '';
    } catch (e) {
      console.error(e);
      problem = e.status ? 'server' : 'offline';
    }
    store();
    refresh();
  }

  // --- Panel below an album ---
  function change(i, values) {
    const e = state.entries[i] ||= {};
    Object.assign(e, values, { t: Date.now(), dirty: true });
    store();
    refresh();
    clearTimeout(change.timer);
    change.timer = setTimeout(sync, 'n' in values ? 1200 : 0);
  }
  const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);

  // The text box grows with its content. Newer browsers do this in CSS (field-sizing).
  function grow(t) {
    if (CSS.supports('field-sizing', 'content') || !t.isConnected) return;
    if (t.scrollHeight > t.clientHeight) t.style.height = `${t.scrollHeight + 2}px`;
  }

  function panel(i) {
    const e = state.entries[i] || {};
    const rating = el('div', { className: 'stars', role: 'radiogroup', ariaLabel: 'Deine Bewertung' });
    for (let n = 1; n <= 5; n++) {
      const input = el('input', { type: 'radio', name: 'stars', value: n, checked: e.s === n, ariaLabel: n === 1 ? '1 Stern' : `${n} Sterne`, onchange: () => change(i, { s: n, h: true }) });
      rating.append(el('label', {}, input, el('span', { textContent: '★', ariaHidden: 'true' })));
    }
    const heard = el('input', { type: 'checkbox', checked: !!e.h, onchange: () => change(i, { h: heard.checked }) });
    const note = el('textarea', { rows: 4, maxLength: 5000, value: e.n || '', placeholder: 'Lieblingslied, Eindruck, Verriss …', oninput: () => { change(i, { n: note.value }); grow(note); } });
    requestAnimationFrame(() => grow(note)); // once it is on the page
    const status = el('p', { className: 'hint', role: 'status' }), others = el('div', { className: 'others' });
    const listeners = el('div', { className: 'listeners', role: 'status' });
    current = { day: i, note, rating, heard, listeners, status, others };
    refresh();
    sync();
    return el('section', { className: 'notes' },
      el('h2', { textContent: 'Deine Meinung' }), rating,
      el('label', { className: 'check' }, heard, 'Ich habe das Album gehört'), listeners,
      el('label', { className: 'field' }, 'Notiz', note), status, others);
  }

  function refresh() {
    if (!current) return;
    const i = current.day, e = state.entries[i] || {};
    [...current.rating.children].forEach((l, k) => {
      l.classList.toggle('on', k < (e.s || 0));
      l.firstChild.checked = e.s === k + 1;
    });
    if (document.activeElement !== current.note && current.note.value !== (e.n || '')) { current.note.value = e.n || ''; grow(current.note); }
    current.heard.checked = !!e.h;
    current.status.textContent = !e.t ? ''
      : !enabled || !state.group ? 'Auf diesem Handy gespeichert.'
      : !e.dirty ? 'Gespeichert und mit der Gruppe geteilt.'
      : problem === 'offline' ? 'Auf dem Handy gespeichert. Wird hochgeladen, sobald du online bist.'
      : problem ? 'Auf dem Handy gespeichert. Hochladen hat nicht geklappt, wird erneut versucht.'
      : 'Wird gespeichert …';
    if (!enabled) return;
    current.listeners.replaceChildren(...listenerLines(i, !!e.h));
    const box = [el('h2', { textContent: 'Die anderen' })], hint = t => box.push(el('p', { className: 'hint', textContent: t }));
    if (!state.group) hint('Tritt unten einer Gruppe bei, um die Einträge der anderen zu sehen.');
    else if (!e.s) hint('Vergib erst deine Sterne, dann siehst du die Einträge der anderen.');
    else if (!state.others[i]) hint(problem ? 'Die Einträge konnten gerade nicht geladen werden.' : 'Wird geladen …');
    else {
      const list = Object.entries(state.others[i]).sort((a, b) => a[1].t - b[1].t);
      const rated = [e.s, ...list.map(([, o]) => o.s).filter(Boolean)];
      if (rated.length > 1) {
        const avg = (rated.reduce((a, b) => a + b) / rated.length).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
        box.push(el('p', { className: 'average' }, el('strong', { textContent: avg }), ` von 5 im Schnitt, ${rated.length} Bewertungen`));
      }
      if (!list.length) hint('Bisher hat noch niemand sonst etwas eingetragen.');
      for (const [uid, o] of list) {
        const item = el('article', {}, el('h3', { textContent: state.members[uid] || 'Ehemaliges Mitglied' }),
          el('p', { className: o.s ? 'given' : 'hint', textContent: o.s ? stars(o.s) : o.h ? 'Gehört, noch keine Sterne' : 'Noch keine Sterne', ariaLabel: o.s ? `${o.s} von 5 Sternen` : null }));
        if (o.n) item.append(el('p', { className: 'text', textContent: o.n }));
        box.push(item);
      }
    }
    current.others.replaceChildren(...box);
  }

  // Who has listened is visible to the whole group, independent of ratings.
  function listenerLines(i, me) {
    if (!state.group || !state.heard[i]) return [];
    const uid = state.auth?.uid, yes = me ? ['Du'] : [], no = me ? [] : ['Du'];
    for (const [id, name] of Object.entries(state.members).sort((a, b) => a[1].localeCompare(b[1], 'de'))) {
      if (id !== uid) (state.heard[i][id] ? yes : no).push(name);
    }
    const line = (label, names) => el('p', {}, el('strong', { textContent: label }), ` ${names.join(', ')}`);
    if (!no.length) return [line('Alle haben es gehört:', yes)];
    return [...(yes.length ? [line(`Gehört (${yes.length} von ${yes.length + no.length}):`, yes)] : []), line('Noch offen:', no)];
  }

  // --- Group ---
  const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

  async function enter(name, code, create) {
    if (create) await db('PUT', '/created', { '.sv': 'timestamp' }, code);
    else if (!await db('GET', '/created', undefined, code)) throw new Error('unknown');
    Object.assign(state, { name, group: code, others: {}, heard: {}, members: {}, heardSynced: true });
    markAllDirty();
    store();
    renderGroup();
    refresh();
    sync();
  }
  // --- Second device: both use the same account ---
  async function deviceLink() {
    const { refresh } = await signIn();
    state.linked = true;
    store();
    const bytes = new TextEncoder().encode(JSON.stringify({ g: state.group, n: state.name, r: refresh }));
    // After the #, so it is never sent to the web server.
    return `${location.origin}${location.pathname}#geraet=${btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  }
  function parseLink(text) {
    try {
      const raw = atob(text.trim().replace(/^.*#geraet=/s, '').replace(/-/g, '+').replace(/_/g, '/'));
      const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, c => c.charCodeAt(0))));
      return CODE.test(j.g) && j.n && j.r ? j : null;
    } catch { return null; }
  }
  async function connect({ g, n, r }) {
    linking = true;
    try {
      if (running) await running;
      const j = await post(`https://securetoken.googleapis.com/v1/token?key=${FIREBASE.apiKey}`,
        new URLSearchParams({ grant_type: 'refresh_token', refresh_token: r }).toString(), 'application/x-www-form-urlencoded');
      const auth = { uid: j.user_id, token: j.id_token, refresh: j.refresh_token, expires: Date.now() + j.expires_in * 1000 };
      if (state.auth?.uid === auth.uid) return;
      const get = async path => {
        const res = await fetch(`${FIREBASE.databaseURL.replace(/\/$/, '')}/groups/${g}${path}.json?auth=${auth.token}`);
        if (res.status === 401) return null; // not rated on the other device
        if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
        return res.json();
      };
      const members = await get('/members');
      if (!members?.[auth.uid]) throw new Error('unknown');
      const remote = await Promise.all(Array.from({ length: Math.max(count, 0) }, async (_, i) => {
        const [day, heard] = await Promise.all([get(`/days/d${i + 1}`), get(`/heard/d${i + 1}`)]);
        return day?.[auth.uid] || (heard?.[auth.uid] ? { h: true, t: 1 } : null);
      }));
      if (state.group) await leave(); // removes this device's own, now superfluous account
      remote.forEach((a, i) => {
        const b = state.entries[i];
        if (!a) { if (b) b.dirty = true; return; }
        // The newer entry wins, but nothing that only exists on one device gets lost.
        const [x, y] = b && b.t > a.t ? [b, a] : [a, b || {}];
        state.entries[i] = { s: x.s || y.s, n: x.n || y.n || '', h: !!(x.h || y.h), t: b ? Date.now() : a.t, dirty: !!b };
      });
      Object.assign(state, { name: members[auth.uid] || n, group: g, auth, members, others: {}, heard: {}, memberDirty: false, heardSynced: true, linked: true });
      store();
    } finally { linking = false; }
    renderGroup();
    refresh();
    sync();
  }
  async function tryConnect(text, say) {
    const data = parseLink(text);
    if (!data) { say('Dieser Link ist unvollständig oder ungültig.'); return; }
    if (!confirm(`Dieses Gerät mit dem Konto „${data.n}“ verbinden? Bewertungen von beiden Geräten werden zusammengeführt.`)) return;
    say('Einen Moment …');
    try { await connect(data); say('Verbunden. Beide Geräte sind jetzt ein Konto.'); }
    catch (e) { console.error(e); say(e.message === 'unknown' || e.status ? 'Der Link gilt nicht mehr. Bitte erstelle auf dem anderen Gerät einen neuen.' : 'Keine Verbindung. Bist du online?'); }
  }
  const sayInGroup = t => { const p = $('group').querySelector('[role=status]'); if (p) p.textContent = t; };
  function openedByLink() {
    if (!location.hash.startsWith('#geraet=')) return;
    const text = location.hash;
    history.replaceState(null, '', location.pathname + location.search);
    tryConnect(text, sayInGroup);
  }
  function linkInput() {
    const input = el('input', { type: 'text', autocomplete: 'off', spellcheck: false });
    return el('details', {}, el('summary', { textContent: 'Ich nutze die App schon auf einem anderen Gerät' }),
      el('p', { className: 'hint', textContent: 'Tippe dort unter „Gruppe“ auf „Weiteres Gerät verbinden“ und schick dir den Link selbst. Öffne ihn hier oder füge ihn ein.' }),
      el('label', { className: 'field' }, 'Verbindungslink', input),
      el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Verbinden', onclick: () => tryConnect(input.value, sayInGroup) })));
  }

  async function leave() {
    const { uid } = await signIn(), patch = { [`members/${uid}`]: null };
    for (const i of Object.keys(state.entries)) patch[`days/d${+i + 1}/${uid}`] = patch[`heard/d${+i + 1}/${uid}`] = null;
    if (running) await running;
    try { await db('PATCH', '', patch); }
    catch (e) { if (!(state.linked && e.status === 401)) throw e; } // already left on the linked device
    Object.assign(state, { linked: false, group: '', others: {}, heard: {}, members: {}, memberDirty: false });
    store();
  }

  function renderGroup() {
    if (!enabled) return;
    const box = $('group'), msg = el('p', { className: 'hint', role: 'status' });
    box.hidden = false;
    if (state.group) {
      box.parentNode.append(box); // joined: less important, move to the end
      const copy = el('button', { type: 'button', textContent: 'Code teilen', onclick: async () => {
        const text = `Unser Gruppencode für „Album des Tages“: ${state.group}`;
        try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); msg.textContent = 'Kopiert.'; } }
        catch (e) { if (e.name !== 'AbortError') msg.textContent = 'Teilen ging nicht. Bitte den Code abtippen.'; }
      } });
      const device = el('button', { type: 'button', textContent: 'Weiteres Gerät verbinden', onclick: async () => {
        try {
          const link = await deviceLink();
          if (navigator.share) await navigator.share({ url: link }); else { await navigator.clipboard.writeText(link); msg.textContent = 'Link kopiert. Öffne ihn auf deinem anderen Gerät.'; }
        } catch (e) { if (e.name !== 'AbortError') { console.error(e); msg.textContent = 'Das hat nicht geklappt. Bitte versuche es noch einmal.'; } }
      } });
      const out = el('button', { type: 'button', textContent: 'Gruppe verlassen', onclick: async () => {
        if (!confirm('Gruppe verlassen? Deine Einträge werden für die anderen gelöscht, bleiben aber auf diesem Gerät. Das gilt auch für verbundene Geräte.')) return;
        out.disabled = true;
        try { await leave(); renderGroup(); refresh(); } catch (e) { console.error(e); out.disabled = false; msg.textContent = 'Das hat nicht geklappt. Bist du online?'; }
      } });
      box.replaceChildren(el('h2', { textContent: 'Gruppe' }), el('p', {}, 'Du bist dabei als ', el('strong', { textContent: state.name }), '.'),
        el('p', { className: 'code', textContent: state.group }), el('div', { className: 'row' }, copy, out),
        el('div', { className: 'row one' }, device), msg,
        el('p', { className: 'hint', textContent: 'Den Verbindungslink nur dir selbst schicken: Wer ihn öffnet, kann in deinem Namen schreiben.' }), linkInput());
      return;
    }
    $('history').before(box);
    const name = el('input', { type: 'text', maxLength: 30, required: true, autocomplete: 'given-name', value: state.name });
    const code = el('input', { type: 'text', maxLength: 12, autocomplete: 'off', spellcheck: false, className: 'code-input' });
    code.setAttribute('autocapitalize', 'characters');
    const buttons = [el('button', { type: 'submit', className: 'primary', textContent: 'Beitreten' }), el('button', { type: 'button', textContent: 'Neue Gruppe gründen' })];
    const go = async create => {
      const n = name.value.trim(), c = create ? newCode() : code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!n) { msg.textContent = 'Bitte gib deinen Namen ein.'; name.focus(); return; }
      if (!CODE.test(c)) { msg.textContent = 'Der Code hat 8 Zeichen. Bitte prüfe ihn noch einmal.'; code.focus(); return; }
      buttons.forEach(b => b.disabled = true); msg.textContent = 'Einen Moment …';
      try { await enter(n, c, create); }
      catch (e) {
        if (e.message !== 'unknown') console.error(e);
        msg.textContent = e.message === 'unknown' ? 'Diese Gruppe gibt es nicht. Bitte prüfe den Code.' : e.status ? 'Der Server hat abgelehnt. Bitte versuche es später noch einmal.' : 'Keine Verbindung. Bist du online?';
        buttons.forEach(b => b.disabled = false);
      }
    };
    buttons[1].onclick = () => go(true);
    const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const form = el('form', { noValidate: true, onsubmit: e => { e.preventDefault(); go(false); } },
      el('label', { className: 'field' }, 'Dein Name', name), el('label', { className: 'field' }, 'Gruppencode', code),
      el('div', { className: 'row' }, ...buttons), msg);
    box.replaceChildren(el('h2', { textContent: 'Gemeinsam bewerten' }),
      el('p', { className: 'hint', textContent: 'Eine Person gründet die Gruppe und schickt den anderen den Code.' }),
      ...(installed ? [] : [el('p', { className: 'warn', textContent: 'Lege die App zuerst auf den Startbildschirm und tritt dann dort bei. Sonst weiß die App auf dem iPhone später nicht mehr, wer du bist.' })]),
      form, el('p', { className: 'hint', textContent: 'Name, Sterne und Notizen werden bei Google Firebase gespeichert. Lesen kann sie, wer den Gruppencode hat.' }), linkInput());
  }

  function start() {
    renderGroup();
    if (!enabled) return;
    if (state.group && !state.heardSynced) markAllDirty(); // joined with an older version: publish existing check marks
    state.heardSynced = true;
    store();
    sync();
    openedByLink();
    addEventListener('hashchange', openedByLink);
    addEventListener('online', sync);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
    setInterval(() => { if (!document.hidden) sync(); }, 30000);
  }
  return { panel, start, clear: () => { current = null; } };
})();
