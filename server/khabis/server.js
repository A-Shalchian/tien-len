import crypto from 'crypto';
import { allow, isSpent, UPDATING } from '../game-server.js';
import { sanitizeNickname, NO_ROOM } from '../rooms.js';
import { clientIp, SLOW_DOWN } from '../security.js';
import { count } from '../stats.js';
import { CHAT_TOO_FAST, createAnnouncer, NO_PAUSES_LEFT, OPEN_PAUSES, OPEN_PAUSE_MS, pickListed } from '../open-tables.js';
import { createScreens } from '../screens.js';
import { ELSEWHERE, ownSeat } from '../seats.js';
import { createSeatAsks } from '../seat-asks.js';
import { createSlaps } from '../slaps.js';
import { animationMs, CALL_SAFE_MS, CATCH_MS, MISSES_ALLOWED, NEXT_HAND_MS, RESET_VOTE_MS, RESUME_MS, TURN_MS } from '../../client/src/khabis/timing.js';
import { cleanOptions, isSeats } from '../../client/src/khabis/options.js';
import { DEFAULT_DECK, isDeck } from '../../client/src/hokm/decks.js';
import { EMOJIS } from '../../client/src/hokm/emojis.js';
import { CHAT_KEPT, cleanChat } from '../../client/src/hokm/chat.js';
import { CORE_EMOTE_IDS } from '../../client/src/utils/emotes.js';
import { act, call, catchOut, createMatch, eventFor, letGo, restoreMatch, startHand, startMatch, viewFor, WATCHER } from './engine.js';
import { botAction } from './bot.js';

const MAX_ROOMS = 300;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = ['Rostam', 'Shirin', 'Cyrus', 'Laleh', 'Babak', 'Yalda', 'Kaveh', 'Mina'];
const LIMITS = { events: 40, eventWindowMs: 5000, rooms: 6, addressRooms: 30, roomWindowMs: 10000, wrongCodes: 10, wrongCodeWindowMs: 60000, connections: 30, connectionWindowMs: 60000, openRooms: 25, chats: 20, chatWindowMs: 10000 };
const ROOM_EVENTS = ['create', 'join', 'ask-seat'];
const SHOWN_TO_WATCHERS = ['seats', 'paused', 'resumed', 'agreed', 'emote'];
const EMOTE_COOLDOWN_MS = 800;
const DECK_COOLDOWN_MS = 1000;
const ASK_AGAIN_MS = 30000;
const BACK_MS = 600;
const HELD_MS = 3600000;
const PAUSED = 'The game is paused';
const ASKED_TOO_SOON = 'Wait a little before you ask again.';
const NOBODY_TO_ASK = 'The others are away.';
const SOMEONE_AWAY = 'Wait for everyone to come back.';
const TOO_SOON = 'Give them a moment to say it.';

const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const token = (value) => (typeof value === 'string' && /^[\w-]{8,64}$/.test(value) ? value : null);
const pick = (list) => list[crypto.randomInt(list.length)];

export function createKhabisServer(io, deps = {}) {
  const nsp = io.of('/khabis');
  const rooms = new Map();
  const roomOfSocket = new Map();
  const visitors = new Map();
  const seeking = new Set();
  const screens = deps.screens ?? createScreens(io);
  const getUser = deps.getUser ?? (async () => null);
  const loadPlayer = deps.loadPlayer ?? (async () => null);
  const recordMatch = deps.recordMatch ?? (() => {});
  const onError = deps.onError ?? ((err, where) => console.error(`Khabis ${where} failed`, err));
  const isEmoteEnabled = deps.isEmoteEnabled ?? ((id) => CORE_EMOTE_IDS.includes(id));
  const limits = { ...LIMITS, ...deps.limits };
  const version = deps.version ?? null;
  const store = deps.store ?? null;
  const animation = deps.animationMs ?? animationMs;
  const turnMs = deps.turnMs ?? TURN_MS;
  const nextHandMs = deps.nextHandMs ?? NEXT_HAND_MS;
  const resumeMs = deps.resumeMs ?? RESUME_MS;
  const resetVoteMs = deps.resetVoteMs ?? RESET_VOTE_MS;
  const askAgainMs = deps.askAgainMs ?? ASK_AGAIN_MS;
  const openPauseMs = deps.openPauseMs ?? OPEN_PAUSE_MS;
  const callSafeMs = deps.callSafeMs ?? CALL_SAFE_MS;
  const catchMs = deps.catchMs ?? CATCH_MS;
  const botThinkMs = deps.botThinkMs ?? (() => 700 + Math.random() * 900);
  const botCallMs = deps.botCallMs ?? (() => 400 + Math.random() * 1300);
  const botCatchMs = deps.botCatchMs ?? (() => 600 + Math.random() * 2000);
  const botCallChance = deps.botCallChance ?? 0.85;
  const botCatchChance = deps.botCatchChance ?? 0.55;
  const botTakeoverMs = deps.botTakeoverMs ?? 30000;
  const emptyRoomMs = deps.emptyRoomMs ?? 120000;
  const pausedRoomMs = deps.pausedRoomMs ?? 1800000;
  const waitingRoomMs = deps.waitingRoomMs ?? 900000;
  const holdMs = deps.holdMs ?? 20000;
  const timeoutSlackMs = deps.timeoutSlackMs ?? 500;
  const claimEveryMs = deps.claimEveryMs ?? 2000;
  const claimForMs = deps.claimForMs ?? 300000;
  let draining = false;
  let handedOff = false;
  let claiming = Boolean(store);
  let claimNow = Promise.resolve();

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
  const plays = (seat) => seat.isBot || seat.autoplay;
  const withStrangers = (room) => room.isPublic && room.seats.filter((s) => !s.isBot && !s.left).length > 1;
  const handLive = (room) => room.match?.phase === 'play';
  const isOver = (room) => room.match?.phase === 'matchOver';
  const seatOf = (room, socket) => room.seats.findIndex((s) => s.socketId === socket.id);
  const openedFrom = (ip) => [...rooms.values()].filter((room) => room.openedFrom === ip).length;

  const openTables = () => pickListed([...rooms.values()].filter((room) => room.isPublic && !room.match && room.seats.length < room.size && isHere(room.seats[0])))
    .map(({ code, seats, size, options }) => ({ code, host: seats[0].name, players: seats.length, size, options }));
  const tellOpenTables = createAnnouncer(() => nsp.to('room-browser').emit('room-list', openTables()), deps.listEveryMs);

  function newCode() {
    let code;
    do code = Array.from({ length: 4 }, () => pick([...CODE_CHARS])).join('');
    while (screens.isTaken(code));
    return code;
  }

  const newSeat = (socket, nickname) => ({
    name: sanitizeNickname(socket.data.name || nickname),
    key: socket.data.key,
    tab: socket.data.tab,
    userId: socket.data.userId ?? null,
    socketId: socket.id,
    isBot: false,
    left: false,
    autoplay: false,
    idle: false,
    missed: 0,
    ready: false,
    pauses: 0,
  });

  const newBot = (name) => ({ name, isBot: true, socketId: null, left: false, autoplay: false, idle: false, missed: 0, ready: false, pauses: 0 });

  const newRoom = () => ({
    code: null,
    createdAt: Date.now(),
    size: 4,
    seats: [],
    options: cleanOptions(),
    isPublic: false,
    deck: DEFAULT_DECK,
    match: null,
    deadline: null,
    budget: null,
    pending: null,
    paused: null,
    frozen: null,
    holding: false,
    chat: [],
    tvOff: false,
    calls: new Map(),
    callTimer: null,
  });

  const seatInfo = (room) => room.seats.map((s) => ({ name: s.name, isBot: s.isBot, away: !s.isBot && !isHere(s), idle: s.idle, ready: s.ready }));

  function pauseInfo({ paused }) {
    if (!paused?.until) return paused;
    const { until, ...rest } = paused;
    return { ...rest, msLeft: Math.max(0, until - Date.now()) };
  }

  const clock = (room) => ({ msLeft: room.deadline ? Math.max(0, room.deadline - Date.now()) : null, budget: room.budget });
  const nowAt = (room) => room.frozen?.at ?? Date.now();
  const callTimes = (room) => room.match.silent.map((p) => {
    const { safe, held } = room.calls.get(p);
    return { p, msLeft: held ? HELD_MS : Math.max(0, safe - nowAt(room)) };
  });

  function payload(room, p, events) {
    return {
      code: room.code,
      seats: seatInfo(room),
      view: viewFor(room.match, p),
      events: events.map((e) => eventFor(e, p)),
      deck: room.deck,
      paused: pauseInfo(room),
      calls: callTimes(room),
      ...clock(room),
      tv: screens.info(room),
    };
  }

  function watchPayload(room, events = []) {
    const { code, size, match, deck } = room;
    const table = { game: 'khabis', code, size, seats: seatInfo(room), deck };
    if (!match) return table;
    return { ...table, view: viewFor(match, WATCHER), events: events.map((e) => eventFor(e, WATCHER)), paused: pauseInfo(room), ...clock(room) };
  }

  function emitTo(seat, event, data) {
    if (isHere(seat)) nsp.to(seat.socketId).emit(event, data);
  }

  const opened = (room, socket) => Boolean(room.opener) && room.opener === socket.data.key;

  const asks = createSeatAsks({
    emit: (socketId, event, data) => nsp.to(socketId).emit(event, data),
    later,
    find: (code) => rooms.get(code),
    seatsOf: (room) => room.seats.map((s, id) => ({ ...s, id })).filter((s) => !s.isBot),
    whoIs: (socket) => socket.data,
    letIn(room, p, socket) {
      vacate(socket, true);
      resume(room, room.seats[p], socket);
    },
    waitMs: deps.seatAskMs,
  });

  function broadcast(room, event, data) {
    for (const seat of room.seats) emitTo(seat, event, data);
    if (SHOWN_TO_WATCHERS.includes(event)) screens.send(room, event, data);
  }

  const tellSeats = (room) => broadcast(room, 'seats', { seats: seatInfo(room) });
  const tellTv = (room) => broadcast(room, 'tv', screens.info(room));

  function closeRoom(room, reason) {
    for (const timer of [room.timer, room.emptyTimer, room.holdTimer, room.pauseTimer, room.callTimer]) clearTimeout(timer);
    for (const seat of room.seats) {
      clearTimeout(seat.awayTimer);
      if (reason) emitTo(seat, 'closed', { reason });
      if (seat.socketId) roomOfSocket.delete(seat.socketId);
    }
    asks.close(room);
    screens.drop(room, reason);
    rooms.delete(room.code);
    if (room.isPublic) tellOpenTables();
  }

  function send(room, events) {
    room.seats.forEach((seat, p) => emitTo(seat, 'update', payload(room, p, events)));
    screens.send(room, 'watch', () => watchPayload(room, events));
  }

  const callers = (room, p) => room.seats.filter((s, q) => q !== p && !s.isBot && !s.left && !s.autoplay && !room.match.out.includes(q));
  const nobodyToCatch = (room, p) => callers(room, p).length > 0 && !callers(room, p).some(isHere);

  function openCall(room, p, delayMs) {
    const seat = room.seats[p];
    const opens = nowAt(room) + delayMs;
    const safe = opens + callSafeMs;
    const botCalls = plays(seat) && Math.random() < botCallChance;
    room.calls.set(p, {
      opens,
      safe,
      until: safe + catchMs,
      moved: false,
      held: !plays(seat) && !isHere(seat),
      rejoined: false,
      alone: nobodyToCatch(room, p),
      botCall: botCalls ? opens + botCallMs() : null,
      botCatch: !botCalls && Math.random() < botCatchChance ? safe + botCatchMs() : null,
    });
  }

  function reopenCall(room, p) {
    const { moved } = room.calls.get(p);
    openCall(room, p, BACK_MS);
    Object.assign(room.calls.get(p), { moved, held: false, rejoined: true });
    armCalls(room);
    broadcast(room, 'calls', { calls: callTimes(room) });
  }

  const canClose = (room, p, call) => call.moved && !nobodyToCatch(room, p);

  function armCalls(room) {
    clearTimeout(room.callTimer);
    if (room.frozen) return;
    const due = [...room.calls].filter(([, c]) => !c.held)
      .flatMap(([p, c]) => [c.botCall, c.botCatch, canClose(room, p, c) ? c.until : null]).filter((at) => at !== null);
    if (due.length > 0) room.callTimer = later('last card', () => runCalls(room), Math.max(1, Math.min(...due) - Date.now()));
  }

  function runCalls(room) {
    if (!rooms.has(room.code) || room.frozen) return;
    const now = Date.now();
    for (const [p, c] of [...room.calls]) {
      if (c.held || !room.match.silent.includes(p)) continue;
      if (c.botCall !== null && c.botCall <= now) {
        c.botCall = null;
        aside(room, call(room.match, p));
      } else if (c.botCatch !== null && c.botCatch <= now) {
        c.botCatch = null;
        const bots = [...room.seats.keys()].filter((q) => q !== p && room.seats[q].isBot && !room.match.out.includes(q));
        if (bots.length > 0) aside(room, catchOut(room.match, pick(bots), p));
      } else if (canClose(room, p, c) && c.until <= now) aside(room, letGo(room.match, p));
    }
    armCalls(room);
  }

  function afterMove(room) {
    const events = [];
    for (const [p, c] of room.calls) {
      if (!room.match.silent.includes(p)) continue;
      c.moved = true;
      if (!c.held && canClose(room, p, c) && c.until <= Date.now()) events.push(...letGo(room.match, p).events);
    }
    return events;
  }

  function watchCalls(room, delayMs) {
    const { silent } = room.match;
    for (const p of room.calls.keys()) if (!silent.includes(p)) room.calls.delete(p);
    for (const p of silent) if (!room.calls.has(p)) openCall(room, p, delayMs);
    armCalls(room);
  }

  function push(room, events) {
    const delayMs = animation(events);
    if (events.some((e) => e.t === 'hand' && e.matchOver)) {
      count(`khabis:${room.size}`);
      const { winner, points } = room.match.result;
      recordMatch({
        game: 'khabis',
        scores: points && room.match.scores,
        seats: room.seats.map(({ userId, isBot }, p) => ({ userId: isBot ? null : userId, isBot, side: p, won: p === winner })),
      });
    }
    schedule(room, delayMs);
    if (events[0]?.t === 'shuffle') room.calls.clear();
    watchCalls(room, delayMs);
    send(room, events);
    botReact(room, events, delayMs);
  }

  function shiftCall(c, ms) {
    for (const name of ['opens', 'safe', 'until', 'botCall', 'botCatch']) if (c[name] !== null) c[name] += ms;
  }

  function aside(room, { events, error }) {
    if (error) return error;
    const delayMs = animation(events);
    if (room.deadline) room.deadline += delayMs;
    if (room.pending) arm(room, room.pending.task, Math.max(0, room.pending.at - Date.now()) + delayMs);
    for (const c of room.calls.values()) if (c.opens > Date.now()) shiftCall(c, delayMs);
    watchCalls(room, delayMs);
    send(room, events);
    return null;
  }

  const tasks = {
    'next hand': (room) => nextHand(room),
    'bot turn': (room) => take(room, room.match.turn, botAction(room.match)),
    'turn timeout': (room) => timeUp(room),
    'close for update': (room) => closeRoom(room, UPDATING),
  };

  function arm(room, task, ms) {
    clearTimeout(room.timer);
    room.pending = { task, at: Date.now() + ms };
    room.timer = later(task, () => {
      room.pending = null;
      tasks[task](room);
    }, ms);
  }

  function freeze(room) {
    clearTimeout(room.timer);
    clearTimeout(room.callTimer);
    const now = Date.now();
    room.frozen = {
      at: nowAt(room),
      pending: room.pending && { task: room.pending.task, left: Math.max(0, room.pending.at - now) },
      deadline: room.deadline && Math.max(0, room.deadline - now),
    };
    room.pending = null;
    room.deadline = null;
  }

  function unpause(room) {
    const { at, pending, deadline } = room.frozen;
    clearTimeout(room.pauseTimer);
    clearTimeout(room.holdTimer);
    if (room.paused?.vote) room.seats[room.paused.by].askAgainAt = Date.now() + askAgainMs;
    Object.assign(room, { paused: null, holding: false, frozen: null });
    if (deadline !== null) room.deadline = Date.now() + deadline + resumeMs;
    if (pending) arm(room, pending.task, pending.left + resumeMs);
    for (const c of room.calls.values()) shiftCall(c, Date.now() - at + resumeMs);
    armCalls(room);
    broadcast(room, 'resumed', { waitMs: resumeMs, ...clock(room), calls: callTimes(room) });
  }

  function schedule(room, delayMs) {
    setClock(room, delayMs);
    if (room.paused || room.holding) freeze(room);
  }

  function setClock(room, delayMs) {
    clearTimeout(room.timer);
    Object.assign(room, { pending: null, deadline: null, budget: null });
    const { match } = room;
    if (!handLive(room)) {
      for (const seat of room.seats) seat.ready = plays(seat) || seat.left;
      if (draining) arm(room, 'close for update', delayMs + 5000);
      else if (!isOver(room)) {
        room.budget = nextHandMs;
        room.deadline = Date.now() + delayMs + nextHandMs;
        arm(room, 'next hand', delayMs + nextHandMs);
      }
      return;
    }
    if (plays(room.seats[match.turn])) {
      arm(room, 'bot turn', delayMs + botThinkMs());
      return;
    }
    room.budget = turnMs;
    room.deadline = Date.now() + delayMs + turnMs;
    arm(room, 'turn timeout', delayMs + turnMs + timeoutSlackMs);
  }

  function timeUp(room) {
    const p = room.match.turn;
    const seat = room.seats[p];
    seat.missed += 1;
    if (seat.missed >= MISSES_ALLOWED) Object.assign(seat, { autoplay: true, idle: true });
    take(room, p, botAction(room.match), true);
  }

  function wakeUp(room, p) {
    const seat = room.seats[p];
    seat.missed = 0;
    if (!seat.idle) return;
    Object.assign(seat, { idle: false, autoplay: false });
    if (handLive(room) && room.match.turn === p) schedule(room, 0);
    emitTo(seat, 'update', payload(room, p, []));
    tellSeats(room);
  }

  function take(room, p, action, auto = false) {
    if (room.paused || room.holding) return PAUSED;
    const { events, error } = act(room.match, p, action);
    if (error) return error;
    if (auto) events[0].auto = true;
    events.push(...afterMove(room));
    push(room, events);
    return null;
  }

  function botReact(room, events, delayMs) {
    const bots = [...room.seats.keys()].filter((i) => room.seats[i].isBot);
    if (bots.length === 0 || Math.random() < 0.6) return;
    const seven = events.find((e) => e.t === 'seven' && e.due > 2);
    const pay = events.find((e) => e.t === 'pay' && e.n > 2);
    const end = events.find((e) => e.t === 'hand');
    let p = pick(bots);
    let emotes = null;
    if (end) emotes = end.winner === p ? ['😎', '👏'] : ['😭', '😡'];
    else if (seven && bots.includes(seven.p)) {
      p = seven.p;
      emotes = ['😂', '😎'];
    } else if (pay) emotes = pay.p === p ? ['😭', '🤯', '😡'] : ['😂', '👏'];
    if (!emotes) return;
    later('bot emote', () => {
      if (rooms.has(room.code) && !room.paused) broadcast(room, 'emote', { p, id: pick(emotes) });
    }, delayMs + 300);
  }

  function nextHand(room) {
    if (isOver(room)) openMatch(room);
    else if (room.match.phase === 'handOver') push(room, startHand(room.match));
  }

  function openMatch(room) {
    for (const seat of room.seats) Object.assign(seat, { pauses: 0, missed: 0 });
    push(room, startMatch(room.match));
  }

  function begin(room) {
    const from = crypto.randomInt(BOT_NAMES.length);
    room.seats = Array.from({ length: room.size }, (_, p) => room.seats[p] ?? newBot(BOT_NAMES[(from + p) % BOT_NAMES.length]));
    room.match = createMatch(room.size, room.options);
    clearTimeout(room.emptyTimer);
    if (room.isPublic) tellOpenTables();
    openMatch(room);
  }

  function startIfFull(room) {
    if (room.match || draining || room.seats.length < room.size || !(room.isPublic || room.size === 2) || !room.seats.every(isHere)) return false;
    begin(room);
    return true;
  }

  function tellWaiting(room) {
    const data = { code: room.code, seats: seatInfo(room), options: room.options, size: room.size, isPublic: room.isPublic, tv: screens.info(room) };
    if (room.isPublic) tellOpenTables();
    room.seats.forEach((seat, you) => emitTo(seat, 'waiting', { ...data, you }));
    screens.send(room, 'watch', () => watchPayload(room));
  }

  function askReset(room, p) {
    room.paused = { by: p, vote: true, agreed: [p], until: Date.now() + resetVoteMs };
    freeze(room);
    room.pauseTimer = later('reset vote', () => unpause(room), resetVoteMs);
    broadcast(room, 'paused', pauseInfo(room));
  }

  function agreeReset(room, p) {
    const { agreed } = room.paused;
    if (agreed.includes(p)) return;
    agreed.push(p);
    if (room.seats.every((s, i) => !isHere(s) || s.idle || agreed.includes(i))) resetHand(room);
    else broadcast(room, 'agreed', { agreed });
  }

  function resetHand(room) {
    clearTimeout(room.pauseTimer);
    Object.assign(room, { paused: null, frozen: null });
    const events = startHand(room.match);
    events[0].reset = true;
    push(room, events);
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
      else {
        if (left) room.seats = room.seats.filter((s) => s !== seat);
        else expireWaiting(room);
        tellWaiting(room);
      }
      return;
    }
    if (room.seats.every((s) => s.isBot || s.left)) {
      closeRoom(room);
      return;
    }
    asks.check(room);
    if (room.paused?.vote) unpause(room);
    if (!left) loseCaller(room, room.seats.indexOf(seat));
    if (left) {
      takeOver(room, seat);
      release(room);
    } else expectBack(room, seat);
    tellSeats(room);
    expireEmpty(room);
  }

  function loseCaller(room, p) {
    const own = room.calls.get(p);
    if (own && !own.rejoined && nowAt(room) < own.safe) own.held = true;
    for (const [q, c] of room.calls) if (q !== p && nobodyToCatch(room, q)) c.alone = true;
    armCalls(room);
  }

  function regainCaller(room, p) {
    for (const [q, c] of room.calls) {
      if (q === p || !c.alone) continue;
      c.alone = false;
      c.until = Math.max(c.until, nowAt(room) + BACK_MS + catchMs);
    }
    if (room.calls.get(p)?.held) reopenCall(room, p);
    else armCalls(room);
  }

  function takeOver(room, seat) {
    const p = room.seats.indexOf(seat);
    seat.autoplay = true;
    const own = room.calls.get(p);
    if (own?.held) reopenCall(room, p);
    else if (own) own.botCall ??= nowAt(room) + botCallMs();
    armCalls(room);
    if (!handLive(room)) markReady(room, p);
    else if (room.match.turn === p) schedule(room, 0);
  }

  function expectBack(room, seat) {
    clearTimeout(seat.awayTimer);
    seat.awayTimer = later('bot takeover', () => takeOver(room, seat), botTakeoverMs);
  }

  function expireWaiting(room) {
    clearTimeout(room.emptyTimer);
    room.emptyTimer = later('waiting room expiry', () => {
      if (!room.match) closeRoom(room, 'This room expired.');
    }, waitingRoomMs);
  }

  function expireEmpty(room) {
    if (room.seats.some(isHere)) return;
    clearTimeout(room.emptyTimer);
    room.emptyTimer = later('empty room', () => {
      if (!room.seats.some(isHere)) closeRoom(room);
    }, room.paused && !room.paused.until ? pausedRoomMs : emptyRoomMs);
  }

  function release(room, late = false) {
    if (!room.holding || !rooms.has(room.code)) return;
    if (late || room.seats.every((s) => s.isBot || s.left || isHere(s))) {
      unpause(room);
      return;
    }
    clearTimeout(room.holdTimer);
    room.holdTimer = later('hold over', () => release(room, true), holdMs);
  }

  function markReady(room, p) {
    room.seats[p].ready = true;
    if (draining) return;
    if (!room.paused && !room.holding && room.seats.every((s) => s.ready)) nextHand(room);
    else tellSeats(room);
  }

  function findSeat(socket) {
    const table = rooms.get(socket.data.table);
    const here = table && ownSeat(table, socket.data, true);
    if (here) return { room: table, seat: here };
    let sameBrowser = null;
    for (const room of rooms.values()) {
      const seat = ownSeat(room, socket.data);
      if (seat && seat.tab === socket.data.tab) return { room, seat };
      if (seat && !sameBrowser) sameBrowser = { room, seat };
    }
    return sameBrowser;
  }

  function resume(room, seat, socket) {
    clearTimeout(seat.awayTimer);
    clearTimeout(room.emptyTimer);
    if (seat.socketId) {
      roomOfSocket.delete(seat.socketId);
      emitTo(seat, 'closed', { reason: ELSEWHERE });
    }
    const wasAuto = seat.autoplay;
    Object.assign(seat, { socketId: socket.id, left: false, tab: socket.data.tab, key: socket.data.key, userId: socket.data.userId ?? seat.userId ?? null, autoplay: false, idle: false, missed: 0 });
    roomOfSocket.set(socket.id, room);
    if (!room.match) {
      if (!startIfFull(room)) tellWaiting(room);
      return;
    }
    const p = room.seats.indexOf(seat);
    regainCaller(room, p);
    if (wasAuto && handLive(room) && room.match.turn === p) schedule(room, 0);
    emitTo(seat, 'update', { ...payload(room, p, []), chat: room.chat });
    asks.check(room);
    asks.show(room, socket.id);
    tellSeats(room);
    release(room);
  }

  function pack(room) {
    if (room.match && !room.frozen) freeze(room);
    const { code, createdAt, size, options, isPublic, deck, opener, match, budget, paused, frozen, calls, chat, tvOff, openedFrom: from } = room;
    const callsLeft = [...calls].map(([p, c]) => ({ p, opens: c.opens - frozen.at, safe: c.safe - frozen.at, until: c.until - frozen.at, moved: c.moved }));
    const seats = room.seats.map(({ name, key, tab, userId, isBot, left, autoplay, idle, missed, ready, pauses }) => ({ name, key, tab, userId, isBot, left, autoplay, idle, missed, ready, pauses }));
    return { code, createdAt, size, options, isPublic, deck, opener, match, budget, paused: paused?.until ? null : paused, frozen, callsLeft, chat, tvOff, openedFrom: from, seats };
  }

  function unpack({ callsLeft = [], ...saved }) {
    const room = {
      ...newRoom(),
      ...saved,
      frozen: saved.frozen && { ...saved.frozen, at: Date.now() },
      code: screens.isTaken(saved.code) ? newCode() : saved.code,
      options: cleanOptions(saved.options),
      deck: isDeck(saved.deck) ? saved.deck : DEFAULT_DECK,
      match: saved.match && restoreMatch(saved.match),
      holding: Boolean(saved.match) && !saved.paused,
      seats: saved.seats.map((seat) => ({ ...seat, socketId: null })),
    };
    rooms.set(room.code, room);
    if (!room.match) {
      expireWaiting(room);
      return;
    }
    watchCalls(room, 0);
    for (const { p, opens, safe, until, moved } of callsLeft) {
      const c = room.calls.get(p);
      if (!c) continue;
      const { at } = room.frozen;
      Object.assign(c, { opens: at + opens, safe: at + safe, until: at + until, moved, held: c.held && safe > 0 });
    }
    for (const seat of room.seats) if (!seat.isBot && !seat.left) expectBack(room, seat);
    expireEmpty(room);
  }

  async function claimTables() {
    const saved = await store.claim();
    for (const table of saved) safely('restore table', () => unpack(table));
    if (saved.length === 0) return;
    screens.claimed();
    for (const socket of [...seeking]) {
      const mine = !roomOfSocket.has(socket.id) && findSeat(socket);
      if (roomOfSocket.has(socket.id) || mine) seeking.delete(socket);
      if (mine) resume(mine.room, mine.seat, socket);
    }
  }

  async function keepClaiming() {
    const until = Date.now() + claimForMs;
    while (!handedOff && Date.now() < until) {
      try {
        claimNow = claimTables();
        await claimNow;
      } catch (err) {
        onError(err, 'claim tables');
      }
      await new Promise((resolve) => setTimeout(resolve, claimEveryMs).unref?.());
    }
    claiming = false;
    for (const socket of seeking) if (!roomOfSocket.has(socket.id)) socket.emit('rejoin-none');
    seeking.clear();
    screens.stopSeeking();
  }

  function cooling(socket, name, ms) {
    const now = Date.now();
    if (now - (socket.data[name] || 0) < ms) return true;
    socket.data[name] = now;
    return false;
  }

  const reject = (socket, room, p, error) => socket.emit('rejected', { error, ...payload(room, p, []) });

  function atTable(handler) {
    return (socket, data) => {
      const room = roomOfSocket.get(socket.id);
      if (room?.match) handler(socket, data, room, seatOf(room, socket));
    };
  }

  const handlers = {
    create(socket, { nickname, size, options, bots, deck, isPublic }) {
      if (draining) return socket.emit('problem', { error: UPDATING });
      if (rooms.size >= MAX_ROOMS || openedFrom(socket.data.ip) >= limits.openRooms) return socket.emit('problem', { error: 'Too many rooms are open right now. Try again in a minute.' });
      vacate(socket, true);
      const open = isPublic === true && bots !== true;
      const room = {
        ...newRoom(),
        code: newCode(),
        seats: [newSeat(socket, nickname)],
        size: isSeats(size) ? size : 4,
        options: cleanOptions(options),
        isPublic: open,
        tvOff: open,
        deck: isDeck(deck) ? deck : DEFAULT_DECK,
        opener: socket.data.key,
        openedFrom: socket.data.ip,
      };
      rooms.set(room.code, room);
      roomOfSocket.set(socket.id, room);
      if (bots === true) begin(room);
      else tellWaiting(room);
      return undefined;
    },

    join(socket, { code, nickname, mine: returning }) {
      socket.data.returning = returning === true;
      const { ip } = socket.data;
      if (isSpent(visitors.get(ip), 'wrongCodes', limits.wrongCodes)) {
        count('limit:codes');
        return socket.emit('problem', { error: SLOW_DOWN });
      }
      const room = rooms.get(typeof code === 'string' ? code.slice(0, 8).toUpperCase() : '');
      if (!room) {
        allowVisitor(ip, 'wrongCodes', limits.wrongCodes, limits.wrongCodeWindowMs);
        return socket.emit('problem', { error: NO_ROOM });
      }
      if (roomOfSocket.get(socket.id) === room) return undefined;
      const mine = ownSeat(room, socket.data, true, true);
      if (!mine && draining) return socket.emit('problem', { error: UPDATING });
      if (!mine && (room.match || room.seats.length >= room.size)) {
        const error = asks.offer(socket, room, 'Room is full');
        return error && socket.emit('problem', { error });
      }
      vacate(socket, true);
      if (mine) return resume(room, mine, socket);
      room.seats.push(newSeat(socket, nickname));
      roomOfSocket.set(socket.id, room);
      if (!startIfFull(room)) tellWaiting(room);
      return undefined;
    },

    size(socket, { size }) {
      const room = roomOfSocket.get(socket.id);
      if (!room || room.match || seatOf(room, socket) !== 0 || !isSeats(size) || size < room.seats.length) return;
      room.size = size;
      if (!startIfFull(room)) tellWaiting(room);
    },

    start(socket) {
      const room = roomOfSocket.get(socket.id);
      if (!room || room.match || seatOf(room, socket) !== 0) return undefined;
      if (draining) return socket.emit('problem', { error: UPDATING });
      if (!room.seats.every(isHere)) return socket.emit('problem', { error: SOMEONE_AWAY });
      return begin(room);
    },

    'ask-seat': (socket, data) => asks.ask(socket, data),
    'answer-seat': (socket, data) => asks.answer(socket, data),
    'cancel-seat': (socket) => asks.cancel(socket),

    rejoin(socket, { playing, code, mine: returning }) {
      if (roomOfSocket.has(socket.id)) return undefined;
      socket.data.returning = returning === true;
      socket.data.table = typeof code === 'string' ? code.slice(0, 8).toUpperCase() : null;
      const mine = findSeat(socket);
      if (mine) return resume(mine.room, mine.seat, socket);
      if (claiming) seeking.add(socket);
      if (claiming && playing === true) return undefined;
      return socket.emit('rejoin-none');
    },

    act: atTable((socket, action, room, p) => {
      wakeUp(room, p);
      const error = take(room, p, action);
      if (error) reject(socket, room, p, error);
    }),

    call: atTable((socket, _, room, p) => {
      if (!room.paused && !room.holding) aside(room, call(room.match, p));
    }),

    catch: atTable((socket, { p: other }, room, p) => {
      if (room.paused || room.holding) return;
      const early = room.match.silent.includes(other) && (room.calls.get(other).held || Date.now() < room.calls.get(other).safe);
      const error = early ? TOO_SOON : aside(room, catchOut(room.match, p, other));
      if (error) reject(socket, room, p, error);
    }),

    back: atTable((socket, _, room, p) => wakeUp(room, p)),

    ready: atTable((socket, _, room, p) => {
      if (room.paused || handLive(room)) return;
      wakeUp(room, p);
      markReady(room, p);
    }),

    pause: atTable((socket, _, room, by) => {
      if (room.paused || draining || isOver(room)) return;
      const seat = room.seats[by];
      const limited = withStrangers(room);
      if (limited && seat.pauses >= OPEN_PAUSES) {
        socket.emit('notice', { text: NO_PAUSES_LEFT });
        return;
      }
      room.paused = { by, ...(limited && { until: Date.now() + openPauseMs }) };
      room.holding = false;
      clearTimeout(room.holdTimer);
      if (!room.frozen) freeze(room);
      if (limited) {
        seat.pauses += 1;
        room.pauseTimer = later('pause over', () => unpause(room), openPauseMs);
      }
      broadcast(room, 'paused', pauseInfo(room));
    }),

    resume: atTable((socket, _, room) => {
      if (room.paused) unpause(room);
    }),

    reset: atTable((socket, { agree }, room, p) => {
      if (!handLive(room) || room.holding || draining) return;
      if (room.paused) {
        if (room.paused.vote) agreeReset(room, p);
        return;
      }
      if (agree === true) return;
      const others = room.seats.filter((s, i) => i !== p && !s.isBot && !s.left);
      const asked = others.filter((s) => isHere(s) && !s.idle);
      if (others.length === 0) resetHand(room);
      else if (asked.length === 0) socket.emit('notice', { text: NOBODY_TO_ASK });
      else if (Date.now() < (room.seats[p].askAgainAt ?? 0)) socket.emit('notice', { text: ASKED_TOO_SOON });
      else askReset(room, p);
    }),

    tv(socket, { off }) {
      const room = roomOfSocket.get(socket.id);
      if (room && screens.setOff(room, off)) tellTv(room);
    },

    deck(socket, { deck }) {
      const room = roomOfSocket.get(socket.id);
      if (!room || !opened(room, socket) || !isDeck(deck) || deck === room.deck || cooling(socket, 'deckAt', DECK_COOLDOWN_MS)) return;
      room.deck = deck;
      screens.send(room, 'deck', { deck });
    },

    emote: atTable((socket, { id }, room, p) => {
      if (typeof id !== 'string' || !(EMOJIS.includes(id) || isEmoteEnabled(id))) return;
      if (cooling(socket, 'emoteAt', EMOTE_COOLDOWN_MS)) return;
      broadcast(room, 'emote', { p, id });
    }),

    chat: atTable((socket, { text, ref }, room, p) => {
      const clean = cleanChat(text);
      if (!clean || room.seats.filter((s) => !s.isBot).length < 2) return;
      const sentAs = token(ref);
      if (sentAs && room.chat.some((m) => m.p === p && m.ref === sentAs)) return;
      if (withStrangers(room) && !allow(room.seats[p], 'chats', limits.chats, limits.chatWindowMs)) {
        count('limit:chat');
        socket.emit('notice', { text: CHAT_TOO_FAST });
        return;
      }
      const message = { id: (room.chat.at(-1)?.id ?? 0) + 1, p, ref: sentAs, text: clean };
      room.chat = [...room.chat, message].slice(-CHAT_KEPT);
      broadcast(room, 'chat', message);
    }),

    leave: (socket) => vacate(socket, true),

    'watch-rooms'(socket) {
      socket.join('room-browser');
      socket.emit('room-list', openTables());
    },

    'unwatch-rooms': (socket) => socket.leave('room-browser'),
  };

  function allowVisitor(ip, name, limit, windowMs) {
    const now = Date.now();
    if (visitors.size > 5000) {
      for (const [key, seen] of visitors) if (Object.values(seen).every((b) => now >= b.reset)) visitors.delete(key);
    }
    if (!visitors.has(ip)) visitors.set(ip, {});
    return allow(visitors.get(ip), name, limit, windowMs);
  }

  nsp.use(async (socket, next) => {
    if (handedOff) {
      socket.conn.close();
      return;
    }
    socket.data.ip = clientIp(socket.handshake.headers, socket.handshake.address);
    if (!allowVisitor(socket.data.ip, 'connections', limits.connections, limits.connectionWindowMs)) {
      count('limit:connect');
      next(new Error(SLOW_DOWN));
      return;
    }
    socket.data.key = token(socket.handshake.auth?.key);
    socket.data.tab = token(socket.handshake.auth?.tab);
    socket.data.version = socket.handshake.auth?.version;
    try {
      const user = await getUser(socket.request.headers);
      const player = user && (await loadPlayer(user.id));
      socket.data.name = player?.name;
      socket.data.userId = player?.termsAccepted ? player.userId : null;
    } catch (err) {
      onError(err, 'user lookup');
    }
    next();
  });

  createSlaps().attach(nsp, (socket) => roomOfSocket.get(socket.id));

  nsp.on('connection', (socket) => {
    if (handedOff) {
      socket.conn.close();
      return;
    }
    if (version !== null && socket.data.version !== version) socket.emit('outdated');
    for (const [event, handler] of Object.entries(handlers)) {
      socket.on(event, (data) => safely(event, () => {
        if (handedOff) return;
        if (!allow(socket.data, 'events', limits.events, limits.eventWindowMs)) {
          count('limit:events');
          return;
        }
        if (ROOM_EVENTS.includes(event) && !(allow(socket.data, 'rooms', limits.rooms, limits.roomWindowMs)
          && allowVisitor(socket.data.ip, 'rooms', limits.addressRooms, limits.roomWindowMs))) {
          count('limit:rooms');
          socket.emit('problem', { error: SLOW_DOWN });
          return;
        }
        handler(socket, asObject(data));
      }));
    }
    socket.on('disconnect', () => safely('disconnect', () => {
      seeking.delete(socket);
      if (!handedOff) vacate(socket, false);
      asks.cancel(socket);
    }));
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

  async function handOff(maxMs) {
    if (!store) return drain(maxMs);
    handedOff = true;
    await claimNow.catch(() => {});
    const open = [...rooms.values()];
    for (const room of open) {
      for (const timer of [room.emptyTimer, room.holdTimer, room.pauseTimer]) clearTimeout(timer);
      clearTimeout(room.callTimer);
      for (const seat of room.seats) clearTimeout(seat.awayTimer);
    }
    try {
      await store.save(open.map(pack));
    } catch (err) {
      onError(err, 'save tables');
      handedOff = false;
      for (const room of open) {
        if (room.match && !room.paused) unpause(room);
        for (const seat of room.seats) if (!seat.isBot && !seat.left && !nsp.sockets.has(seat.socketId)) seat.socketId = null;
        if (room.match) expireEmpty(room);
      }
      return drain(maxMs);
    }
    for (const room of open) screens.reconnect(room);
    rooms.clear();
    roomOfSocket.clear();
    for (const socket of [...nsp.sockets.values()]) socket.conn.close();
    return { unfinished: 0, handedOver: open.length };
  }

  screens.add({
    find: (code) => rooms.get(code),
    show: (room) => watchPayload(room),
    tell: tellTv,
    claiming: () => claiming,
    blocked: (ip) => isSpent(visitors.get(ip), 'wrongCodes', limits.wrongCodes),
    guessed: (ip) => allowVisitor(ip, 'wrongCodes', limits.wrongCodes, limits.wrongCodeWindowMs),
  });

  if (store) keepClaiming();

  function statusOf(room) {
    if (!room.match) return 'waiting';
    if (room.paused) return 'paused';
    if (handLive(room)) return 'playing';
    return isOver(room) ? 'over' : 'between';
  }

  const live = () => [...rooms.values()].map((room) => ({
    code: room.code,
    size: room.size,
    options: room.options,
    isPublic: room.isPublic,
    status: statusOf(room),
    scores: room.match ? [...room.match.scores] : null,
    createdAt: room.createdAt,
    players: room.seats.map((s) => ({ nickname: s.name, userId: s.userId ?? null, isBot: s.isBot, away: !s.isBot && !isHere(s) })),
  }));

  function closeRoomFor(code, reason) {
    const room = rooms.get(code);
    if (room) closeRoom(room, reason);
    return Boolean(room);
  }

  return { drain, handOff, live, closeRoomFor };
}
