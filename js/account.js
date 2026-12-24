// Accounts (Supabase): username and password, and one cloud save per account. Playing as a guest keeps the save on this
// device only. The game always plays from the save on the device; this file keeps that and the cloud save the same.
// The key below is the public one. What each player can reach is decided by the rules in supabase/migrations.
import { G, justOpened, markOpened } from './state.js';
import { fmtMoney } from './util.js';
import { cleanName } from './net.js';

const URL_ = 'https://tbtvewxxbrixrvaslmpd.supabase.co', KEY = 'sb_publishable_OjDn14IyIiyneQGlZ7XdFA_vCqT2enC';
const MAIL = '@players.harborcity.invalid'; // the login service wants an email address: this can never be a real one
const SAVE = 'harborCityHustle_v2', SESSION = 'hch_session', SYNC = 'hch_sync', GUEST_SAVE = 'hch_guest_save', NAME = 'hch_name';
const PUSH_EVERY = 60000;
const $ = (id) => document.getElementById(id);
const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const put = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const OFFLINE = 'Couldn\'t reach the account service. Check your internet and try again.';
class Fail extends Error { constructor(msg, status = 0, code = '') { super(msg); this.status = status; this.code = code; } }

async function call(path, { method = 'POST', body, token, headers = {}, keepalive = false } = {}) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 10000);
  let r, d = null;
  try {
    r = await fetch(URL_ + path, { method, keepalive, signal: stop.signal, headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body && JSON.stringify(body) });
    const s = await r.text(); d = s ? JSON.parse(s) : null;
  } catch (e) { throw new Fail(OFFLINE); } finally { clearTimeout(t); }
  if (r.ok) return d;
  const code = (d && (d.error_code || d.code)) || '';
  throw new Fail({
    invalid_credentials: 'Wrong username or password.', user_already_exists: 'That username is taken.', email_exists: 'That username is taken.',
    weak_password: 'That password is too easy to guess. Use a longer one.', over_request_rate_limit: 'Too many tries. Wait a few minutes and try again.',
  }[code] || (r.status === 429 ? 'Too many tries. Wait a few minutes and try again.' : r.status >= 500 ? OFFLINE : 'Something went wrong. Try again.'), r.status, code);
}

export const account = {
  session: get(SESSION), // { access, refresh, until, uid, name }
  ready: false,          // the cloud save has been checked, so this device may write to it
  stopped: false,        // a newer save exists elsewhere: don't overwrite it
  savedAt: null, busy: null, timer: 0, pick: null, onchange() {},

  // ---------- login ----------
  keep(d, name) { this.session = { access: d.access_token, refresh: d.refresh_token, until: Date.now() + (d.expires_in - 60) * 1000, uid: d.user.id, name: d.user.user_metadata?.username || name }; put(SESSION, this.session); },
  async token() {
    const latest = get(SESSION); if (latest && this.session && latest.uid === this.session.uid) this.session = latest; // another tab may have renewed it
    const s = this.session; if (!s) throw new Fail('Log in first.', 401);
    if (Date.now() < s.until) return s.access;
    if (!this.renewing) this.renewing = (async () => {
      try { this.keep(await call('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s.refresh } }), s.name); } catch (e) {
        if (e.status === 400 || e.status === 401 || e.status === 403) { this.session = null; put(SESSION, null); this.ready = false; this.onchange(); throw new Fail('You were logged out. Log in again.', 401); }
        throw e;
      } finally { this.renewing = null; }
    })();
    await this.renewing; return this.session.access;
  },
  async signUp(name, password) {
    const d = await call('/auth/v1/signup', { body: { email: name.toLowerCase() + MAIL, password, data: { username: name } } });
    if (!d.access_token) throw new Fail('Sign up isn\'t switched on yet. You can play as a guest for now.');
    await this.enter(d, name);
  },
  async logIn(name, password) { await this.enter(await call('/auth/v1/token?grant_type=password', { body: { email: name.toLowerCase() + MAIL, password } }), name); },
  async enter(d, name) {
    this.keep(d, name); this.ready = this.stopped = false; this.error = null;
    const m = get(SYNC), mine = m && m.uid === this.session.uid; // logging back in after the login ran out
    let row; try { row = await this.fetch(); } catch (e) { this.session = null; put(SESSION, null); throw e; }
    if (mine) return this.settle(row);
    if (row) { // the account's save takes over; a guest's save waits until they log out
      if (!m) put(GUEST_SAVE, get(SAVE));
      return this.adopt(row);
    }
    if (m) put(SAVE, null); // that save belongs to someone else's account
    put(SYNC, { uid: this.session.uid, rev: 0, dirty: true }); this.ready = true;
    if (m) { location.reload(); return; }
    await this.push(); this.onchange(); // a new account starts with what you have on this device
  },
  async logOut(force) {
    if (this.ready && !this.stopped && get(SYNC)?.dirty) await this.push();
    if (!force && get(SYNC)?.dirty && get(SAVE)) return false;
    try { await call('/auth/v1/logout?scope=local', { token: await this.token() }); } catch (e) { /* it runs out by itself */ }
    this.session = null; put(SESSION, null); put(SYNC, null); put(SAVE, get(GUEST_SAVE)); put(GUEST_SAVE, null);
    location.reload(); return true;
  },

  // ---------- the cloud save ----------
  async fetch() { return (await call('/rest/v1/saves?select=data,rev,updated_at', { method: 'GET', token: await this.token() }))[0] || null; },
  adopt(row) { // use the cloud save on this device
    if (!put(SAVE, row.data)) throw new Fail('This browser doesn\'t allow saving, so your save can\'t be loaded here.');
    put(SYNC, { uid: this.session.uid, rev: row.rev, dirty: false }); location.reload();
  },
  settle(row) { // which save is newer?
    const m = get(SYNC) || { rev: 0, dirty: !!get(SAVE) }, sent = m.sent || [], own = row && sent.includes(row.data.sid); // sent: our saves that got no answer (closing page, lost connection)
    m.uid = this.session.uid; if (sent.length && !(own && row.data.sid === sent[sent.length - 1])) m.dirty = true; // the newest one never arrived
    if (!row) { m.rev = 0; m.dirty = !!get(SAVE); } else if (own) { m.rev = row.rev; m.sent = []; }
    else if (row.rev !== m.rev) {
      if (G.started) { this.stopped = true; G.hud.notify('There is a newer save on your account. Go to the main menu to load it.', '#ffb070'); this.onchange(); return; }
      if (!m.dirty) return this.adopt(row);
      this.pick = row; this.onchange(); return; // both changed: the player chooses
    }
    if (row) this.savedAt = new Date(row.updated_at);
    this.error = null;
    put(SYNC, m); this.ready = true; if (m.dirty) this.push(); this.onchange();
  },
  async start() { if (!this.session) return; try { this.settle(await this.fetch()); } catch (e) { this.error = e.message; this.onchange(); } },
  keepDevice() { const r = this.pick; this.pick = null; put(SYNC, { uid: this.session.uid, rev: r.rev, dirty: true }); this.ready = true; return this.push(); },
  keepCloud() { const r = this.pick; this.pick = null; this.adopt(r); },
  changed() { // the game was saved on this device
    if (!this.session) return;
    const m = get(SYNC); if (m && !m.dirty) { m.dirty = true; put(SYNC, m); }
    if (!this.timer) this.timer = setTimeout(() => { this.timer = 0; this.push(); }, PUSH_EVERY);
  },
  push(closing = false) {
    if (!this.session || this.stopped || this.pick) return Promise.resolve(false);
    if (this.busy) return closing ? this.busy : this.busy.then(() => (get(SYNC)?.dirty ? this.push() : true));
    this.busy = this.send(closing).catch((e) => { this.error = e.message; return false; }).finally(() => { this.busy = null; this.onchange(); });
    return this.busy;
  },
  async send(closing) {
    if (!this.ready) { const row = await this.fetch(); this.busy = null; this.settle(row); return false; } // we were offline at the start
    const m = get(SYNC), save = get(SAVE); if (!m || m.uid !== this.session.uid || !m.dirty || !save) return false;
    const token = closing && Date.now() < this.session.until ? this.session.access : await this.token(); // a closing page can't wait
    const sid = Math.random().toString(36).slice(2) + Date.now().toString(36);
    m.sent = [...(m.sent || []), sid].slice(-20); m.dirty = false; put(SYNC, m);
    try {
      const o = { token, keepalive: closing, headers: { Prefer: 'return=representation' }, body: { data: { ...save, sid } } };
      const [row] = m.rev ? await call(`/rest/v1/saves?user_id=eq.${m.uid}&rev=eq.${m.rev}&select=rev,updated_at`, { ...o, method: 'PATCH' }) : await call('/rest/v1/saves?select=rev,updated_at', o);
      if (!row) throw new Fail('newer', 409);
      const n = get(SYNC); n.rev = row.rev; delete n.sent; put(SYNC, n); this.savedAt = new Date(row.updated_at); this.error = null; return true;
    } catch (e) {
      const n = get(SYNC); if (n) { n.dirty = true; put(SYNC, n); }
      if (e.status === 409) { this.ready = false; const row = await this.fetch(); this.settle(row); return false; } // saved from another device meanwhile
      throw e;
    }
  },
};

// ---------- the account screen ----------
export const cleanUser = (s) => (/^[A-Za-z0-9_]{3,14}$/.test(s.trim()) ? s.trim() : null);
export function initAccountUI({ back, hide }) {
  const box = $('acc'), views = ['Home', 'Form', 'In', 'Pick']; let mode = 'in', working = false, force = false;
  const status = (t, bad = false) => { $('accStatus').textContent = t || ''; $('accStatus').classList.toggle('bad', bad); };
  const show = (v) => { for (const k of views) $('acc' + k).classList.toggle('hidden', k !== v); box.scrollTop = 0; };
  const isOpen = () => !box.classList.contains('hidden');
  const guest = () => { try { return localStorage.getItem(NAME) || ''; } catch (e) { return ''; } };
  const setName = (n) => { try { localStorage.setItem(NAME, n); } catch (e) { /* ignore */ } $('mpName').value = n; };
  const about = (s) => `${fmtMoney(Math.floor(+s?.money || 0))} · ${Math.floor(+s?.missionIndex || 0)} missions done`;
  function draw() {
    const a = account, s = a.session;
    $('btnAccount').textContent = s ? `ACCOUNT: ${s.name}` : guest() ? `GUEST: ${guest()}` : 'LOG IN / GUEST';
    $('mpName').readOnly = !!s; if (s) $('mpName').value = s.name;
    $('accNote').textContent = s ? (a.pick ? 'Choose which save to use' : a.stopped ? 'A newer save is on your account' : a.savedAt ? '' : a.error ? 'Offline: saving on this device for now' : 'Checking your save…') : '';
    if (!isOpen()) return;
    if (s) {
      $('accWho').textContent = s.name;
      $('accSaved').textContent = a.error ? a.error + ' Your progress is safe on this device and is sent later.' : a.savedAt ? `Saved to your account at ${a.savedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : '';
      if (a.pick) { $('accCloud').textContent = `${about(a.pick.data)} · saved ${new Date(a.pick.updated_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`; $('accDevice').textContent = about(get(SAVE)); }
      show(a.pick ? 'Pick' : 'In');
    } else if ($('accForm').classList.contains('hidden')) show('Home');
  }
  account.onchange = () => { if (account.pick && !isOpen() && !G.started && !$('menu').classList.contains('hidden')) open(); draw(); };
  const open = () => { hide(); markOpened(); document.body.classList.add('mpOpen'); box.classList.remove('hidden'); status(''); $('accGuestName').value = guest() || 'Player' + Math.floor(10 + Math.random() * 90); show('Home'); draw(); };
  const close = () => { box.classList.add('hidden'); document.body.classList.remove('mpOpen'); draw(); back(); };
  const form = (m) => {
    mode = m; status(''); $('accTitle').textContent = m === 'up' ? 'Make an account' : 'Log in'; $('accGo').textContent = m === 'up' ? 'SIGN UP' : 'LOG IN';
    for (const el of document.querySelectorAll('.accUp')) el.classList.toggle('hidden', m !== 'up');
    $('accPass').value = $('accPass2').value = ''; $('accPass').autocomplete = m === 'up' ? 'new-password' : 'current-password'; show('Form');
  };
  const run = async (fn) => { if (justOpened() || working) return; working = true; try { await fn(); } catch (e) { status(e.message || 'Something went wrong. Try again.', true); } working = false; };
  $('btnAccount').onclick = () => { if (!justOpened()) open(); };
  $('accLogin').onclick = () => { if (!justOpened()) form('in'); }; $('accSignup').onclick = () => { if (!justOpened()) form('up'); };
  $('accGuest').onclick = () => run(async () => {
    setName(cleanName($('accGuestName').value)); close();
  });
  $('accForm').onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      const n = cleanUser($('accUser').value), p = $('accPass').value; if (!n) throw new Error('Usernames are 3 to 14 letters, numbers or _.');
      if (mode === 'up') { if (p.length < 8) throw new Error('Use a password with at least 8 characters.'); if (p !== $('accPass2').value) throw new Error('The two passwords are different.'); } else if (!p) throw new Error('Type your password.');
      status(mode === 'up' ? 'Making your account…' : 'Logging in…'); $('accGo').disabled = true;
      try { await (mode === 'up' ? account.signUp(n, p) : account.logIn(n, p)); } finally { $('accGo').disabled = false; }
      $('accPass').value = $('accPass2').value = ''; status(mode === 'up' ? 'Your account is ready!' : 'Logged in!'); show('In'); draw();
    });
  };
  $('accOut').onclick = () => run(async () => { status('Saving…'); if (!(await account.logOut(force))) { force = true; $('accOut').textContent = 'LOG OUT ANYWAY'; throw new Error('Your latest progress isn\'t on your account yet. If you log out now, you lose it.'); } });
  $('accUseCloud').onclick = () => run(async () => account.keepCloud());
  $('accUseDevice').onclick = () => run(async () => { await account.keepDevice(); draw(); });
  $('accBack').onclick = () => { if (justOpened() || working) return; if (!$('accForm').classList.contains('hidden')) { status(''); show('Home'); return; } markOpened(); close(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (G.started) G.save(); account.push(true); } });
  draw(); account.start();
}
