const MOST_SCREENS = 10;
const NO_ROOM = 'Room not found';
const TABLE_CLOSED = 'This table is closed.';
const WATCHING_OFF = 'Watching is turned off for this table.';

export function createScreens(io) {
  const nsp = io.of('/hokm');
  const games = [];
  const watching = new Map();
  const watchedBy = new Map();
  const seeking = new Map();

  function find(code) {
    for (const game of games) {
      const room = game.find(code);
      if (room) return { game, room };
    }
    return null;
  }

  const channel = (room) => `watch:${room.code}`;
  const count = (room) => watching.get(room)?.size ?? 0;
  const info = (room) => ({ count: count(room), off: room.tvOff });

  function send(room, event, data) {
    if (count(room) > 0) nsp.to(channel(room)).emit(event, typeof data === 'function' ? data() : data);
  }

  function forget(room) {
    for (const id of watching.get(room) ?? []) watchedBy.delete(id);
    watching.delete(room);
  }

  function drop(room, reason) {
    if (count(room) === 0) return;
    send(room, 'watch-over', { reason: reason || TABLE_CLOSED });
    nsp.in(channel(room)).socketsLeave(channel(room));
    forget(room);
  }

  function unwatch(socket) {
    seeking.delete(socket);
    const seen = watchedBy.get(socket.id);
    if (!seen) return;
    const { game, room } = seen;
    watchedBy.delete(socket.id);
    const screens = watching.get(room);
    screens.delete(socket.id);
    if (screens.size === 0) watching.delete(room);
    socket.leave(channel(room));
    game.tell(room);
  }

  function start(socket, { game, room }) {
    if (room.tvOff) return socket.emit('watch-over', { reason: WATCHING_OFF });
    if (count(room) >= MOST_SCREENS) return socket.emit('watch-over', { reason: 'This table already has 10 screens.' });
    if (!watching.has(room)) watching.set(room, new Set());
    watching.get(room).add(socket.id);
    watchedBy.set(socket.id, { game, room });
    socket.join(channel(room));
    socket.emit('watch', game.show(room));
    return game.tell(room);
  }

  function watch(socket, code) {
    const found = find(code);
    if (found && watchedBy.get(socket.id)?.room === found.room) {
      socket.emit('watch', found.game.show(found.room));
      return true;
    }
    unwatch(socket);
    if (found) start(socket, found);
    return Boolean(found);
  }

  function seek(socket, code) {
    if (games.some((game) => game.claiming())) seeking.set(socket, code);
    else socket.emit('watch-over', { reason: NO_ROOM });
  }

  function claimed() {
    for (const [socket, code] of [...seeking]) {
      const found = find(code);
      if (!found) continue;
      seeking.delete(socket);
      start(socket, found);
    }
  }

  function stopSeeking() {
    if (games.some((game) => game.claiming())) return;
    for (const socket of seeking.keys()) socket.emit('watch-over', { reason: NO_ROOM });
    seeking.clear();
  }

  function setOff(room, off) {
    if (typeof off !== 'boolean' || room.tvOff === off) return false;
    room.tvOff = off;
    if (off) drop(room, WATCHING_OFF);
    return true;
  }

  function reconnect(room) {
    const ids = [...(watching.get(room) ?? [])];
    forget(room);
    for (const id of ids) nsp.sockets.get(id)?.conn.close();
  }

  return {
    add: (game) => games.push(game),
    isTaken: (code) => Boolean(find(code)),
    blocked: (ip) => games.some((game) => game.blocked(ip)),
    guessed: (ip) => games.forEach((game) => game.guessed(ip)),
    info, send, drop, watch, unwatch, seek, claimed, stopSeeking, setOff, reconnect,
  };
}
