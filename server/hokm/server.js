import crypto from 'crypto';
import { allow, isSpent, UPDATING } from '../game-server.js';
import { sanitizeNickname, NO_ROOM } from '../rooms.js';
import { clientIp, SLOW_DOWN } from '../security.js';
import { count, countMatch } from '../stats.js';
import { CHAT_TOO_FAST, createAnnouncer, NO_PAUSES_LEFT, OPEN_PAUSES, OPEN_PAUSE_MS, pickListed } from '../open-tables.js';
import { animationMs, TURN_MS, NEXT_HAND_MS, HURRY_MS, PICK_MS, RESUME_MS, RESET_VOTE_MS } from '../../client/src/hokm/timing.js';
import { DEFAULT_DECK, isDeck } from '../../client/src/hokm/decks.js';
import { EMOJIS } from '../../client/src/hokm/emojis.js';
import { CHAT_KEPT, cleanChat } from '../../client/src/hokm/chat.js';
import { CORE_EMOTE_IDS } from '../../client/src/utils/emotes.js';
import {
  createMatch, restoreMatch, startMatch, startHand, act, randomAction, viewFor, eventFor, useAbility, teamOf, hasPicked, pickAbilities, finishPicks, TARGETS,
} from './engine.js';
import { botAction, botPower } from './bot.js';
import { eventsForWatchers, viewForWatchers } from './watch.js';
import { createScreens } from '../screens.js';
import { ELSEWHERE, ownSeat } from '../seats.js';
import { createSeatAsks } from '../seat-asks.js';
import { createSlaps } from '../slaps.js';
import { newRecord, recordEvents, recordText } from './recorder.js';

const MAX_ROOMS = 300;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = ['Rostam', 'Shirin', 'Cyrus', 'Laleh', 'Babak', 'Yalda'];
const LIMITS = { events: 40, eventWindowMs: 5000, rooms: 6, addressRooms: 30, roomWindowMs: 10000, wrongCodes: 10, wrongCodeWindowMs: 60000, connections: 30, connectionWindowMs: 60000, openRooms: 25, chats: 20, chatWindowMs: 10000 };
const ROOM_EVENTS = ['create', 'join', 'watch', 'ask-seat'];
const SHOWN_TO_WATCHERS = ['seats', 'paused', 'resumed', 'agreed', 'emote'];
const EMOTE_COOLDOWN_MS = 800;
const DECK_COOLDOWN_MS = 1000;
const PAUSED = 'The game is paused';
const ASK_AGAIN_MS = 30000;
const SAVE_AGAIN_MS = [0, 3000, 15000];
const AFTER_POWER_MS = 5000;
const ASKED_TOO_SOON = 'Wait a little before you ask again.';
const NOBODY_TO_ASK = 'The other player is away.';
const SOMEONE_AWAY = 'Wait for everyone to come back.';
const OLD_PAGE = 'This page is out of date. Refresh it to play.';

const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const token = (value) => (typeof value === 'string' && /^[\w-]{8,64}$/.test(value) ? value : null);
const pick = (list) => list[crypto.randomInt(list.length)];

export function createHokmServer(io, deps = {}) {
  const nsp = io.of('/hokm');
  const rooms = new Map();
  const roomOfSocket = new Map();
  const visitors = new Map();
  const screens = deps.screens ?? createScreens(io);
  const getUser = deps.getUser || (async () => null);
  const loadPlayer = deps.loadPlayer || (async () => null);
  const onError = deps.onError || ((err, where) => console.error(`Hokm ${where} failed`, err));
  const limits = { ...LIMITS, ...deps.limits };
  const version = deps.version ?? null;
  const turnMs = deps.turnMs ?? TURN_MS;
  const hurryMs = Math.min(turnMs, deps.hurryMs ?? HURRY_MS);
  const afterPowerMs = deps.afterPowerMs ?? AFTER_POWER_MS;
  const pickMs = deps.pickMs ?? PICK_MS;
  const resumeMs = deps.resumeMs ?? RESUME_MS;
  const resetVoteMs = deps.resetVoteMs ?? RESET_VOTE_MS;
  const askAgainMs = deps.askAgainMs ?? ASK_AGAIN_MS;
  const isEmoteEnabled = deps.isEmoteEnabled || ((id) => CORE_EMOTE_IDS.includes(id));
  const botAbilityChance = deps.botAbilityChance ?? 0.6;
  const nextHandMs = deps.nextHandMs ?? NEXT_HAND_MS;
  const animation = deps.animationMs ?? animationMs;
  const botThinkMs = deps.botThinkMs ?? (() => 500 + Math.random() * 700);
  const botTakeoverMs = deps.botTakeoverMs ?? 30000;
  const emptyRoomMs = deps.emptyRoomMs ?? 120000;
  const holdMs = deps.holdMs ?? 20000;
  const store = deps.store ?? null;
  const claimEveryMs = deps.claimEveryMs ?? 2000;
  const claimForMs = deps.claimForMs ?? 300000;
  const seeking = new Set();
  const pausedRoomMs = deps.pausedRoomMs ?? 1800000;
  const waitingRoomMs = deps.waitingRoomMs ?? 900000;
  const timeoutSlackMs = deps.timeoutSlackMs ?? 500;
  const saveReplay = deps.saveReplay ?? null;
  const recordMatch = deps.recordMatch ?? (() => {});
  const saveAgainMs = deps.saveAgainMs ?? SAVE_AGAIN_MS;
  const openPauseMs = deps.openPauseMs ?? OPEN_PAUSE_MS;
  const saving = new Set();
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
  const withStrangers = (room) => room.isPublic && room.seats.filter((s) => !s.isBot && !s.left).length > 1;

  const openTables = () => pickListed([...rooms.values()].filter((room) => room.isPublic && !room.match && room.seats.length < room.size && isHere(room.seats[0])))
    .map(({ code, seats, size, target, chaos }) => ({ code, host: seats[0].name, players: seats.length, size, target, chaos }));

  const tellOpenTables = createAnnouncer(() => nsp.to('room-browser').emit('room-list', openTables()), deps.listEveryMs);
  const picking = (room) => room.match?.phase === 'pick';
  const handLive = (room) => Boolean(room.match) && (room.match.turn !== null || picking(room));
  const choosing = (room) => room.seats.filter((s, p) => !s.isBot && !s.autoplay && !hasPicked(room.match, p));

  function newCode() {
    let code;
    do code = Array.from({ length: 4 }, () => pick([...CODE_CHARS])).join('');
    while (screens.isTaken(code));
    return code;
  }

  const openedFrom = (ip) => [...rooms.values()].filter((room) => room.openedFrom === ip).length;

  function newSeat(socket, nickname) {
    return {
      name: sanitizeNickname(socket.data.name || nickname),
      key: socket.data.key,
      tab: socket.data.tab,
      userId: socket.data.userId ?? null,
      socketId: socket.id,
      isBot: false,
      left: false,
      autoplay: false,
      ready: false,
    };
  }

  const newBot = (name) => ({ name, isBot: true, socketId: null, left: false, autoplay: false, ready: false });

  function seatInfo(room) {
    return room.seats.map((s, p) => ({
      name: s.name, isBot: s.isBot, away: !s.isBot && !isHere(s), ready: s.ready, picked: picking(room) && hasPicked(room.match, p),
    }));
  }

  function payload(room, p, events) {
    return {
      code: room.code,
      seats: seatInfo(room),
      view: viewFor(room.match, p),
      events: events.map((e) => eventFor(e, p)),
      deck: room.deck,
      paused: pauseInfo(room),
      ...clock(room),
      tv: screens.info(room),
      ...(saveReplay && room.match.result && { signedIn: Boolean(room.seats[p].userId), replay: replayFor(room, p) }),
    };
  }

  const replayFor = (room, p) => (room.seats[p].userId ? room.replay : null);

  function watchPayload(room, events = []) {
    const { code, target, size, match, deck } = room;
    const table = { game: 'hokm', code, target, size, seats: seatInfo(room), deck };
    if (!match) return table;
    return { ...table, view: viewForWatchers(match), events: eventsForWatchers(match, events), paused: pauseInfo(room), ...clock(room) };
  }

  function tellTv(room) {
    for (const seat of room.seats) emitTo(seat, 'tv', screens.info(room));
  }

  function pauseInfo({ paused }) {
    if (!paused?.until) return paused;
    const { until, ...rest } = paused;
    return { ...rest, msLeft: Math.max(0, until - Date.now()) };
  }

  function clock(room) {
    return { msLeft: room.deadline ? Math.max(0, room.deadline - Date.now()) : null, budget: room.budget };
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
      leaveCurrent(socket);
      resume(room, room.seats[p], socket);
    },
    waitMs: deps.seatAskMs,
  });

  function broadcast(room, event, data) {
    for (const seat of room.seats) emitTo(seat, event, data);
    if (SHOWN_TO_WATCHERS.includes(event)) screens.send(room, event, data);
  }

  function closeRoom(room, reason) {
    clearTimeout(room.timer);
    clearTimeout(room.emptyTimer);
    clearTimeout(room.holdTimer);
    clearTimeout(room.pauseTimer);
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

  async function keepReplay(room) {
    const { record, match, target, chaos } = room;
    const seats = room.seats.map(({ name, isBot, userId = null }) => ({ name, isBot, userId }));
    room.record = null;
    if (!record || !seats.some((s) => s.userId)) return;
    const replay = { id: crypto.randomBytes(12).toString('base64url'), seats, target, chaos, scores: [...match.scores], text: recordText(record) };
    for (const ms of saveAgainMs) {
      if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
      try {
        if (!(await saveReplay(replay))) return;
        if (rooms.get(room.code) !== room || room.match.phase !== 'matchOver') return;
        room.replay = replay.id;
        room.seats.forEach((seat, p) => emitTo(seat, 'replay', { id: replayFor(room, p) }));
        return;
      } catch (err) {
        onError(err, 'save replay');
      }
    }
  }

  function note(room, events) {
    if (!room.record) return;
    try {
      recordEvents(room.record, room.match, events);
    } catch (err) {
      room.record = null;
      onError(err, 'record');
      return;
    }
    if (room.match.phase !== 'matchOver') return;
    const job = keepReplay(room).finally(() => saving.delete(job));
    saving.add(job);
  }

  function push(room, events, budget) {
    note(room, events);
    const delayMs = animation(events);
    if (events.some((e) => e.t === 'hand' && e.matchOver)) {
      countMatch(room.size === 4 ? 'teams' : room.chaos ? 'chaos' : 'duel', room.seats.map((s) => !s.left && s.userId).filter(Boolean));
      const { winner } = room.match.result;
      recordMatch({
        game: room.size === 4 ? 'hokm4' : 'hokm',
        scores: room.match.scores,
        seats: room.seats.map(({ userId, isBot }, p) => ({ userId: isBot ? null : userId, isBot, side: p % 2, won: p % 2 === winner })),
      });
    }
    schedule(room, delayMs, budget);
    const reseated = events.some((e) => e.t === 'mate') && room.chat.length > 0;
    room.seats.forEach((seat, p) => emitTo(seat, 'update', { ...payload(room, p, events), ...(reseated && { chat: room.chat }) }));
    screens.send(room, 'watch', () => watchPayload(room, events));
    botReact(room, events, delayMs);
  }

  const tasks = {
    'next hand': (room) => nextHand(room),
    'bot turn': (room) => botTurn(room),
    'close picks': (room) => push(room, finishPicks(room.match)),
    'turn timeout': (room) => take(room, room.match.turn, randomAction(room.match), true),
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
    const now = Date.now();
    room.frozen = {
      pending: room.pending && { task: room.pending.task, left: Math.max(0, room.pending.at - now) },
      deadline: room.deadline && Math.max(0, room.deadline - now),
    };
    room.pending = null;
    room.deadline = null;
  }

  function unpause(room) {
    const { pending, deadline } = room.frozen;
    clearTimeout(room.pauseTimer);
    if (room.paused?.vote) room.seats[room.paused.by].askAgainAt = Date.now() + askAgainMs;
    room.paused = null;
    room.holding = false;
    room.frozen = null;
    clearTimeout(room.holdTimer);
    if (deadline !== null) room.deadline = Date.now() + deadline + resumeMs;
    if (pending) arm(room, pending.task, pending.left + resumeMs);
    broadcast(room, 'resumed', { waitMs: resumeMs, ...clock(room) });
  }

  function schedule(room, delayMs, budget) {
    setClock(room, delayMs, budget);
    if (room.paused || room.holding) freeze(room);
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
        arm(room, 'close for update', delayMs + 5000);
      } else if (match.phase === 'handOver') {
        room.budget = nextHandMs;
        room.deadline = Date.now() + delayMs + nextHandMs;
        arm(room, 'next hand', delayMs + nextHandMs);
      }
      return;
    }
    if (picking(room)) {
      if (choosing(room).length === 0) {
        arm(room, 'close picks', delayMs + botThinkMs());
        return;
      }
      room.budget = pickMs;
      room.deadline = Date.now() + delayMs + pickMs;
      arm(room, 'close picks', delayMs + pickMs + timeoutSlackMs);
      return;
    }
    const seat = room.seats[match.turn];
    if (seat.isBot || seat.autoplay) {
      arm(room, 'bot turn', delayMs + botThinkMs());
      return;
    }
    room.budget = budget ?? turnBudget(match);
    room.deadline = Date.now() + delayMs + room.budget;
    arm(room, 'turn timeout', delayMs + room.budget + timeoutSlackMs);
  }

  function turnBudget(match) {
    return match.hurry[match.turn] > 0 ? hurryMs : turnMs;
  }

  function botTurn(room) {
    const { match } = room;
    const power = Math.random() < botAbilityChance ? botPower(match) : null;
    if (power) spend(room, match.turn, power);
    else take(room, match.turn, botAction(match));
  }

  function spend(room, p, { id, ...choice }) {
    if (room.paused) return PAUSED;
    const { events, error } = useAbility(room.match, p, id, choice);
    if (error) return error;
    const full = turnBudget(room.match);
    const left = room.deadline ? room.deadline - Date.now() : full;
    push(room, events, Math.min(full, Math.max(afterPowerMs, left)));
    return null;
  }

  function choose(room, p, ids) {
    if (room.paused) return PAUSED;
    const { events, error } = pickAbilities(room.match, p, ids);
    if (error) return error;
    if (!picking(room)) push(room, events);
    else if (choosing(room).length === 0) push(room, finishPicks(room.match));
    else {
      emitTo(room.seats[p], 'update', payload(room, p, []));
      tellSeats(room);
    }
    return null;
  }

  function botReact(room, events, delayMs) {
    const bots = [...room.seats.keys()].filter((i) => room.seats[i].isBot);
    if (bots.length === 0 || Math.random() < 0.55) return;
    const p = pick(bots);
    const last = events.at(-1);
    let emotes = null;
    if (last.t === 'hand') emotes = last.winner === teamOf(p) ? ['😎', '👏'] : ['😭', '😡'];
    else if (last.t === 'trick' && last.cut) emotes = teamOf(last.winner) === teamOf(p) ? ['😎', '🔥'] : ['😡', '💀'];
    else if (['swap', 'fog', 'hurry', 'chain', 'blind'].includes(last.t)) emotes = last.p === p ? ['😂', '😎'] : ['🤯', '😡'];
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
    if (room.match.phase === 'matchOver') openMatch(room);
    else if (room.match.phase === 'handOver') push(room, startHand(room.match));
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
    if (room.seats.every((s, i) => !isHere(s) || agreed.includes(i))) resetHand(room);
    else broadcast(room, 'agreed', { agreed });
  }

  function resetHand(room) {
    clearTimeout(room.pauseTimer);
    room.paused = null;
    room.frozen = null;
    const events = startHand(room.match);
    events[0].reset = true;
    push(room, events);
  }

  function begin(room) {
    room.match = createMatch(room.target, room.chaos, room.size);
    if (room.isPublic) tellOpenTables();
    openMatch(room);
  }

  function openMatch(room) {
    for (const seat of room.seats) seat.pauses = 0;
    room.record = saveReplay && newRecord();
    room.replay = null;
    const events = startMatch(room.match);
    const from = events.find((e) => e.t === 'mate')?.from;
    if (from) {
      room.seats = from.map((p) => room.seats[p]);
      room.chat = room.chat.map((m) => ({ ...m, p: from.indexOf(m.p) }));
    }
    push(room, events);
  }

  function startIfReady(room) {
    if (room.match || room.seats.length < room.size || (room.size === 4 && !room.isPublic)) return false;
    if (!room.seats.every((s) => s.isBot || isHere(s))) return false;
    if (room.size === 4) startTeams(room);
    else begin(room);
    return true;
  }

  function startTeams(room) {
    const names = crypto.randomInt(BOT_NAMES.length);
    room.seats = [0, 1, 2, 3].map((p) => room.seats[p] || newBot(BOT_NAMES[(names + p) % BOT_NAMES.length]));
    begin(room);
  }

  function tellWaiting(room) {
    const data = { code: room.code, seats: seatInfo(room), target: room.target, size: room.size, isPublic: room.isPublic, tv: screens.info(room) };
    if (room.isPublic) tellOpenTables();
    room.seats.forEach((seat, you) => emitTo(seat, 'waiting', { ...data, you }));
    screens.send(room, 'watch', () => watchPayload(room));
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
        expireWaiting(room);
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
    tellSeats(room);
    if (left) {
      takeOver(room, seat);
      release(room);
    } else expectBack(room, seat);
    expireEmpty(room);
  }

  function takeOver(room, seat) {
    const p = room.seats.indexOf(seat);
    const stillShowing = room.deadline ? Math.max(0, room.deadline - room.budget - Date.now()) : 0;
    seat.autoplay = true;
    if (picking(room) ? choosing(room).length === 0 : handLive(room) && room.match.turn === p) schedule(room, stillShowing);
    else if (!handLive(room)) markReady(room, p);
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
    if (late || room.seats.every((s) => s.isBot || s.left || isHere(s))) unpause(room);
    else {
      clearTimeout(room.holdTimer);
      room.holdTimer = later('hold over', () => release(room, true), holdMs);
    }
  }

  function markReady(room, p) {
    room.seats[p].ready = true;
    if (draining) return;
    if (!room.paused && !room.holding && room.seats.every((s) => s.ready)) nextHand(room);
    else tellSeats(room);
  }

  function resume(room, seat, socket) {
    clearTimeout(seat.awayTimer);
    clearTimeout(room.emptyTimer);
    if (seat.socketId) {
      roomOfSocket.delete(seat.socketId);
      emitTo(seat, 'closed', { reason: ELSEWHERE });
    }
    const wasAuto = seat.autoplay;
    Object.assign(seat, { socketId: socket.id, left: false, tab: socket.data.tab, key: socket.data.key, userId: socket.data.userId ?? seat.userId ?? null, autoplay: false });
    roomOfSocket.set(socket.id, room);
    if (!room.match) {
      if (!startIfReady(room)) tellWaiting(room);
      return;
    }
    const p = room.seats.indexOf(seat);
    const chooseAgain = picking(room) && !hasPicked(room.match, p) && (room.deadline ?? room.frozen?.deadline ?? null) === null;
    if (wasAuto && (room.match.turn === p || chooseAgain)) schedule(room, 0);
    emitTo(seat, 'update', { ...payload(room, p, []), chat: room.chat });
    asks.check(room);
    asks.show(room, socket.id);
    tellSeats(room);
    release(room);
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

  function pack(room) {
    if (room.match && !room.frozen) freeze(room);
    const { code, createdAt, size, target, chaos, isPublic, deck, opener, match, budget, paused, frozen, chat, record, replay, tvOff } = room;
    const seats = room.seats.map(({ name, key, tab, userId, isBot, left, autoplay, ready, pauses }) => ({ name, key, tab, userId, isBot, left, autoplay, ready, pauses }));
    return { code, createdAt, size, target, chaos, isPublic, deck, opener, match, budget, paused: paused?.until ? null : paused, frozen, chat, record, replay, tvOff, seats };
  }

  function unpack(saved) {
    const room = {
      ...newRoom(),
      ...saved,
      code: screens.isTaken(saved.code) ? newCode() : saved.code,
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
    for (const seat of room.seats) if (!seat.isBot && !seat.left) expectBack(room, seat);
    expireEmpty(room);
  }

  async function claimTables() {
    const saved = await store.claim();
    for (const table of saved) safely('restore table', () => unpack(table));
    if (saved.length === 0) return;
    screens.claimed();
    for (const socket of [...seeking]) {
      if (roomOfSocket.has(socket.id)) seeking.delete(socket);
      const mine = !roomOfSocket.has(socket.id) && findSeat(socket);
      if (!mine) continue;
      seeking.delete(socket);
      resume(mine.room, mine.seat, socket);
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

  function newRoom() {
    return {
      code: null,
      createdAt: Date.now(),
      size: 2,
      seats: [],
      target: 7,
      chaos: false,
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
      record: null,
      replay: null,
      tvOff: false,
    };
  }

  function leaveCurrent(socket) {
    screens.unwatch(socket);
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
    create(socket, { nickname, target, bot, chaos, deck, teams, isPublic }) {
      if (draining) return socket.emit('problem', { error: UPDATING });
      if (rooms.size >= MAX_ROOMS || openedFrom(socket.data.ip) >= limits.openRooms) return socket.emit('problem', { error: 'Too many rooms are open right now. Try again in a minute.' });
      leaveCurrent(socket);
      const open = isPublic === true && bot !== true;
      const room = {
        ...newRoom(),
        code: newCode(),
        seats: [newSeat(socket, nickname)],
        target: TARGETS.includes(target) ? target : 7,
        size: teams === true ? 4 : 2,
        chaos: chaos === true && teams !== true,
        isPublic: open,
        tvOff: open,
        deck: isDeck(deck) ? deck : DEFAULT_DECK,
        opener: socket.data.key,
        openedFrom: socket.data.ip,
      };
      if (room.size === 2 && bot === true) room.seats.push(newBot(pick(BOT_NAMES)));
      rooms.set(room.code, room);
      roomOfSocket.set(socket.id, room);
      if (room.size === 4 && bot === true) startTeams(room);
      else if (!startIfReady(room)) tellWaiting(room);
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
      if (!mine && room.seats.length >= room.size) {
        const error = asks.offer(socket, room, 'Room is full');
        return error && socket.emit('problem', { error });
      }
      leaveCurrent(socket);
      if (mine) return resume(room, mine, socket);
      room.seats.push(newSeat(socket, nickname));
      roomOfSocket.set(socket.id, room);
      if (!startIfReady(room)) tellWaiting(room);
      return undefined;
    },

    watch(socket, { code }) {
      const { ip } = socket.data;
      if (roomOfSocket.has(socket.id)) return undefined;
      if (screens.blocked(ip)) {
        count('limit:codes');
        return socket.emit('watch-over', { reason: SLOW_DOWN });
      }
      const wanted = typeof code === 'string' ? code.slice(0, 8).toUpperCase() : '';
      if (screens.watch(socket, wanted)) return undefined;
      screens.guessed(ip);
      return screens.seek(socket, wanted);
    },

    unwatch(socket) {
      screens.unwatch(socket);
    },

    tv(socket, { off }) {
      const room = roomOfSocket.get(socket.id);
      if (room && screens.setOff(room, off)) tellTv(room);
    },

    start(socket) {
      const room = roomOfSocket.get(socket.id);
      if (!room || room.match || room.size !== 4 || seatOf(room, socket) !== 0) return undefined;
      if (draining) return socket.emit('problem', { error: UPDATING });
      if (!room.seats.every(isHere)) return socket.emit('problem', { error: SOMEONE_AWAY });
      return startTeams(room);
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

    pick(socket, { ids }) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match) return;
      const p = seatOf(room, socket);
      const error = choose(room, p, ids);
      if (error) socket.emit('rejected', { error, ...payload(room, p, []) });
    },

    ability(socket, choice) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match) return;
      const p = seatOf(room, socket);
      const error = spend(room, p, choice);
      if (error) socket.emit('rejected', { error, ...payload(room, p, []) });
    },

    pause(socket) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match || room.paused || draining || room.match.phase === 'matchOver') return;
      const by = seatOf(room, socket);
      const limited = withStrangers(room);
      if (limited && (room.seats[by].pauses ?? 0) >= OPEN_PAUSES) {
        socket.emit('notice', { text: NO_PAUSES_LEFT });
        return;
      }
      room.paused = { by, ...(limited && { until: Date.now() + openPauseMs }) };
      room.holding = false;
      clearTimeout(room.holdTimer);
      if (!room.frozen) freeze(room);
      if (limited) {
        room.seats[by].pauses = (room.seats[by].pauses ?? 0) + 1;
        room.pauseTimer = later('pause over', () => unpause(room), openPauseMs);
      }
      broadcast(room, 'paused', pauseInfo(room));
    },

    resume(socket) {
      const room = roomOfSocket.get(socket.id);
      if (room?.paused) unpause(room);
    },

    reset(socket, { agree }) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match || !handLive(room) || room.holding || draining) return;
      const p = seatOf(room, socket);
      if (room.paused) {
        if (room.paused.vote) agreeReset(room, p);
        return;
      }
      if (agree === true) return;
      const others = room.seats.filter((_, i) => i !== p);
      if (others.every((s) => s.isBot || (room.size === 4 && s.left))) resetHand(room);
      else if (!others.some(isHere)) socket.emit('notice', { text: NOBODY_TO_ASK });
      else if (Date.now() < (room.seats[p].askAgainAt ?? 0)) socket.emit('notice', { text: ASKED_TOO_SOON });
      else askReset(room, p);
    },

    deck(socket, { deck }) {
      const room = roomOfSocket.get(socket.id);
      if (!room || !opened(room, socket) || !isDeck(deck) || deck === room.deck || cooling(socket, 'deckAt', DECK_COOLDOWN_MS)) return;
      room.deck = deck;
      screens.send(room, 'deck', { deck });
    },

    emote(socket, { id }) {
      const room = roomOfSocket.get(socket.id);
      if (!room?.match || typeof id !== 'string' || !(EMOJIS.includes(id) || isEmoteEnabled(id))) return;
      if (cooling(socket, 'emoteAt', EMOTE_COOLDOWN_MS)) return;
      broadcast(room, 'emote', { p: seatOf(room, socket), id });
    },

    chat(socket, { text, ref }) {
      const room = roomOfSocket.get(socket.id);
      const clean = cleanChat(text);
      if (!room?.match || !clean || room.seats.filter((s) => !s.isBot).length < 2) return;
      const p = seatOf(room, socket);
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
    },

    leave(socket) {
      leaveCurrent(socket);
    },

    'watch-rooms'(socket) {
      socket.join('room-browser');
      socket.emit('room-list', openTables());
    },

    'unwatch-rooms'(socket) {
      socket.leave('room-browser');
    },
  };

  const refuse = (socket, event, text) => (event === 'watch' ? socket.emit('watch-over', { reason: text }) : socket.emit('problem', { error: text }));

  function allowVisitor(ip, name, limit, windowMs) {
    const now = Date.now();
    if (visitors.size > 5000) {
      for (const [key, store] of visitors) if (Object.values(store).every((b) => now >= b.reset)) visitors.delete(key);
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
    const tooOld = version !== null && typeof socket.data.version !== 'string';
    if (version !== null && !tooOld && socket.data.version !== version) socket.emit('outdated');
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
          refuse(socket, event, SLOW_DOWN);
          return;
        }
        if (tooOld && ROOM_EVENTS.includes(event)) {
          refuse(socket, event, OLD_PAGE);
          return;
        }
        handler(socket, asObject(data));
      }));
    }
    socket.on('disconnect', () => safely('disconnect', () => {
      seeking.delete(socket);
      screens.unwatch(socket);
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
    await Promise.allSettled([...saving]);
    return { unfinished: rooms.size };
  }

  async function handOff(maxMs) {
    if (!store) return drain(maxMs);
    handedOff = true;
    await claimNow.catch(() => {});
    const open = [...rooms.values()];
    for (const room of open) {
      clearTimeout(room.emptyTimer);
      clearTimeout(room.holdTimer);
      clearTimeout(room.pauseTimer);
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
    rooms.clear();
    roomOfSocket.clear();
    for (const socket of [...nsp.sockets.values()]) socket.conn.close();
    await Promise.allSettled([...saving]);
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
    return room.match.phase === 'matchOver' ? 'over' : 'between';
  }

  const live = () => [...rooms.values()].map((room) => ({
    code: room.code,
    size: room.size,
    target: room.target,
    chaos: room.chaos,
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
