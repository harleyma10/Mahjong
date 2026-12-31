// The online version, for Cloudflare. The game's files are served as they are, and each room is one Durable Object.
import { DurableObject } from 'cloudflare:workers';
import roomFile from '../game/room.js';
import freedomFile from '../game/freedom/room.js';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0, O, 1, I or L, which look alike
const KEEP_EMPTY = 60 * 60 * 1000; // an empty room is deleted after an hour
const SILENT = 75000; // pages say hello every 15 seconds, so this long without a word means they are gone

const newCode = () => [...crypto.getRandomValues(new Uint8Array(4))].map((b) => LETTERS[b % LETTERS.length]).join('');

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    // Two games on one site: the proper one, and the no-rules one under /freedom/.
    const freedom = pathname.startsWith('/freedom/');
    const rooms = freedom ? env.FREEDOM_ROOMS : env.ROOMS;
    const path = freedom ? pathname.slice('/freedom'.length) : pathname;
    if (path === '/api/rooms' && request.method === 'POST') {
      for (let i = 0; i < 10; i++) {
        const code = newCode();
        if (await rooms.getByName(code).open(code)) return Response.json({ code });
      }
      return new Response('Try again', { status: 503 });
    }
    const match = path.match(/^\/api\/rooms\/([A-Z0-9]{4})\/ws$/);
    if (match) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      // Only our own page may connect.
      const origin = request.headers.get('Origin');
      if (origin && new URL(origin).host !== new URL(request.url).host) return new Response('Not allowed', { status: 403 });
      return rooms.getByName(match[1]).fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};

export class MahjongRoom extends DurableObject {
  static Room = roomFile.Room;

  constructor(ctx, env) {
    super(ctx, env);
    this.sockets = [null, null, null, null];
    this.timer = null;
    this.room = null;
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get('room');
      if (saved) { this.make(saved.s.code); this.room.restore(saved); }
    });
  }

  make(code) {
    this.room = new this.constructor.Room({
      send: (seat, m) => { try { this.sockets[seat]?.send(JSON.stringify(m)); } catch { /* it is closing */ } },
      now: () => Date.now(),
      moved: (from, to) => { this.sockets[to] = this.sockets[from]; this.sockets[from] = null; },
      setTimer: (ms) => { clearTimeout(this.timer); this.timer = ms === null ? null : setTimeout(() => this.room.tick(), ms); },
      save: () => { this.ctx.storage.put('room', JSON.parse(JSON.stringify(this.room))); },
    }, { code });
  }

  async open(code) {
    if (this.room) return false;
    this.make(code);
    await this.ctx.storage.put('room', JSON.parse(JSON.stringify(this.room)));
    await this.ctx.storage.setAlarm(Date.now() + KEEP_EMPTY);
    return true;
  }

  async alarm() {
    if (this.room && this.room.anyoneHere()) return this.ctx.storage.setAlarm(Date.now() + KEEP_EMPTY);
    clearTimeout(this.timer);
    this.room = null;
    await this.ctx.storage.deleteAll();
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    let joined = false;
    const at = () => this.sockets.indexOf(server); // players can move seats in the waiting room
    const refuse = (text) => { server.send(JSON.stringify({ t: 'error', text })); server.close(1000, 'refused'); };
    let heard = Date.now();
    const watch = setInterval(() => {
      if (Date.now() - heard < SILENT) return;
      gone();
      server.close(4002, 'no answer');
    }, 15000);
    const gone = () => {
      clearInterval(watch);
      const seat = at();
      if (seat < 0) return;
      this.sockets[seat] = null;
      this.room?.drop(seat);
    };
    server.addEventListener('message', ({ data }) => {
      heard = Date.now();
      if (typeof data !== 'string' || data.length > 2000) return;
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (!m || m.t === 'ping') return;
      if (!joined) {
        if (m.t !== 'join') return;
        if (!this.room) return refuse('There is no room with that code.');
        // Keep the socket ready before joining, so the first update reaches it.
        const before = this.sockets.slice();
        const text = (v) => (typeof v === 'string' ? v : null);
        const got = this.room.join(m.name, text(m.token), text(m.saved), m.icon);
        if (got.error) return refuse(got.error);
        joined = true;
        this.sockets[got.seat] = server;
        before[got.seat]?.close(4001, 'opened somewhere else');
        server.send(JSON.stringify({ t: 'seat', token: got.token }));
        return this.room.handle(got.seat, { t: 'hello' });
      }
      const seat = at();
      if (seat < 0) return;
      if (m.t === 'leave') {
        this.sockets[seat] = null;
        this.room.leave(seat);
        return server.close(1000, 'left');
      }
      this.room.handle(seat, m);
    });
    server.addEventListener('close', gone);
    server.addEventListener('error', gone);
    return new Response(null, { status: 101, webSocket: client });
  }
}

export class FreedomRoom extends MahjongRoom {
  static Room = freedomFile.Room;
}
