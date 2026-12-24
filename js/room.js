// 6-digit game codes. Two browsers can't find each other by a short code alone, so PeerJS and its free public service
// introduce them. After that the players are connected directly. The library loads only when someone hosts or joins.
import { Link, ICE } from './rtc.js';

const PREFIX = 'harbor-city-hustle-';
const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
export const cleanCode = (s) => { const d = String(s).replace(/[\s-]/g, ''); return /^\d{6}$/.test(d) ? d : null; };
const DOWN = 'Couldn\'t reach the code service. Check your internet and try again.';

let lib = null;
const load = () => lib || (lib = new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = new URL('../lib/peerjs.min.js', import.meta.url).href;
  s.onload = ok; s.onerror = () => { lib = null; s.remove(); no(new Error(DOWN)); }; document.head.append(s);
}));
const newPeer = (id) => { const o = { debug: 0, config: { iceServers: ICE }, ...globalThis.HCH_ROOM_SERVER }; return id ? new window.Peer(id, o) : new window.Peer(o); }; // tests use their own server

// The host's side: keeps the code working for as long as the game is open.
export class Room {
  constructor(onlink, onstate) {
    this.onlink = onlink; this.onstate = onstate; this.code = null; this.live = false;
    this.wake = () => { if (!document.hidden) this.again(); }; document.addEventListener('visibilitychange', this.wake);
  }
  async open() {
    try { await load(); return await this.connect(8); } catch (e) { this.close(); throw e; }
  }
  connect(tries) {
    return new Promise((ok, no) => {
      const code = newCode(), peer = (this.peer = newPeer(PREFIX + code)), t = setTimeout(() => no(new Error(DOWN)), 12000);
      peer.on('open', () => { clearTimeout(t); this.code = code; this.live = true; ok(code); this.onstate(); });
      peer.on('connection', (c) => { if (this.closed) c.close(); else this.onlink(new Link(c)); });
      peer.on('call', (c) => c.close());
      peer.on('disconnected', () => { if (this.closed || !this.code) return; this.live = false; this.onstate(); clearTimeout(this.timer); this.timer = setTimeout(() => this.again(), 3000); });
      peer.on('error', (e) => {
        if (this.code) return; // already open: 'disconnected' handles it
        clearTimeout(t); peer.destroy();
        if (e.type === 'unavailable-id' && tries > 1) this.connect(tries - 1).then(ok, no); else no(new Error(DOWN)); // someone else's code: take another
      });
    });
  }
  again() { if (!this.closed && this.code && this.peer.disconnected && !this.peer.destroyed) this.peer.reconnect(); }
  // stop taking new players; the ones already here stay connected
  close() { this.closed = true; this.live = false; clearTimeout(this.timer); document.removeEventListener('visibilitychange', this.wake); if (this.peer && !this.peer.destroyed) this.peer.disconnect(); }
}

// The friend's side: a link to whoever has this code. It isn't open yet; link.fail (set by the caller) hears what went wrong.
export async function knock(code) {
  await load();
  const peer = newPeer();
  await new Promise((ok, no) => { const t = setTimeout(() => { peer.destroy(); no(new Error(DOWN)); }, 12000); peer.on('open', () => { clearTimeout(t); ok(); }); peer.on('error', () => { clearTimeout(t); peer.destroy(); no(new Error(DOWN)); }); });
  const link = new Link(peer.connect(PREFIX + code, { reliable: true, serialization: 'raw' }));
  peer.on('error', (e) => { if (!link.open) link.fail(e.type === 'peer-unavailable' ? `No game found with code ${code}. Check the code, and that your friend still has the game open.` : DOWN); });
  link.done = () => peer.disconnect(); // connected: the service isn't needed any more
  link.after = () => peer.destroy();
  return link;
}
