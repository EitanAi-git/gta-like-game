// 6-digit game codes. Two browsers can't find each other by a short code alone, so the free public PeerJS service
// passes one small hello each way (the packed codes from rtc.js). After that the players are connected directly.
const SERVER = 'wss://0.peerjs.com/peerjs?key=peerjs';
const PREFIX = 'harbor-city-hustle-', MAX_HELLO = 1200;
const url = () => globalThis.HCH_ROOM_SERVER || SERVER; // tests use their own server
const word = () => [...crypto.getRandomValues(new Uint8Array(12))].map((v) => v.toString(36)).join('');
const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
export const cleanCode = (s) => { const d = String(s).replace(/[\s-]/g, ''); return /^\d{6}$/.test(d) ? d : null; };
const DOWN = 'Couldn\'t reach the code service. Check your internet and try again.';

class Line { // one connection to the service
  constructor(id, token, on) {
    this.on = on; this.ws = new WebSocket(`${url()}&id=${id}&token=${token}&version=1.5.5`);
    this.ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m && typeof m === 'object') on(m.type, m); };
    this.ws.onclose = () => { clearInterval(this.beat); if (!this.done) { this.done = true; on('CLOSED', {}); } };
    this.beat = setInterval(() => this.send({ type: 'HEARTBEAT' }), 5000);
  }
  send(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { this.done = true; clearInterval(this.beat); this.ws.close(); }
}

// The host's side: keeps the code working for as long as the game is open.
export class Room {
  constructor(answer, onstate) { this.answer = answer; this.onstate = onstate; this.code = null; this.live = false; this.token = word(); this.wake = () => { if (!document.hidden && !this.live) this.connect(); }; document.addEventListener('visibilitychange', this.wake); }
  open() { return new Promise((ok, no) => { this.ready = ok; this.failed = no; this.timer = setTimeout(() => { this.close(); no(new Error(DOWN)); }, 12000); this.tries = 0; this.connect(); }); }
  connect() {
    if (this.closed) return; clearTimeout(this.again); if (this.line) this.line.close();
    const code = this.code || newCode();
    const line = (this.line = new Line(PREFIX + code, this.token, async (type, m) => {
      if (this.closed || line !== this.line) return;
      if (type === 'OPEN') { this.code = code; this.live = true; clearTimeout(this.timer); this.ready(code); this.onstate(); }
      else if (type === 'ID-TAKEN') { line.close(); this.code = null; if (++this.tries < 8) this.connect(); } // someone else's code: take another
      else if (type === 'ERROR' || type === 'CLOSED') { line.close(); this.live = false; this.onstate(); this.again = setTimeout(() => this.connect(), 3000); }
      else if (type === 'OFFER' && typeof m.src === 'string' && m.payload && typeof m.payload.hello === 'string' && m.payload.hello.length < MAX_HELLO) {
        let payload; try { payload = { hello: await this.answer(m.payload.hello) }; } catch (e) { payload = { no: e.message }; }
        line.send({ type: 'ANSWER', dst: m.src, payload });
      }
    }));
  }
  close() { this.closed = true; this.live = false; clearTimeout(this.again); clearTimeout(this.timer); if (this.line) this.line.close(); document.removeEventListener('visibilitychange', this.wake); }
}

// The friend's side: send our hello to whoever has this code and return theirs.
export function knock(code, hello) {
  return new Promise((ok, no) => {
    let line = null; const end = (fn, v) => { clearTimeout(t); if (line) line.close(); fn(v); };
    const none = `No game found with code ${code}. Check the code, and that your friend still has the game open.`;
    let up = false; const t = setTimeout(() => end(no, new Error(up ? none : DOWN)), 15000);
    line = new Line(PREFIX + 'guest-' + word(), word(), (type, m) => {
      if (type === 'OPEN') { up = true; line.send({ type: 'OFFER', dst: PREFIX + code, payload: { hello } }); }
      else if (type === 'ANSWER' && m.src === PREFIX + code && m.payload) typeof m.payload.hello === 'string' && m.payload.hello.length < MAX_HELLO ? end(ok, m.payload.hello) : end(no, new Error(String(m.payload.no || none).slice(0, 160)));
      else if (type === 'EXPIRE' || type === 'LEAVE') end(no, new Error(none));
      else if (type === 'ERROR' || type === 'CLOSED' || type === 'ID-TAKEN') end(no, new Error(DOWN));
    });
  });
}
