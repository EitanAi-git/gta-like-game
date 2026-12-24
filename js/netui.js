// The multiplayer (beta) screen: invites, reply codes and the list of players.
import { G, justOpened, markOpened } from './state.js';
import { session as net, cleanName, MAX_PLAYERS } from './net.js';
import { unpack } from './rtc.js';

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
  const open = () => { game.hide(); markOpened(); document.body.classList.add('mpOpen'); box.classList.remove('hidden'); status(net.message || '', !!net.message); net.message = null; show(view === 'host' && net.invites.size ? 'host' : net.on ? 'game' : view === 'guest' && net.trying ? 'guest' : 'home'); };
  const close = () => { box.classList.add('hidden'); document.body.classList.remove('mpOpen'); };
  // a button that ignores the tap that opened the screen, runs once at a time and shows what went wrong
  const on = (id, fn) => { $(id).onclick = async () => {
    if (justOpened() || busy) return; busy = true;
    try { await fn(); } catch (e) { status(e.message || 'Something went wrong. Try again.', true); }
    busy = false;
  }; };

  function list() {
    const el = $('mpList'); el.textContent = '';
    const row = (n, color, info, go) => {
      const d = document.createElement('div'); d.className = 'mpPlayer';
      const b = document.createElement('b'); b.textContent = n; b.style.color = color; const s = document.createElement('small'); s.textContent = info; d.append(b, s);
      if (go) { const g = document.createElement('button'); g.className = 'btn'; g.textContent = 'GO TO'; g.disabled = G.wanted.stars > 0 || G.player.dead; g.onclick = () => { if (justOpened()) return; close(); game.play(); go(); }; d.append(g); }
      el.append(d);
    };
    row(net.name || 'You', '#fff', net.isHost ? 'you · host' : 'you');
    for (const p of net.peers.values()) row(p.name, p.color, [p.id === 0 ? 'host' : '', p.away ? 'away' : p.ping === null ? '' : `${Math.round(p.ping)} ms`].filter(Boolean).join(' · '), p.known && (() => net.goTo(p.id)));
    $('mpPvp').checked = net.pvp; $('mpPvp').disabled = !net.isHost;
    $('mpMore').classList.toggle('hidden', !net.isHost || net.count >= MAX_PLAYERS);
  }
  setInterval(() => { if (isOpen() && view === 'game') list(); }, 1000);
  net.onchange = () => {
    if (!isOpen()) return;
    if (view === 'game' && !net.on) { status(net.message || 'You left the game.'); net.message = null; show('home'); } else if (view === 'game') list();
  };

  const copy = async (id) => {
    const t = $(id); let ok = false;
    try { await navigator.clipboard.writeText(t.value); ok = true; } catch (e) { t.focus(); t.select(); try { ok = document.execCommand('copy'); } catch (x) { /* select it by hand */ } }
    status(ok ? 'Copied. Now send it to your friend.' : 'Select the text and copy it.');
  };
  const share = async (data) => { try { await navigator.share(data); } catch (e) { if (e.name !== 'AbortError') throw new Error('Sharing didn\'t work here. Use COPY.'); } };
  for (const b of ['mpShareInvite', 'mpShareReply']) $(b).classList.toggle('hidden', !navigator.share);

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
  on('mpInvite', invite); on('mpMore', invite);
  on('mpJoin', () => join($('mpInviteIn').value));
  on('mpCopyInvite', () => copy('mpInviteOut')); on('mpCopyReply', () => copy('mpReplyOut'));
  on('mpShareInvite', () => share({ title: 'Harbor City Hustle', text: 'Play with me!', url: $('mpInviteOut').value }));
  on('mpShareReply', () => share({ text: $('mpReplyOut').value }));
  on('mpConnect', async () => { status('Connecting…'); const p = await net.accept($('mpReplyIn').value); game.start(); status(`${p.name} joined!`); show('game'); });
  on('mpPlay', () => { close(); game.play(); });
  on('mpLeave', () => { $('mpInvite').classList.remove('hidden'); $('mpJoin').classList.remove('big'); net.leave(); status('You left the game.'); show('home'); });
  $('mpPvp').onchange = () => { if (net.isHost) net.pvp = $('mpPvp').checked; };
  $('mpBack').onclick = () => {
    if (justOpened()) return; markOpened();
    if (view === 'guest' && net.trying) { net.trying.close(); net.trying = null; }
    if (view === 'host' || view === 'guest') { status(''); show(net.on ? 'game' : 'home'); return; }
    $('mpInvite').classList.remove('hidden'); $('mpJoin').classList.remove('big'); // no longer answering a link
    close(); game.back();
  };
  addEventListener('pagehide', (e) => { if (!e.persisted) net.leave(); });

  // opened from an invite link
  const fromLink = () => {
    const c = location.hash.startsWith('#join=') && location.hash.slice(6); if (!c) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (net.on) return;
    setTimeout(() => { open(); $('mpInviteIn').value = c; const ok = unpack(c); $('mpInvite').classList.toggle('hidden', !!ok); $('mpJoin').classList.toggle('big', !!ok); status(ok ? 'A friend invited you! Check your name and press JOIN.' : 'This invite link is broken. Ask your friend to send it again.', !ok); }, 0);
  };
  addEventListener('hashchange', fromLink); fromLink();
}
