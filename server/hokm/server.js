import crypto from 'crypto';
import { allow, UPDATING } from '../game-server.js';
import { sanitizeNickname } from '../rooms.js';
import { clientIp, SLOW_DOWN } from '../security.js';
import { animationMs, TURN_MS, NEXT_HAND_MS } from '../../client/src/hokm/timing.js';
import { createMatch, startMatch, startHand, act, randomAction, viewFor, eventFor, TARGETS } from './engine.js';
import { botAction } from './bot.js';

const MAX_ROOMS = 300;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = ['Rostam', 'Shirin', 'Cyrus', 'Laleh', 'Babak', 'Yalda'];
const LIMITS = { events: 40, eventWindowMs: 5000, rooms: 6, roomWindowMs: 10000, connections: 30, connectionWindowMs: 60000 };
const ROOM_EVENTS = ['create', 'join'];

const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const token = (value) => (typeof value === 'string' && /^[\w-]{8,64}$/.test(value) ? value : null);
const pick = (list) => list[crypto.randomInt(list.length)];

export function createHokmServer(io, deps = {}) {
  const nsp = io.of('/hokm');
  const rooms = new Map();
  const roomOfSocket = new Map();
  const visitors = new Map();
  const getUser = deps.getUser || (async () => null);
  const loadPlayer = deps.loadPlayer || (async () => null);
  const onError = deps.onError || ((err, where) => console.error(`Hokm ${where} failed`, err));
  const limits = { ...LIMITS, ...deps.limits };
  const turnMs = deps.turnMs ?? TURN_MS;
  const nextHandMs = deps.nextHandMs ?? NEXT_HAND_MS;
  const animation = deps.animationMs ?? animationMs;
  const botThinkMs = deps.botThinkMs ?? (() => 500 + Math.random() * 700);
  const botTakeoverMs = deps.botTakeoverMs ?? 30000;
  const emptyRoomMs = deps.emptyRoomMs ?? 120000;
  const waitingRoomMs = deps.waitingRoomMs ?? 900000;
  const timeoutSlackMs = deps.timeoutSlackMs ?? 500;
  let draining = false;

  function safely(where, fn) {
    try {
      fn();
    } catch (err) {
      onError(err, where);
    }
  }

  function later(where, fn, ms) {
    const timer = setTimeout(() => safely(where, fn), ms);
    timer.unref?.();
    return timer;
  }

  const isHere = (seat) => !seat.isBot && !seat.left && Boolean(seat.socketId);
  const handLive = (room) => Boolean(room.match) && room.match.turn !== null;

  function newCode() {
    let code;
    do code = Array.from({ length: 4 }, () => pick([...CODE_CHARS])).join('');
    while (rooms.has(code));
    return code;
  }

  function newSeat(socket, nickname) {
    return {
      name: sanitizeNickname(socket.data.name || nickname),
      key: socket.data.key,
      tab: socket.data.tab,
      socketId: socket.id,
      isBot: false,
      left: false,
      autoplay: false,
      ready: false,
    };
  }

  function seatInfo(room) {
    return room.seats.map((s) => ({ name: s.name, isBot: s.isBot, away: !s.isBot && !isHere(s), ready: s.ready }));
  }

  function payload(room, p, events) {
    return {
      code: room.code,
      seats: seatInfo(room),
      view: viewFor(room.match, p),
      events: events.map((e) => eventFor(e, p)),
      msLeft: room.deadline ? Math.max(0, room.deadline - Date.now()) : null,
    };
  }

  function emitTo(seat, event, data) {
    if (isHere(seat)) nsp.to(seat.socketId).emit(event, data);
  }

  function broadcast(room, event, data) {
    for (const seat of room.seats) emitTo(seat, event, data);
  }

  function closeRoom(room, reason) {
    clearTimeout(room.timer);
    clearTimeout(room.emptyTimer);
    for (const seat of room.seats) {
      clearTimeout(seat.awayTimer);
      if (reason) emitTo(seat, 'closed', { reason });
      if (seat.socketId) roomOfSocket.delete(seat.socketId);
    }
    rooms.delete(room.code);
  }

  function push(room, events) {
    schedule(room, animation(events));
    room.seats.forEach((seat, p) => emitTo(seat, 'update', payload(room, p, events)));
  }

  function schedule(room, delayMs) {
    clearTimeout(room.timer);
    room.deadline = null;
    const { match } = room;
    if (match.phase === 'matchOver' || match.phase === 'handOver') {
      for (const seat of room.seats) seat.ready = seat.isBot || seat.left || seat.autoplay;
      if (draining) {
        room.timer = later('close for update', () => closeRoom(room, UPDATING), delayMs + 5000);
      } else if (match.phase === 'handOver') {
        room.deadline = Date.now() + delayMs + nextHandMs;
        room.timer = later('next hand', () => nextHand(room), delayMs + nextHandMs);
      }
      return;
    }
    const seat = room.seats[match.turn];
    if (seat.isBot || seat.autoplay) {
      room.timer = later('bot turn', () => take(room, match.turn, botAction(match)), delayMs + botThinkMs());
      return;
    }
    room.deadline = Date.now() + delayMs + turnMs;
    room.timer = later('turn timeout', () => take(room, match.turn, randomAction(match), true), delayMs + turnMs + timeoutSlackMs);
  }

  function take(room, p, action, auto = false) {
    const { events, error } = act(room.match, p, action);
    if (error) return error;
    if (auto) events[0].auto = true;
    push(room, events);
    return null;
  }

  function nextHand(room) {
    if (room.match.phase === 'matchOver') push(room, startMatch(room.match));
    else if (room.match.phase === 'handOver') push(room, startHand(room.match));
  }

  function startIfReady(room) {
    if (room.match || room.seats.length < 2) return false;
    if (!room.seats.every((s) => s.isBot || isHere(s))) return false;
    room.match = createMatch(room.target);
    push(room, startMatch(room.match));
    return true;
  }

  function tellWaiting(room) {
    broadcast(room, 'waiting', { code: room.code, seats: seatInfo(room), target: room.target });
  }

  function tellSeats(room) {
    broadcast(room, 'seats', { seats: seatInfo(room) });
  }

  function vacate(socket, left) {
    const room = roomOfSocket.get(socket.id);
    roomOfSocket.delete(socket.id);
    const seat = room?.seats.find((s) => s.socketId === socket.id);
    if (!seat || !rooms.has(room.code)) return;
    seat.socketId = null;
    seat.left = left;

    if (!room.match) {
      if (left && seat === room.seats[0]) closeRoom(room, 'The host closed this room.');
      else if (left) {
        room.seats = room.seats.filter((s) => s !== seat);
        tellWaiting(room);
      } else {
        clearTimeout(room.emptyTimer);
        room.emptyTimer = later('waiting room expiry', () => {
          if (!room.match) closeRoom(room, 'This room expired.');
        }, waitingRoomMs);
        tellWaiting(room);
      }
      return;
    }

    if (room.seats.every((s) => s.isBot || s.left)) {
      closeRoom(room);
      return;
    }
    tellSeats(room);
    const p = room.seats.indexOf(seat);
    const takeOver = () => {
      seat.autoplay = true;
      if (handLive(room) && room.match.turn === p) schedule(room, 0);
      else if (!handLive(room)) markReady(room, p);
    };
    if (left) takeOver();
    else seat.awayTimer = later('bot takeover', takeOver, botTakeoverMs);
    if (!room.seats.some(isHere)) {
      clearTimeout(room.emptyTimer);
      room.emptyTimer = later('empty room', () => {
        if (!room.seats.some(isHere)) closeRoom(room);
      }, emptyRoomMs);
    }
  }

  function markReady(room, p) {
    room.seats[p].ready = true;
    if (draining) return;
    if (room.seats.every((s) => s.ready)) nextHand(room);
    else tellSeats(room);
  }

  function ownSeat(room, socket) {
    const { key, tab } = socket.data;
    return room.seats.find((s) => !s.isBot && !s.left && ((tab && s.tab === tab) || (key && s.key === key && !s.socketId)));
  }

  function resume(room, seat, socket) {
    clearTimeout(seat.awayTimer);
    clearTimeout(room.emptyTimer);
    if (seat.socketId) roomOfSocket.delete(seat.socketId);
    const wasAuto = seat.autoplay;
    Object.assign(seat, { socketId: socket.id, tab: socket.data.tab, key: socket.data.key, autoplay: false });
    roomOfSocket.set(socket.id, room);
    if (!room.match) {
      if (!startIfReady(room)) tellWaiting(room);
      return;
    }
    const p = room.seats.indexOf(seat);
    if (wasAuto && room.match.turn === p) schedule(room, 0);
    emitTo(seat, 'update', payload(room, p, []));
    tellSeats(room);
  }

  function leaveCurrent(socket) {
    if (roomOfSocket.has(socket.id)) vacate(socket, true);
  }

  const handlers = {
    create(socket, { nickname, target, bot }) {
      if (draining) return socket.emit('problem', { error: UPDATING });
      if (rooms.size >= MAX_ROOMS) return socket.emit('problem', { error: 'Too many rooms are open right now. Try again in a minute.' });
      leaveCurrent(socket);
      const room = {
        code: newCode(),
        seats: [newSeat(socket, nickname)],
        target: TARGETS.includes(target) ? target : 7,
        match: null,
        deadline: null,
      };
      if (bot === true) room.seats.push({ name: pick(BOT_NAMES), isBot: true, socketId: null, left: false, autoplay: false, ready: false });
      rooms.set(room.code, room);
      roomOfSocket.set(socket.id, room);
      if (!startIfReady(room)) tellWaiting(room);
      return undefined;
    },

    join(socket, { code, nickname }) {
      const room = rooms.get(typeof code === 'string' ? code.slice(0, 8).toUpperCase() : '');
      if (!room) return socket.emit('problem', { error: 'Room not found' });
      if (roomOfSocket.get(socket.id) === room) return undefined;
      const mine = ownSeat(room, socket);
      if (!mine && draining) return socket.emit('problem', { error: UPDATING });
      if (!mine && room.seats.length >= 2) return socket.emit('problem', { error: 'Room is full' });
      leaveCurrent(socket);
      if (mine) return resume(room, mine, socket);
      room.seats.push(newSeat(socket, nickname));
      roomOfSocket.set(socket.id, room);
      if (!startIfReady(room)) tellWaiting(room);
      return undefined;
    },

    rejoin(socket) {
      if (roomOfSocket.has(socket.id)) return undefined;
      for (const room of rooms.values()) {
        const seat = ownSeat(room, socket);
        if (seat) return resume(room, seat, socket);
      }
      return socket.emit('rejoin-none');
    },

    act(socket, action) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match) return;
      const p = room.seats.findIndex((s) => s.socketId === socket.id);
      const error = take(room, p, action);
      if (error) socket.emit('rejected', { error, ...payload(room, p, []) });
    },

    ready(socket) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match || handLive(room)) return;
      markReady(room, room.seats.findIndex((s) => s.socketId === socket.id));
    },

    leave(socket) {
      leaveCurrent(socket);
    },
  };

  function allowVisitor(ip, name, limit, windowMs) {
    const now = Date.now();
    if (visitors.size > 5000) {
      for (const [key, store] of visitors) if (Object.values(store).every((b) => now >= b.reset)) visitors.delete(key);
    }
    if (!visitors.has(ip)) visitors.set(ip, {});
    return allow(visitors.get(ip), name, limit, windowMs);
  }

  nsp.use(async (socket, next) => {
    socket.data.ip = clientIp(socket.handshake.headers, socket.handshake.address);
    if (!allowVisitor(socket.data.ip, 'connections', limits.connections, limits.connectionWindowMs)) {
      next(new Error(SLOW_DOWN));
      return;
    }
    socket.data.key = token(socket.handshake.auth?.key);
    socket.data.tab = token(socket.handshake.auth?.tab);
    try {
      const user = await getUser(socket.request.headers);
      socket.data.name = user ? (await loadPlayer(user.id))?.name : null;
    } catch (err) {
      onError(err, 'user lookup');
    }
    next();
  });

  nsp.on('connection', (socket) => {
    for (const [event, handler] of Object.entries(handlers)) {
      socket.on(event, (data) => safely(event, () => {
        if (!allow(socket.data, 'events', limits.events, limits.eventWindowMs)) return;
        if (ROOM_EVENTS.includes(event) && !allowVisitor(socket.data.ip, 'rooms', limits.rooms, limits.roomWindowMs)) {
          socket.emit('problem', { error: SLOW_DOWN });
          return;
        }
        handler(socket, asObject(data));
      }));
    }
    socket.on('disconnect', () => safely('disconnect', () => vacate(socket, false)));
  });

  async function drain(maxMs = 290000) {
    draining = true;
    for (const room of [...rooms.values()]) {
      if (handLive(room)) broadcast(room, 'notice', { text: 'The server is updating. This hand will finish, then the table closes.' });
      else closeRoom(room, UPDATING);
    }
    const deadline = Date.now() + maxMs;
    while (rooms.size > 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 250));
    return { unfinished: rooms.size };
  }

  return { drain };
}
