// Direct browser-to-browser connections (WebRTC) without a game server.
// The host makes an invite code, the friend answers with a reply code. Each code holds only what a browser
// needs to find and check the other one, packed into about 130 characters.

// Public address lookup: tells a browser its own internet address. No game data goes through it.
export const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const INVITE = 1, REPLY = 2;

// ---------- codes ----------
const b64 = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const check = (a) => a.reduce((s, v) => (s * 31 + v) & 0xffff, 7);
const hex = (s) => s.match(/../g).map((h) => parseInt(h, 16));
const unhex = (a, sep = '') => [...a].map((v) => v.toString(16).padStart(2, '0')).join(sep);

function ip6(s) { // text address to 16 bytes, or null
  if (s.includes('.')) return null;
  const [a, b] = s.split('::'), A = a ? a.split(':') : [], B = b ? b.split(':') : [];
  const all = b === undefined ? A : [...A, ...Array(Math.max(0, 8 - A.length - B.length)).fill('0'), ...B];
  return all.length === 8 ? all.flatMap((h) => { const v = parseInt(h, 16); return [v >> 8, v & 255]; }) : null;
}
export function pack(type, id, sdp) {
  const get = (re) => (sdp.match(re) || [])[1] || '';
  const out = [type, ...id], str = (s) => out.push(s.length, ...[...s].map((c) => c.charCodeAt(0)));
  str(get(/a=ice-ufrag:(\S+)/)); str(get(/a=ice-pwd:(\S+)/));
  const fp = hex(get(/a=fingerprint:sha-256 (\S+)/i).replace(/:/g, '')); if (fp.length !== 32) throw new Error('no fingerprint');
  out.push(...fp);
  const cands = [], seen = new Set();
  for (const m of sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (host|srflx)/gi)) {
    const [, addr, port, typ] = m, key = addr + port; if (seen.has(key)) continue; seen.add(key);
    const pub = typ === 'srflx' ? 8 : 0, p = [port >> 8, port & 255];
    if (/^\d+\.\d+\.\d+\.\d+$/.test(addr)) cands.push([1 | pub, ...addr.split('.').map(Number), ...p]);
    else if (/^[0-9a-f-]{36}\.local$/i.test(addr)) cands.push([2 | pub, ...hex(addr.slice(0, 36).replace(/-/g, '')), ...p]);
    else { const a = ip6(addr); if (a) cands.push([3 | pub, ...a, ...p]); }
  }
  cands.sort((a, b) => (b[0] & 8) - (a[0] & 8)); // internet addresses first, in case there are too many
  const use = cands.slice(0, 8); out.push(use.length, ...use.flat());
  const c = check(out); out.push(c >> 8, c & 255);
  return b64(Uint8Array.from(out));
}
// Accepts a bare code, a whole link, or a message with the code somewhere in it.
export function unpack(text) {
  const parts = String(text).slice(0, 4000).match(/[A-Za-z0-9_-]{90,600}/g) || [];
  for (const part of parts) {
    try {
      const a = [...unb64(part)], c = a.splice(-2); if (check(a) !== c[0] * 256 + c[1]) continue;
      let i = 0; const take = (n) => { if (i + n > a.length) throw new Error('short'); return a.slice(i, (i += n)); }, str = () => String.fromCharCode(...take(take(1)[0]));
      const type = take(1)[0], id = take(4), ufrag = str(), pwd = str(), fp = take(32), cands = [];
      if (!/^[\w+/=-]+$/.test(ufrag) || !/^[\w+/=-]+$/.test(pwd)) continue;
      for (let n = take(1)[0], k = 0; k < n; k++) {
        const kind = take(1)[0], q = kind & 7, b = take(q === 1 ? 4 : 16), port = take(2), h = unhex(b);
        const addr = q === 1 ? b.join('.') : q === 2 ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}.local` : h.match(/.{4}/g).join(':');
        cands.push(`candidate:${k + 1} 1 udp ${kind & 8 ? 1686052607 - k : 2122260223 - k} ${addr} ${port[0] * 256 + port[1]} typ ${kind & 8 ? 'srflx raddr 0.0.0.0 rport 0' : 'host'}`);
      }
      const sdp = ['v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
        `a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`, 'a=ice-options:trickle', `a=fingerprint:sha-256 ${unhex(fp, ':').toUpperCase()}`, `a=setup:${type === INVITE ? 'actpass' : 'active'}`,
        'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', ...cands.map((l) => 'a=' + l), ''].join('\r\n');
      return { type: type === INVITE ? 'invite' : 'reply', key: unhex(id), id, sdp, cands };
    } catch (e) { /* not a code, try the next piece */ }
  }
  return null;
}

// ---------- one connection ----------
export class Link {
  constructor(conn = null) { // conn: a PeerJS connection to build on (6-digit codes)
    this.conn = conn; this.pc = conn ? conn.peerConnection : new RTCPeerConnection({ iceServers: ICE }); this.fail = () => this.close();
    this.open = this.closed = false; this.onopen = this.onmessage = this.onclose = () => {};
    // events must all arrive, in order; positions are sent so often that a lost one doesn't matter
    this.ev = this.pc.createDataChannel('events', { negotiated: true, id: conn ? 20 : 0 });
    this.pos = this.pc.createDataChannel('positions', { negotiated: true, id: conn ? 21 : 1, ordered: false, maxRetransmits: 0 });
    for (const c of [this.ev, this.pos]) {
      c.onopen = () => { if (!this.open && this.ev.readyState === 'open' && this.pos.readyState === 'open') { this.open = true; this.onopen(); } };
      c.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (Array.isArray(m)) this.onmessage(m); };
      c.onclose = () => this.close();
    }
    if (conn) { conn.on('close', () => this.close()); conn.on('error', () => this.close()); }
    this.pc.addEventListener('connectionstatechange', () => { const s = this.pc.connectionState; if (s === 'closed' || (s === 'failed' && this.open)) this.close(); });
  }
  send(m, fast = false) {
    const c = fast ? this.pos : this.ev;
    if (c.readyState !== 'open' || (fast && c.bufferedAmount > 60000)) return; // slow connection: skip old positions
    try { c.send(typeof m === 'string' ? m : JSON.stringify(m)); } catch (e) { /* closing */ }
  }
  close() {
    if (this.closed) return;
    this.closed = true; clearInterval(this.retry);
    try { if (this.conn) this.conn.close(); else this.pc.close(); } catch (e) { /* already closed */ }
    if (this.after) this.after();
    this.onclose(this.open);
  }
  gathered() { // wait until the browser knows its addresses (at most 4 seconds)
    const pc = this.pc;
    return new Promise((ok) => {
      if (pc.iceGatheringState === 'complete') return ok();
      const t = setTimeout(ok, 4000);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } });
    });
  }
  async invite() {
    this.id = [...crypto.getRandomValues(new Uint8Array(4))]; this.key = unhex(this.id);
    await this.pc.setLocalDescription(await this.pc.createOffer()); await this.gathered();
    return pack(INVITE, this.id, this.pc.localDescription.sdp);
  }
  async reply(inv) {
    await this.pc.setRemoteDescription({ type: 'offer', sdp: inv.sdp });
    await this.pc.setLocalDescription(await this.pc.createAnswer()); await this.gathered();
    // The host can take minutes to paste the reply, and browsers stop trying before that: keep trying.
    this.retry = setInterval(() => { if (this.open) clearInterval(this.retry); else for (const c of inv.cands) this.pc.addIceCandidate({ candidate: c, sdpMid: '0', sdpMLineIndex: 0 }).catch(() => {}); }, 4000);
    return pack(REPLY, inv.id, this.pc.localDescription.sdp);
  }
  accept(rep) { return this.pc.setRemoteDescription({ type: 'answer', sdp: rep.sdp }); }
}
