import crypto from 'crypto';
import { allow, UPDATING } from '../game-server.js';
import { sanitizeNickname } from '../rooms.js';
import { clientIp, SLOW_DOWN } from '../security.js';
import { animationMs, TURN_MS, NEXT_HAND_MS, HURRY_MS, RESUME_MS } from '../../client/src/hokm/timing.js';
import { DEFAULT_DECK, isDeck } from '../../client/src/hokm/decks.js';
import { EMOJIS } from '../../client/src/hokm/emojis.js';
import { CORE_EMOTE_IDS } from '../../client/src/utils/emotes.js';
import { createMatch, startMatch, startHand, act, randomAction, viewFor, eventFor, usableAbilities, useAbility, TARGETS } from './engine.js';
import { botAction } from './bot.js';

const MAX_ROOMS = 300;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = ['Rostam', 'Shirin', 'Cyrus', 'Laleh', 'Babak', 'Yalda'];
const LIMITS = { events: 40, eventWindowMs: 5000, rooms: 6, roomWindowMs: 10000, connections: 30, connectionWindowMs: 60000 };
const ROOM_EVENTS = ['create', 'join'];
const EMOTE_COOLDOWN_MS = 800;
const DECK_COOLDOWN_MS = 1000;
const PAUSED = 'The game is paused';
const OLD_PAGE = 'This page is out of date. Refresh it to play.';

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
  const version = deps.version ?? null;
  const turnMs = deps.turnMs ?? TURN_MS;
  const hurryMs = Math.min(turnMs, deps.hurryMs ?? HURRY_MS);
  const resumeMs = deps.resumeMs ?? RESUME_MS;
  const isEmoteEnabled = deps.isEmoteEnabled || ((id) => CORE_EMOTE_IDS.includes(id));
  const botAbilityChance = deps.botAbilityChance ?? 0.2;
  const nextHandMs = deps.nextHandMs ?? NEXT_HAND_MS;
  const animation = deps.animationMs ?? animationMs;
  const botThinkMs = deps.botThinkMs ?? (() => 500 + Math.random() * 700);
  const botTakeoverMs = deps.botTakeoverMs ?? 30000;
  const emptyRoomMs = deps.emptyRoomMs ?? 120000;
  const pausedRoomMs = deps.pausedRoomMs ?? 1800000;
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
      deck: room.deck,
      paused: room.paused,
      ...clock(room),
    };
  }

  function clock(room) {
    return { msLeft: room.deadline ? Math.max(0, room.deadline - Date.now()) : null, budget: room.budget };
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

  function push(room, events, budget) {
    const delayMs = animation(events);
    schedule(room, delayMs, budget);
    room.seats.forEach((seat, p) => emitTo(seat, 'update', payload(room, p, events)));
    botReact(room, events, delayMs);
  }

  function arm(room, where, fn, ms) {
    clearTimeout(room.timer);
    room.pending = { where, fn, at: Date.now() + ms };
    room.timer = later(where, () => {
      room.pending = null;
      fn();
    }, ms);
  }

  function freeze(room) {
    clearTimeout(room.timer);
    const now = Date.now();
    room.frozen = {
      pending: room.pending && { ...room.pending, left: Math.max(0, room.pending.at - now) },
      deadline: room.deadline && Math.max(0, room.deadline - now),
    };
    room.pending = null;
    room.deadline = null;
  }

  function unpause(room) {
    const { pending, deadline } = room.frozen;
    room.paused = null;
    room.frozen = null;
    if (deadline !== null) room.deadline = Date.now() + deadline + resumeMs;
    if (pending) arm(room, pending.where, pending.fn, pending.left + resumeMs);
    broadcast(room, 'resumed', { waitMs: resumeMs, ...clock(room) });
  }

  function schedule(room, delayMs, budget) {
    setClock(room, delayMs, budget);
    if (room.paused) freeze(room);
  }

  function setClock(room, delayMs, budget) {
    clearTimeout(room.timer);
    room.pending = null;
    room.deadline = null;
    room.budget = null;
    const { match } = room;
    if (match.phase === 'matchOver' || match.phase === 'handOver') {
      for (const seat of room.seats) seat.ready = seat.isBot || seat.left || seat.autoplay;
      if (draining) {
        arm(room, 'close for update', () => closeRoom(room, UPDATING), delayMs + 5000);
      } else if (match.phase === 'handOver') {
        room.budget = nextHandMs;
        room.deadline = Date.now() + delayMs + nextHandMs;
        arm(room, 'next hand', () => nextHand(room), delayMs + nextHandMs);
      }
      return;
    }
    const seat = room.seats[match.turn];
    if (seat.isBot || seat.autoplay) {
      arm(room, 'bot turn', () => botTurn(room), delayMs + botThinkMs());
      return;
    }
    room.budget = budget ?? turnBudget(match);
    room.deadline = Date.now() + delayMs + room.budget;
    arm(room, 'turn timeout', () => take(room, match.turn, randomAction(match), true), delayMs + room.budget + timeoutSlackMs);
  }

  function turnBudget(match) {
    return match.hurry[match.turn] ? hurryMs : turnMs;
  }

  function botTurn(room) {
    const { match } = room;
    const powers = usableAbilities(match, match.turn);
    if (powers.length > 0 && Math.random() < botAbilityChance) spend(room, match.turn, pick(powers));
    else take(room, match.turn, botAction(match));
  }

  function spend(room, p, id) {
    if (room.paused) return PAUSED;
    const { events, error } = useAbility(room.match, p, id);
    if (error) return error;
    const full = turnBudget(room.match);
    const left = room.deadline ? room.deadline - Date.now() : full;
    push(room, events, Math.min(full, Math.max(hurryMs, left)));
    return null;
  }

  function botReact(room, events, delayMs) {
    const p = room.seats.findIndex((s) => s.isBot);
    if (p < 0 || Math.random() < 0.55) return;
    const last = events.at(-1);
    let emotes = null;
    if (last.t === 'hand') emotes = last.winner === p ? ['😎', '👏'] : ['😭', '😡'];
    else if (last.t === 'trick' && last.cut) emotes = last.winner === p ? ['😎', '🔥'] : ['😡', '💀'];
    else if (['swap', 'fog', 'hurry'].includes(last.t)) emotes = last.p === p ? ['😂', '😎'] : ['🤯', '😡'];
    if (!emotes) return;
    later('bot emote', () => {
      if (rooms.has(room.code)) broadcast(room, 'emote', { p, id: pick(emotes) });
    }, delayMs + 300);
  }

  function take(room, p, action, auto = false) {
    if (room.paused) return PAUSED;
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
    room.match = createMatch(room.target, room.chaos);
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
      }, room.paused ? pausedRoomMs : emptyRoomMs);
    }
  }

  function markReady(room, p) {
    room.seats[p].ready = true;
    if (draining) return;
    if (!room.paused && room.seats.every((s) => s.ready)) nextHand(room);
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

  const seatOf = (room, socket) => room.seats.findIndex((s) => s.socketId === socket.id);

  function cooling(socket, name, ms) {
    const now = Date.now();
    if (now - (socket.data[name] || 0) < ms) return true;
    socket.data[name] = now;
    return false;
  }

  const handlers = {
    create(socket, { nickname, target, bot, chaos, deck }) {
      if (draining) return socket.emit('problem', { error: UPDATING });
      if (rooms.size >= MAX_ROOMS) return socket.emit('problem', { error: 'Too many rooms are open right now. Try again in a minute.' });
      leaveCurrent(socket);
      const room = {
        code: newCode(),
        seats: [newSeat(socket, nickname)],
        target: TARGETS.includes(target) ? target : 7,
        chaos: chaos === true,
        deck: isDeck(deck) ? deck : DEFAULT_DECK,
        match: null,
        deadline: null,
        budget: null,
        pending: null,
        paused: null,
        frozen: null,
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
      const p = seatOf(room, socket);
      const error = take(room, p, action);
      if (error) socket.emit('rejected', { error, ...payload(room, p, []) });
    },

    ready(socket) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match || room.paused || handLive(room)) return;
      markReady(room, seatOf(room, socket));
    },

    ability(socket, { id }) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match) return;
      const p = seatOf(room, socket);
      const error = spend(room, p, id);
      if (error) socket.emit('rejected', { error, ...payload(room, p, []) });
    },

    pause(socket) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match || room.paused || draining || room.match.phase === 'matchOver') return;
      room.paused = { by: seatOf(room, socket) };
      freeze(room);
      broadcast(room, 'paused', room.paused);
    },

    resume(socket) {
      const room = roomOfSocket.get(socket.id);
      if (room?.paused) unpause(room);
    },

    deck(socket, { deck }) {
      const room = roomOfSocket.get(socket.id);
      if (!room || !isDeck(deck) || deck === room.deck || cooling(socket, 'deckAt', DECK_COOLDOWN_MS)) return;
      room.deck = deck;
      broadcast(room, 'deck', { deck, by: seatOf(room, socket) });
    },

    emote(socket, { id }) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match || typeof id !== 'string' || !(EMOJIS.includes(id) || isEmoteEnabled(id))) return;
      if (cooling(socket, 'emoteAt', EMOTE_COOLDOWN_MS)) return;
      broadcast(room, 'emote', { p: seatOf(room, socket), id });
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
    socket.data.version = socket.handshake.auth?.version;
    try {
      const user = await getUser(socket.request.headers);
      socket.data.name = user ? (await loadPlayer(user.id))?.name : null;
    } catch (err) {
      onError(err, 'user lookup');
    }
    next();
  });

  nsp.on('connection', (socket) => {
    const tooOld = version !== null && typeof socket.data.version !== 'string';
    if (version !== null && !tooOld && socket.data.version !== version) socket.emit('outdated');
    for (const [event, handler] of Object.entries(handlers)) {
      socket.on(event, (data) => safely(event, () => {
        if (!allow(socket.data, 'events', limits.events, limits.eventWindowMs)) return;
        if (ROOM_EVENTS.includes(event) && !allowVisitor(socket.data.ip, 'rooms', limits.rooms, limits.roomWindowMs)) {
          socket.emit('problem', { error: SLOW_DOWN });
          return;
        }
        if (tooOld && ROOM_EVENTS.includes(event)) {
          socket.emit('problem', { error: OLD_PAGE });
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
      if (room.paused) unpause(room);
      if (handLive(room)) broadcast(room, 'notice', { text: 'The server is updating. This hand will finish, then the table closes.' });
      else closeRoom(room, UPDATING);
    }
    const deadline = Date.now() + maxMs;
    while (rooms.size > 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 250));
    return { unfinished: rooms.size };
  }

  return { drain };
}
