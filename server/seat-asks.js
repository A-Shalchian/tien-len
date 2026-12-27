import { samePerson } from './seats.js';

export const NOBODY_HERE = 'Everyone at that table is away right now. Try again when someone is back.';
export const SEAT_TAKEN = 'That seat is not free anymore.';
export const SAID_NO = 'The table said no.';
export const NO_ANSWER = 'Nobody at the table answered. Try again.';
export const ONE_AT_A_TIME = 'Someone else is asking for a seat. Try again in a minute.';
export const OWN_TABLE = 'You are already playing at that table.';

const WAIT_MS = 45000;
const MOST_REFUSALS = 2;

export function createSeatAsks({ emit, later, find, seatsOf, whoIs, letIn, waitMs = WAIT_MS }) {
  const asks = new Map();
  const refusals = new WeakMap();
  let lastId = 0;

  const awayAt = (room) => seatsOf(room).filter((s) => !s.socketId);
  const hereAt = (room) => seatsOf(room).filter((s) => s.socketId);
  const isRefused = (room, ip) => (refusals.get(room)?.get(ip) ?? 0) >= MOST_REFUSALS;

  function refuse(room, ip) {
    if (!refusals.has(room)) refusals.set(room, new Map());
    const byAddress = refusals.get(room);
    byAddress.set(ip, (byAddress.get(ip) ?? 0) + 1);
  }

  function end(room, answer) {
    const ask = asks.get(room);
    if (!ask) return;
    clearTimeout(ask.timer);
    asks.delete(room);
    for (const seat of hereAt(room)) emit(seat.socketId, 'seat-ask-over', { id: ask.id });
    if (answer) emit(ask.socket.id, 'seat-answer', answer);
  }

  const askFor = (ask) => ({ id: ask.id, name: ask.name });

  return {
    offer(socket, room, otherwise) {
      const away = awayAt(room);
      if (away.length === 0) return otherwise;
      if (hereAt(room).length === 0) return NOBODY_HERE;
      if (isRefused(room, whoIs(socket).ip)) return SAID_NO;
      socket.data.offered = room.code;
      emit(socket.id, 'seats-away', { code: room.code, seats: away.map(({ id, name }) => ({ id, name })) });
      return null;
    },

    ask(socket, { seat: wanted }) {
      const who = whoIs(socket);
      const room = find(socket.data.offered);
      const answer = (error) => emit(socket.id, 'seat-answer', { error });
      const seat = room && awayAt(room).find((s) => s.id === wanted);
      if (!seat) return answer(SEAT_TAKEN);
      const here = hereAt(room);
      if (here.length === 0) return answer(NOBODY_HERE);
      if (isRefused(room, whoIs(socket).ip)) return answer(SAID_NO);
      if (here.some((s) => (who.key && s.key === who.key) || samePerson(s, who))) return answer(OWN_TABLE);
      if (asks.has(room)) return answer(ONE_AT_A_TIME);
      lastId += 1;
      const ask = { id: lastId, socket, seat: seat.id, name: seat.name };
      ask.timer = later('seat ask', () => end(room, { error: NO_ANSWER }), waitMs);
      asks.set(room, ask);
      for (const s of here) emit(s.socketId, 'seat-ask', askFor(ask));
      return emit(socket.id, 'seat-asked', { name: seat.name });
    },

    answer(socket, { id, yes }) {
      for (const [room, ask] of asks) {
        if (ask.id !== id || !hereAt(room).some((s) => s.socketId === socket.id)) continue;
        const isFree = find(room.code) === room && awayAt(room).some((s) => s.id === ask.seat);
        if (yes !== true) refuse(room, whoIs(ask.socket).ip);
        end(room, yes !== true ? { error: SAID_NO } : isFree ? { yes: true } : { error: SEAT_TAKEN });
        if (yes === true && isFree) letIn(room, ask.seat, ask.socket);
        return;
      }
    },

    cancel(socket) {
      for (const [room, ask] of asks) if (ask.socket === socket) end(room);
    },

    check(room) {
      const ask = asks.get(room);
      if (!ask) return;
      if (!awayAt(room).some((s) => s.id === ask.seat)) end(room, { error: SEAT_TAKEN });
      else if (hereAt(room).length === 0) end(room, { error: NOBODY_HERE });
    },

    show(room, socketId) {
      const ask = asks.get(room);
      if (ask) emit(socketId, 'seat-ask', askFor(ask));
    },

    close: (room) => end(room, { error: SEAT_TAKEN }),
  };
}
