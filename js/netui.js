// The multiplayer (beta) screen: the 6-digit code, joining, and the list of players.
// Invite links with reply codes are the backup for when the code service can't be reached.
import { G, justOpened, markOpened } from './state.js';
import { session as net, cleanName, MAX_PLAYERS } from './net.js';
import { unpack } from './rtc.js';
import { cleanCode } from './room.js';

const $ = (id) => document.getElementById(id);
const NAME_KEY = 'hch_name';
export function initNetUI(game) {
  const box = $('mp'), views = { home: $('mpHome'), host: $('mpHost'), guest: $('mpGuest'), game: $('mpGame') };
  let view = 'home', busy = false;
  let name = ''; try { name = localStorage.getItem(NAME_KEY) || ''; } catch (e) { /* storage unavailable */ }
  $('mpName').value = name || 'Player' + Math.floor(10 + Math.random() * 90);
  const myName = () => { const n = cleanName($('mpName').value); try { localStorage.setItem(NAME_KEY, n); } catch (e) { /* ignore */ } return n; };
  const status = (t, bad = false) => { $('mpStatus').textContent = t || ''; $('mpStatus').classList.toggle('bad', bad); };
  const show = (v) => { view = v; for (const k in views) views[k].classList.toggle('hidden', k !== v); if (v === 'game') list(); box.scrollTop = 0; };
  const isOpen = () => !box.classList.contains('hidden');
  const open = () => { game.hide(); markOpened(); document.body.classList.add('mpOpen'); box.classList.remove('hidden'); status(net.message || '', !!net.message); net.message = null; show(view === 'host' && net.invites.size ? 'host' : net.on || net.room ? 'game' : view === 'guest' && net.trying ? 'guest' : 'home'); };
  const close = () => { box.classList.add('hidden'); document.body.classList.remove('mpOpen'); };
  // a button that ignores the tap that opened the screen, runs once at a time and shows what went wrong
  const on = (id, fn) => { $(id).onclick = async () => {
    if (justOpened() || busy) return; busy = true;
    try { await fn(); } catch (e) { status(e.message || 'Something went wrong. Try again.', true); }
    busy = false;
  }; };

  function list() {
    const el = $('mpList'); el.textContent = '';
    const code = net.room && net.room.code; G.roomCode = code ? `${code.slice(0, 3)} ${code.slice(3)}` : null;
    $('mpRoom').classList.toggle('hidden', !code); $('mpCode').textContent = G.roomCode || ''; $('mpCode').classList.toggle('off', !net.room?.live || net.count >= MAX_PLAYERS);
    const row = (n, color, info, go, kick) => {
      const d = document.createElement('div'); d.className = 'mpPlayer';
      const b = document.createElement('b'); b.textContent = n; b.style.color = color; const s = document.createElement('small'); s.textContent = info; d.append(b, s);
      if (go) { const g = document.createElement('button'); g.className = 'btn'; g.textContent = 'GO TO'; g.disabled = G.wanted.stars > 0 || G.player.dead; g.onclick = () => { if (justOpened()) return; close(); game.play(); go(); }; d.append(g); }
      if (kick) { const g = document.createElement('button'); g.className = 'btn'; g.textContent = 'REMOVE'; g.onclick = () => { if (justOpened()) return; kick(); if (net.room) newCode().catch((e) => status(e.message, true)); }; d.append(g); }
      el.append(d);
    };
    row(net.name || 'You', '#fff', net.isHost ? 'you · host' : 'you');
    for (const p of net.peers.values()) row(p.name, p.color, [p.id === 0 ? 'host' : '', p.away ? 'away' : p.ping === null ? '' : `${Math.round(p.ping)} ms`].filter(Boolean).join(' · '), p.known && (() => net.goTo(p.id)), net.isHost && (() => net.kick(p.id)));
    if (net.room && !net.on) { const d = document.createElement('div'); d.className = 'mpPlayer'; d.textContent = net.room.live ? 'Waiting for friends to join…' : 'Reconnecting to the code service…'; el.append(d); }
    $('mpPvp').checked = net.pvp; $('mpPvp').disabled = !net.isHost;
  }
  setInterval(() => { if (isOpen() && view === 'game') list(); }, 1000);
  net.onchange = () => {
    if (net.on) game.start();
    if (!net.room) G.roomCode = null;
    if (!isOpen()) return;
    if (view === 'game' && !net.on && !net.room) { status(net.message || 'You left the game.'); net.message = null; show('home'); } else if (view === 'game') list();
  };

  const copy = async (id) => {
    const t = $(id); let ok = false;
    try { await navigator.clipboard.writeText(t.value); ok = true; } catch (e) { t.focus(); t.select(); try { ok = document.execCommand('copy'); } catch (x) { /* select it by hand */ } }
    status(ok ? 'Copied. Now send it to your friend.' : 'Select the text and copy it.');
  };
  const share = async (data) => { try { await navigator.share(data); } catch (e) { if (e.name !== 'AbortError') throw new Error('Sharing didn\'t work here. Use COPY.'); } };
  for (const b of ['mpShareInvite', 'mpShareReply']) $(b).classList.toggle('hidden', !navigator.share);

  async function newCode() { status('Getting a new code…'); await net.newCode(); status('The old code no longer works.'); show('game'); }
  async function hostGame() {
    status('Getting your code…');
    try { await net.host(myName()); } catch (e) { $('mpInvite').classList.remove('hidden'); throw e; }
    game.start(); status(''); show('game');
  }
  async function joinGame() {
    const v = $('mpCodeIn').value; if (unpack(v)) return join(v); // an invite link works here too
    const code = cleanCode(v); if (!code) throw new Error('Type the 6 numbers your friend gave you.');
    status('Joining…'); $('mpJoin').disabled = true;
    try { await net.joinCode(code, myName()); } finally { $('mpJoin').disabled = false; }
    game.start(); if (!isOpen()) open(); $('mpCodeIn').value = ''; status('Connected!'); show('game');
  }
  async function invite() {
    status('Making an invite…'); const code = await net.invite(myName());
    $('mpInviteOut').value = `${location.origin}${location.pathname}#join=${code}`; $('mpReplyIn').value = ''; status(''); show('host');
  }
  async function join(str) {
    status('Reading the invite…'); const j = await net.join(str, myName());
    $('mpReplyOut').value = j.code; status(''); show('guest');
    j.done.then(() => { game.start(); if (!isOpen()) open(); status('Connected!'); show('game'); }, (e) => { if (view === 'guest') { show('home'); status(e.message, true); } });
  }
  for (const b of document.querySelectorAll('.btnMulti')) b.onclick = () => { if (!justOpened()) open(); };
  on('mpInvite', invite); on('mpHostBtn', hostGame); on('mpNewCode', newCode); on('mpJoin', joinGame);
  $('mpCodeIn').onkeydown = (e) => { if (e.key === 'Enter') $('mpJoin').click(); };
  on('mpCopyCode', async () => { try { await navigator.clipboard.writeText(net.room.code); status('Code copied.'); } catch (e) { status('Couldn\'t copy. Just read out the numbers.'); } });
  on('mpCopyInvite', () => copy('mpInviteOut')); on('mpCopyReply', () => copy('mpReplyOut'));
  on('mpShareInvite', () => share({ title: 'Harbor City Hustle', text: 'Play with me!', url: $('mpInviteOut').value }));
  on('mpShareReply', () => share({ text: $('mpReplyOut').value }));
  on('mpConnect', async () => { status('Connecting…'); const p = await net.accept($('mpReplyIn').value); game.start(); status(`${p.name} joined!`); show('game'); });
  on('mpPlay', () => { close(); game.play(); });
  on('mpLeave', () => { net.leave(); G.roomCode = null; status('You left the game.'); show('home'); });
  $('mpPvp').onchange = () => { if (net.isHost) net.pvp = $('mpPvp').checked; };
  $('mpBack').onclick = () => {
    if (justOpened()) return; markOpened();
    if (view === 'guest' && net.trying) { net.trying.close(); net.trying = null; }
    if (view === 'host' || view === 'guest') { status(''); show(net.on ? 'game' : 'home'); return; }
    close(); game.back();
  };
  addEventListener('pagehide', (e) => { if (!e.persisted) net.leave(); });

  // opened from an invite link
  const fromLink = () => {
    const c = location.hash.startsWith('#join=') && location.hash.slice(6); if (!c) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (net.on) return;
    setTimeout(() => { open(); $('mpCodeIn').value = c; const ok = unpack(c); status(ok ? 'A friend invited you! Check your name and press JOIN.' : 'This invite link is broken. Ask your friend to send it again.', !ok); }, 0);
  };
  addEventListener('hashchange', fromLink); fromLink();
}
