export const SLAP_COOLDOWN_MS = 5000;
export const POINT_COOLDOWN_MS = 10000;
const POINT_EMOJI = '👉';

const seatsAt = (table) => table.seats ?? table.players;

function createWaits(ms, now) {
  const tables = new WeakMap();
  return {
    left(table, player) {
      return Math.max(0, (tables.get(table)?.get(player) ?? -Infinity) + ms - now());
    },
    start(table, player) {
      if (!tables.has(table)) tables.set(table, new Map());
      tables.get(table).set(player, now());
    },
  };
}

export function createSlaps({ slapMs = SLAP_COOLDOWN_MS, pointMs = POINT_COOLDOWN_MS, now = Date.now } = {}) {
  function attach(nsp, tableOf, { tellPlain = (socket, p, id) => socket.emit('emote', { p, id }) } = {}) {
    const bodies = new WeakSet();
    const noSlaps = new WeakSet();
    const slaps = createWaits(slapMs, now);
    const points = createWaits(pointMs, now);

    const socketAt = (seat) => (seat.socketId && nsp.sockets.get(seat.socketId)) || null;

    function watching(seat) {
      const socket = socketAt(seat);
      return socket && bodies.has(socket) ? socket : null;
    }

    function placeOf(socket) {
      const table = tableOf(socket);
      const p = table ? seatsAt(table).findIndex((s) => s.socketId === socket.id) : -1;
      return p < 0 ? null : { table, p };
    }

    const playerOf = (socket) => socket.data?.key ?? socket.id;

    function tellBody(table, p, id, target, emoji) {
      for (const seat of seatsAt(table)) {
        const socket = socketAt(seat);
        if (!socket) continue;
        if (bodies.has(socket)) socket.emit('body-emote', [p, id, target]);
        else tellPlain(socket, p, emoji);
      }
    }

    function pointAt(socket, to) {
      const place = placeOf(socket);
      if (!place || !Number.isInteger(to) || to === place.p || !seatsAt(place.table)[to]) return 'no';
      const player = playerOf(socket);
      const wait = points.left(place.table, player);
      if (wait) return { wait };
      points.start(place.table, player);
      tellBody(place.table, place.p, 'point', to, POINT_EMOJI);
      return 'ok';
    }

    function slapAt(socket, to) {
      const place = placeOf(socket);
      if (!place || !bodies.has(socket) || !Number.isInteger(to)) return 'no';
      const { table, p } = place;
      const target = seatsAt(table)[to];
      if (!target || to === p) return 'no';
      const player = playerOf(socket);
      const wait = slaps.left(table, player);
      if (wait) return { wait };
      const hit = socketAt(target);
      if (hit && noSlaps.has(hit)) return 'off';
      slaps.start(table, player);
      for (const seat of seatsAt(table)) watching(seat)?.emit('slap', [p, to]);
      return 'ok';
    }

    nsp.on('connection', (socket) => {
      socket.on('poses-on', () => bodies.add(socket));
      socket.on('poses-off', () => bodies.delete(socket));
      socket.on('slaps', (isOn) => {
        if (isOn === false) noSlaps.add(socket);
        else noSlaps.delete(socket);
      });
      socket.on('slap', (to, reply) => {
        const answer = slapAt(socket, to);
        if (typeof reply === 'function') reply(answer);
      });
      socket.on('point', (to, reply) => {
        const answer = pointAt(socket, to);
        if (typeof reply === 'function') reply(answer);
      });
    });

    return { watching, placeOf, tellBody, pointAt };
  }

  return { attach };
}
