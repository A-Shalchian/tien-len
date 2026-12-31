import crypto from 'crypto';
import {
  avoidCodes, createRoom, joinRoom, startManually, redealHand, activeHumans, graceMs, getRoomBySocket, seatOf,
  getNicknames, getBotFlags, getAway, isAutoPlayed,
  packRoom, unpackRoom, everyoneBack,
  leaveSeat, rejoinSeat, giveSeat, dropAwayPlayers, closeIfAbandoned, requestNewHand, forceNextHand,
  joinMatchmaking, leaveMatchmaking, drainMatchmaking, rooms,
  listOpenRooms, busyReason, closeRoom, liveSnapshot, NO_ROOM, STILL_FINISHING, roomsHostedBy, roomsOpenedFrom,
} from './rooms.js';
import { playCards, pass, getGameState, mustPlay3S } from './game/engine.js';
import { findBotPlay } from './game/bot.js';
import { minBalance } from './game/payout.js';
import { dealEvents, overEvents, turnEvents, viewForWatchers } from './game/watch.js';
import { createScreens } from './screens.js';
import { ELSEWHERE } from './seats.js';
import { createSeatAsks } from './seat-asks.js';
import { createSlaps } from './slaps.js';
import { renamePlayers } from '../client/src/utils/scoring.js';
import { CORE_EMOTE_IDS } from '../client/src/utils/emotes.js';
import { CHAT_KEPT, cleanChat } from '../client/src/hokm/chat.js';
import { EMOJIS } from '../client/src/hokm/emojis.js';
import { DEFAULT_CLOTH, DEFAULT_DECK, isCloth, isDeck } from '../client/src/tienlen/decks.js';
import { dealMs, playMs, resultMs, RESET_VOTE_MS, RESUME_MS } from '../client/src/tienlen/timing.js';
import { clientIp, SLOW_DOWN } from './security.js';
import { count } from './stats.js';
import { CHAT_TOO_FAST, createAnnouncer, NO_PAUSES_LEFT, OPEN_PAUSES, OPEN_PAUSE_MS } from './open-tables.js';

export const MAX_MESSAGE_BYTES = 10000;
export const TURN_MS = 25000;
export const NEXT_HAND_MS = 20000;
export const UPDATING = 'The server is updating. Try again in a minute.';
const UPDATE_CLOSE = 'The server is updating. Start a new game in a minute.';
const UPDATE_NOTICE = 'The server is updating. This hand will finish, then the table closes.';
const TABLE_GONE = 'That table has closed.';
const IDLE_AFTER_TIMEOUTS = 2;
export const DEFAULT_LIMITS = {
  events: 40,
  eventWindowMs: 5000,
  rooms: 5,
  roomWindowMs: 10000,
  addressRooms: 30,
  wrongCodes: 10,
  wrongCodeWindowMs: 60000,
  openRooms: 25,
  connections: 30,
  connectionWindowMs: 60000,
  chats: 20,
  chatWindowMs: 10000,
};
const ROOM_EVENTS = { 'create-room': 'join-error', 'join-room': 'join-error', 'find-match': 'match-error', 'ask-seat': 'join-error' };
const EMOTE_COOLDOWN_MS = 800;
const LOOK_COOLDOWN_MS = 1000;
const ASK_AGAIN_MS = 30000;
const PAUSED = 'The game is paused';
const ASKED_TOO_SOON = 'You just asked. Wait a bit before asking again.';
const NOBODY_TO_ASK = 'The other players are away. Try again when they are back.';
const pick = (list) => list[crypto.randomInt(list.length)];
const NOT_IN_HAND = 'Those cards are not in your hand';

const token = (value) => (typeof value === 'string' && /^[\w-]{8,64}$/.test(value) ? value : null);

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function text(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function whole(value) {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseInt(value, 10) : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export function allow(store, name, limit, windowMs) {
  const now = Date.now();
  const bucket = store[name];
  if (!bucket || now >= bucket.reset) {
    store[name] = { count: 1, reset: now + windowMs };
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

export function isSpent(store, name, limit) {
  const bucket = store?.[name];
  return Boolean(bucket) && Date.now() < bucket.reset && bucket.count >= limit;
}

function cardList(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 13) return null;
  return value.every((id) => typeof id === 'string' && id.length <= 3) ? value : null;
}

export function createGameServer(io, deps) {
  const { getUser, loadPlayer, getBalance, recordOnlineHand, recordMatch = () => {} } = deps;
  const onError = deps.onError || ((err, where) => console.error(`Socket handler ${where} failed`, err));
  const savingHands = new Set();
  const closedAccounts = new Set();
  const limits = { ...DEFAULT_LIMITS, ...deps.limits };
  const turnMs = deps.turnMs ?? TURN_MS;
  const nextHandMs = deps.nextHandMs ?? NEXT_HAND_MS;
  const botDelay = deps.botDelay || ((seat) => (seat?.away || seat?.idle ? 700 : 800 + Math.random() * 1200));
  const drainCloseMs = deps.drainCloseMs ?? 10000;
  const savesInFlight = new Set();
  const store = deps.store ?? null;
  const holdMs = deps.holdMs ?? 20000;
  const resumeExtraMs = deps.resumeExtraMs ?? 3000;
  const dropGraceMs = deps.dropGraceMs ?? 5000;
  const stallMs = deps.stallMs ?? 15000;
  const claimEveryMs = deps.claimEveryMs ?? 2000;
  const claimForMs = deps.claimForMs ?? 300000;
  const seeking = new Map();
  let claiming = Boolean(store);
  let claimNow = Promise.resolve();
  let draining = false;
  let handedOff = false;
  const version = deps.version ?? null;
  const resumeMs = deps.resumeMs ?? RESUME_MS;
  const resetVoteMs = deps.resetVoteMs ?? RESET_VOTE_MS;
  const askAgainMs = deps.askAgainMs ?? ASK_AGAIN_MS;
  const openPauseMs = deps.openPauseMs ?? OPEN_PAUSE_MS;
  const isEmoteEnabled = deps.isEmoteEnabled || ((id) => CORE_EMOTE_IDS.includes(id));
  const addresses = new Map();
  const screens = deps.screens ?? createScreens(io);

  function safely(where, fn) {
    try {
      const out = fn();
      if (out && typeof out.catch === 'function') out.catch((err) => onError(err, where));
    } catch (err) {
      onError(err, where);
    }
  }

  function on(socket, event, handler) {
    socket.on(event, (payload) => safely(event, () => {
      if (handedOff) return undefined;
      if (event !== 'disconnect') {
        if (!allow(socket.data, 'events', limits.events, limits.eventWindowMs)) {
          count('limit:events');
          return undefined;
        }
        if (ROOM_EVENTS[event] && !(allow(socket.data, 'rooms', limits.rooms, limits.roomWindowMs)
          && allowAddress(addressOf(socket), 'rooms', limits.addressRooms, limits.roomWindowMs))) {
          count('limit:rooms');
          socket.emit(ROOM_EVENTS[event], { error: SLOW_DOWN });
          return undefined;
        }
      }
      return handler(asObject(payload));
    }));
  }

  const addressOf = (socket) => clientIp(socket.handshake.headers, socket.handshake.address);

  function allowAddress(ip, name, limit, windowMs) {
    if (addresses.size > 5000) {
      const now = Date.now();
      for (const [key, buckets] of addresses) if (Object.values(buckets).every((b) => now >= b.reset)) addresses.delete(key);
    }
    if (!addresses.has(ip)) addresses.set(ip, {});
    return allow(addresses.get(ip), name, limit, windowMs);
  }

  function later(where, fn, ms) {
    const timer = setTimeout(() => safely(where, fn), ms);
    timer.unref?.();
    return timer;
  }

  function closeRoomFor(code, reason, skipSocketId = null) {
    const room = closeRoom(code);
    if (!room) return false;
    stopTimers(room);
    screens.drop(room, reason);
    for (const p of room.players) {
      if (!p.socketId) continue;
      io.sockets.sockets.get(p.socketId)?.leave(room.code);
      if (p.socketId !== skipSocketId) io.to(p.socketId).emit('room-closed', { reason });
    }
    broadcastRoomList();
    return true;
  }

  function stopTimers(room) {
    for (const timer of [room.botTimer, room.turnTimer, room.nextHandTimer, room.holdTimer, room.pauseTimer]) clearTimeout(timer);
  }

  function saveOnlineHand(room, result) {
    const seats = room.game.players;
    const seatNumber = (id) => String(seats.indexOf(id));
    const { data } = result;
    const players = seats.map((id, seat) => {
      const p = room.players.find((x) => x.id === id);
      const place = data.instantWin ? (id === data.instantWin ? 1 : null) : data.order.indexOf(id) + 1 || null;
      return {
        seat,
        userId: p?.userId || null,
        name: p?.nickname || 'Player',
        place,
        points: result.points[id],
        chips: result.chips[id],
      };
    });
    const hand = { id: room.handId, stake: room.stake, data: renamePlayers(data, seatNumber), players };
    const userIds = players.map((p) => p.userId).filter(Boolean);
    for (const id of userIds) savingHands.add(id);
    const saving = saveWithRetry(hand)
      .catch((err) => console.error('Failed to save online hand', err))
      .finally(() => {
        for (const id of userIds) savingHands.delete(id);
        savesInFlight.delete(saving);
      });
    savesInFlight.add(saving);
  }

  async function saveWithRetry(hand) {
    for (let attempt = 0; ; attempt++) {
      try {
        await recordOnlineHand(hand);
        return;
      } catch (err) {
        if (err?.code === '23505') return;
        if (attempt >= 3) throw err;
        await new Promise((resolve) => setTimeout(resolve, 1000 * 3 ** attempt));
      }
    }
  }

  const broadcastRoomList = createAnnouncer(() => io.to('room-browser').emit('room-list', listOpenRooms()), deps.listEveryMs);

  const withStrangers = (room) => room.ranked || (room.isPublic && room.players.filter((p) => !p.isBot && !p.left).length > 1);

  function humans(room) {
    return room.players.filter((p) => !p.isBot && !p.away);
  }

  function emitToHumans(room, event, payload) {
    for (const p of humans(room)) {
      io.to(p.socketId).emit(event, typeof payload === 'function' ? payload(p) : payload);
    }
  }

  const isModern = (seat) => Boolean(io.sockets.sockets.get(seat.socketId)?.data.modern);

  function animationMs(room, ms) {
    if (deps.animationMs !== undefined) return deps.animationMs;
    return humans(room).some(isModern) ? ms : 0;
  }

  function connOf(socket, nickname = '') {
    const player = socket.data.player;
    return {
      socketId: socket.id,
      key: socket.data.key,
      tab: socket.data.tab,
      ip: addressOf(socket),
      userId: player?.userId || null,
      nickname: player?.name || nickname,
    };
  }

  function broadcastHandOver(room, result) {
    clearTimeout(room.turnTimer);
    room.turnDeadline = null;
    const { instantWin, order } = result.data;
    recordMatch({
      game: 'tienlen',
      seats: room.game.players.map((id, side) => {
        const p = room.players.find((x) => x.id === id);
        return { userId: p && !p.isBot ? p.userId : null, isBot: Boolean(p?.isBot), side, won: id === (instantWin || order[0]) };
      }),
    });
    if (room.ranked) saveOnlineHand(room, result);
    else count('tienlen:room');
    room.lastResult = {
      players: [...room.game.players],
      data: result.data,
      instantWinType: result.instantWinType,
      points: result.points,
      chips: result.chips,
      balances: result.balances,
      hands: result.hands,
      nicknames: getNicknames(room),
      stake: room.stake,
    };
    const last = lastPlay(result);
    const showMs = quietMs(room) + animationMs(room, resultMs({ ...result, last }));
    emitToHumans(room, 'hand-over', { ...room.lastResult, last, nextHandMs: draining ? null : nextHandMs + showMs });
    showScreens(room, overEvents(last, result));
    botsReact(room, result, showMs);
    const dropped = dropAwayPlayers(room);
    if (dropped.length > 0) {
      emitToHumans(room, 'player-left', { nicknames: getNicknames(room), playerCount: room.players.length });
    }
    if (closeIfAbandoned(room)) {
      screens.drop(room);
      broadcastRoomList();
      return;
    }
    clearTimeout(room.nextHandTimer);
    if (draining) {
      room.nextHandTimer = later(`close room ${room.code} for update`, () => closeRoomFor(room.code, UPDATE_CLOSE), drainCloseMs);
      return;
    }
    scheduleNextHand(room, nextHandMs + showMs);
  }

  function scheduleNextHand(room, ms = nextHandMs) {
    clearTimeout(room.nextHandTimer);
    room.nextHandLeft = null;
    room.nextHandDue = Date.now() + ms;
    room.nextHandTimer = later(`next hand in room ${room.code}`, () => {
      room.nextHandDue = null;
      const result = forceNextHand(room);
      if (result) afterNextHand(result);
    }, ms);
  }

  function afterNextHand(result) {
    const { room } = result;
    clearTimeout(room.nextHandTimer);
    room.nextHandDue = null;
    for (const k of result.kicked) {
      if (!k.isBot && k.socketId) io.to(k.socketId).emit('kicked-low-balance', { balance: k.balance, needed: minBalance(room.stake) });
      emitToHumans(room, 'player-kicked', { nickname: k.nickname, reason: 'low-balance' });
    }
    if (result.type === 'game-over') {
      emitToHumans(room, 'game-over-insufficient', { reason: 'Not enough players to continue' });
      return;
    }
    if (result.boughtIn.length > 0) emitToHumans(room, 'bought-in', { players: result.boughtIn });
    broadcastGameStart(room, result.deal);
  }

  function startPayload(room, p) {
    const game = room.game;
    return {
      hand: game.hands[p.id] || [],
      firstPlayer: game.turn,
      balances: { ...game.balances },
      nicknames: getNicknames(room),
      bots: getBotFlags(room),
      you: p.id,
      players: game.players,
      stake: room.stake,
      mustPlay3S: mustPlay3S(game, p.id),
      away: getAway(room),
      ...tableInfo(room),
      ...turnInfo(room),
    };
  }

  function screenSeats(room) {
    return room.players.map((p) => ({ id: p.id, name: p.nickname, isBot: p.isBot, away: Boolean(p.away), idle: Boolean(p.idle) }));
  }

  function clock(room) {
    return { msLeft: room.turnDeadline ? Math.max(0, room.turnDeadline - Date.now()) : null, budget: turnMs };
  }

  function screenPayload(room, events = [], balances = undefined) {
    const table = { game: 'tienlen', code: room.code, size: room.maxPlayers, stake: room.stake, seats: screenSeats(room), deck: room.deck, cloth: room.cloth };
    if (!room.game) return table;
    return { ...table, view: viewForWatchers(room, balances), events, paused: pauseInfo(room), ...clock(room) };
  }

  function showScreens(room, events, balances) {
    screens.send(room, 'watch', () => screenPayload(room, events, balances));
  }

  const tellTv = (room) => emitToHumans(room, 'tv', screens.info(room));

  function turnInfo(room) {
    return {
      turnMsLeft: room.turnDeadline ? Math.max(0, room.turnDeadline - Date.now()) : null,
      turnMs,
      idle: room.players.filter((p) => p.idle).map((p) => p.id),
    };
  }

  function tableInfo(room) {
    return { roomCode: room.code, ranked: room.ranked, deck: room.deck, cloth: room.cloth, paused: pauseInfo(room), tv: screens.info(room) };
  }

  function pauseInfo({ paused }) {
    if (!paused?.until) return paused ?? null;
    const { until, ...rest } = paused;
    return { ...rest, msLeft: Math.max(0, until - Date.now()) };
  }

  function lastPlay({ combo, playedBy, chop, finishedPlace }) {
    return combo ? { cards: combo.cards, type: combo.type, playedBy, chop: chop ?? null, place: finishedPlace ?? null } : undefined;
  }

  function statePayload(room, p, result = {}) {
    return {
      ...getGameState(room.game, p.id),
      lastPlay: lastPlay(result),
      passedBy: result.passedBy,
      newRound: result.type === 'new-round' || Boolean(result.newRound),
      nicknames: getNicknames(room),
      bots: getBotFlags(room),
      away: getAway(room),
      ...tableInfo(room),
      ...turnInfo(room),
    };
  }

  function broadcastGameStart(room, deal, reset = false) {
    room.moves = (room.moves || 0) + 1;
    room.turnLeft = null;
    room.handId = crypto.randomBytes(6).toString('hex');
    room.deck ??= DEFAULT_DECK;
    room.cloth ??= DEFAULT_CLOTH;
    room.quietUntil = Date.now() + animationMs(room, dealMs(room.game.players.length));
    if (!deal.result) scheduleNextTurn(room);
    emitToHumans(room, 'game-start', (p) => ({ ...startPayload(room, p), hand: deal.hands[p.id], balances: deal.balances, reset }));
    showScreens(room, dealEvents(reset), deal.balances);
    if (deal.result) broadcastHandOver(room, deal.result);
  }

  function broadcastChop(room, chop) {
    const nicknames = getNicknames(room);
    emitToHumans(room, 'chop', { ...chop, byName: nicknames[chop.by], victimName: nicknames[chop.victim] });
  }

  function broadcastState(room, result) {
    emitToHumans(room, 'game-state', (p) => statePayload(room, p, result));
    showScreens(room, turnEvents({ last: lastPlay(result), passedBy: result.passedBy, newRound: result.type === 'new-round' || result.newRound }));
  }

  function handleResult(room, result) {
    room.moves = (room.moves || 0) + 1;
    room.turnLeft = null;
    if (result.chop) broadcastChop(room, result.chop);
    if (result.type === 'hand-over') {
      broadcastHandOver(room, result);
      return;
    }
    const showMs = result.combo ? animationMs(room, playMs(lastPlay(result))) : 0;
    room.quietUntil = Date.now() + showMs;
    scheduleNextTurn(room);
    broadcastState(room, result);
    if (result.chop) botsReact(room, result, showMs);
  }

  const quietMs = (room) => Math.max(0, (room.quietUntil ?? 0) - Date.now());

  function sendEmote(room, from, emoteId) {
    for (const p of humans(room)) {
      if (isModern(p) || (p.id !== from && !EMOJIS.includes(emoteId))) io.to(p.socketId).emit('emote', { from, emoteId });
    }
    screens.send(room, 'emote', { p: from, id: emoteId });
  }

  function botsReact(room, { chop, data }, delayMs) {
    const isBot = (id) => room.players.some((p) => p.id === id && p.isBot);
    const choices = [];
    if (chop && isBot(chop.by)) choices.push([chop.by, ['😎', '🔥', '😂']]);
    if (chop && isBot(chop.victim)) choices.push([chop.victim, ['😭', '😡', '🤯']]);
    if (data) {
      const first = data.instantWin || data.order[0];
      const last = data.order.at(-1);
      if (isBot(first)) choices.push([first, ['😎', '👏', '🔥']]);
      if (last && isBot(last)) choices.push([last, ['😭', '💀', '🙏']]);
    }
    if (choices.length === 0 || Math.random() < 0.45) return;
    const [from, ids] = pick(choices);
    later('bot emote', () => {
      if (rooms.get(room.code) === room && !room.paused) sendEmote(room, from, pick(ids));
    }, delayMs + 300);
  }

  function graceLeft(seat) {
    return seat?.away && !seat.left ? dropGraceMs - (Date.now() - seat.awaySince) : 0;
  }

  function scheduleNextTurn(room) {
    const game = room.game;
    if (!game || game.handOver) {
      clearTimeout(room.turnTimer);
      room.turnDeadline = null;
      return;
    }
    if (room.holding || room.paused) return;
    const turn = game.turn;
    const seat = room.players.find((p) => p.id === turn);
    const key = `${turn}:${room.moves}`;
    if (room.limitKey !== key) {
      room.limitKey = key;
      room.turnLimit = withStrangers(room) ? Date.now() + quietMs(room) + turnMs + stallMs : Infinity;
    }
    const longest = Math.max(0, room.turnLimit - Date.now());
    if (isAutoPlayed(room, turn)) {
      clearTimeout(room.turnTimer);
      if (room.turnDeadline && seat?.away && !seat.left) room.turnLeft = Math.max(0, room.turnDeadline - Date.now());
      room.turnDeadline = null;
      clearTimeout(room.botTimer);
      room.botTimer = later(`bot turn in room ${room.code}`, () => executeBotTurn(room, turn), Math.max(quietMs(room) + botDelay(seat), Math.min(graceLeft(seat), longest)));
      return;
    }
    clearTimeout(room.botTimer);
    if (room.turnKey === key && room.turnDeadline) return;
    clearTimeout(room.turnTimer);
    room.turnKey = key;
    const fair = room.turnLeft === null || room.turnLeft === undefined ? quietMs(room) + turnMs : Math.max(room.turnLeft, resumeExtraMs);
    const ms = Math.min(fair, longest);
    room.turnLeft = null;
    room.turnDeadline = Date.now() + ms;
    room.turnTimer = later(`turn timer in room ${room.code}`, () => timeOutTurn(room, turn), ms);
  }

  function timeOutTurn(room, playerId) {
    const game = room.game;
    if (!game || game.handOver || game.turn !== playerId) return;
    const seat = room.players.find((p) => p.id === playerId);
    if (!seat) return;
    room.turnDeadline = null;
    seat.timeouts = (seat.timeouts || 0) + 1;
    if (seat.timeouts >= IDLE_AFTER_TIMEOUTS) seat.idle = true;
    const action = game.table ? 'pass' : 'play';
    const result = game.table ? pass(game, playerId) : playCards(game, playerId, [game.hands[playerId][0].id]);
    emitToHumans(room, 'turn-timeout', { playerId, nickname: seat.nickname, action, idle: Boolean(seat.idle) });
    if (result.error) {
      executeBotTurn(room, playerId);
      return;
    }
    handleResult(room, result);
  }

  function markActive(seat) {
    seat.timeouts = 0;
    seat.idle = false;
  }

  function botContext(game, playerId) {
    return {
      mustPlay3S: mustPlay3S(game, playerId),
      opponents: game.players
        .filter((id) => id !== playerId && !game.finished.includes(id))
        .map((id) => game.hands[id].length),
      ownerCards: game.table ? game.hands[game.table.playedBy]?.length ?? null : null,
      tableChopped: Boolean(game.table?.twos),
    };
  }

  function executeBotTurn(room, playerId) {
    const game = room.game;
    if (!game || game.handOver || game.turn !== playerId) return;

    const hand = game.hands[playerId];
    const table = game.table ? game.table.combo : null;
    const choice = findBotPlay(hand, table, botContext(game, playerId));

    let result = choice ? playCards(game, playerId, choice.cards.map((c) => c.id)) : null;
    if (!result || result.error) {
      result = table ? pass(game, playerId) : playCards(game, playerId, [hand[0].id]);
    }
    if (result.error) return;
    handleResult(room, result);
  }

  const asks = createSeatAsks({
    emit: (socketId, event, data) => io.to(socketId).emit(event, data),
    later,
    find: (code) => rooms.get(code),
    seatsOf: (room) => room.players.filter((p) => !p.isBot).map(({ id, nickname, key, userId, away, socketId }) => ({ id, name: nickname, key, userId, socketId: away ? null : socketId })),
    whoIs: (socket) => connOf(socket),
    letIn(room, id, socket) {
      if (getRoomBySocket(socket.id)) handleLeave(socket, true);
      sitBack(socket, giveSeat(room, id, connOf(socket)));
    },
    waitMs: deps.seatAskMs,
  });

  function handleLeave(socket, left) {
    leaveMatchmaking(socket.id);
    const current = getRoomBySocket(socket.id);
    if (left && current && !current.game && !current.ranked && current.host === seatOf(current, socket.id)?.id) {
      closeRoomFor(current.code, 'The host closed this room.', socket.id);
      return;
    }
    const out = leaveSeat(socket.id, { left });
    if (!out) return;

    const { room, seat } = out;
    socket.leave(room.code);
    broadcastRoomList();
    if (out.closed) {
      stopTimers(room);
      screens.drop(room);
      return;
    }
    asks.check(room);
    if (room.paused?.vote) unpause(room);

    if (out.away) {
      emitToHumans(room, 'player-away', { playerId: seat.id, nickname: seat.nickname, left });
      scheduleNextTurn(room);
      if (room.game && !room.game.handOver) broadcastState(room, {});
      checkAbandoned(room);
    } else {
      emitToHumans(room, 'player-left', { nicknames: getNicknames(room), playerCount: room.players.length });
    }
    if (!room.game) tellWaitingRoom(room);
    else tellSeats(room);
  }

  const tellSeats = (room) => screens.send(room, 'seats', { seats: screenSeats(room) });

  function freeze(room) {
    const now = Date.now();
    const left = (at) => (at ? Math.max(0, at - now) : null);
    room.turnLeft = room.turnLeft ?? left(room.turnDeadline);
    room.nextHandLeft = room.nextHandLeft ?? left(room.nextHandDue);
    stopTimers(room);
    room.holding = false;
    room.turnDeadline = null;
    room.nextHandDue = null;
  }

  function pause(room, paused) {
    freeze(room);
    room.paused = paused;
    emitToHumans(room, 'paused', pauseInfo(room));
    screens.send(room, 'paused', pauseInfo(room));
  }

  function unpause(room) {
    const { vote, by } = room.paused;
    const now = Date.now();
    clearTimeout(room.pauseTimer);
    room.paused = null;
    room.limitKey = null;
    for (const p of room.players) {
      if (vote && p.id === by) p.askAgainAt = now + askAgainMs;
      if (p.away) p.awaySince = now;
    }
    room.quietUntil = now + resumeMs;
    if (room.game.handOver) {
      if (room.nextHandLeft !== null) scheduleNextHand(room, room.nextHandLeft + resumeMs);
    } else {
      if (room.turnLeft !== null && room.turnLeft !== undefined) room.turnLeft += resumeMs;
      scheduleNextTurn(room);
    }
    emitToHumans(room, 'unpaused', {
      waitMs: resumeMs, vote: Boolean(vote), nextHandMs: room.nextHandDue ? room.nextHandDue - now : null, ...turnInfo(room),
    });
    screens.send(room, 'resumed', clock(room));
    if (room.players.some((p) => p.away)) checkAbandoned(room);
  }

  const voters = (room) => activeHumans(room).filter((p) => !p.idle);

  function resetHand(room) {
    stopTimers(room);
    room.paused = null;
    room.turnDeadline = null;
    broadcastGameStart(room, redealHand(room), true);
  }

  function agreeReset(room, seat) {
    const { agreed } = room.paused;
    if (!agreed.includes(seat.id)) agreed.push(seat.id);
    if (voters(room).every((p) => agreed.includes(p.id))) resetHand(room);
    else emitToHumans(room, 'agreed', { agreed });
  }

  function askReset(room, seat) {
    pause(room, { by: seat.id, name: seat.nickname, vote: true, agreed: [seat.id], until: Date.now() + resetVoteMs });
    room.pauseTimer = later(`reset vote in room ${room.code}`, () => unpause(room), resetVoteMs);
  }

  function checkAbandoned(room) {
    later(`abandon check in room ${room.code}`, () => {
      if (handedOff || rooms.get(room.code) !== room) return;
      const seated = room.players.length;
      if (closeIfAbandoned(room)) {
        stopTimers(room);
        screens.drop(room);
        broadcastRoomList();
      } else if (!room.game && room.players.length < seated) {
        tellWaitingRoom(room);
        broadcastRoomList();
      }
    }, graceMs(room) + 1000);
  }

  function waitingInfo(room, you) {
    return {
      nicknames: getNicknames(room),
      bots: getBotFlags(room),
      playerCount: room.players.length,
      maxPlayers: room.maxPlayers,
      roomCode: room.code,
      you: you.id,
      host: room.host,
      seats: room.players.map((p) => ({ id: p.id, name: p.nickname, isBot: p.isBot, away: p.away })),
      stake: room.stake,
      isPublic: room.isPublic,
      fillWithBots: room.fillWithBots,
      tv: screens.info(room),
    };
  }

  function tellWaitingRoom(room) {
    emitToHumans(room, 'player-joined', (you) => waitingInfo(room, you));
    showScreens(room);
  }

  function returnToSeat(socket, code = socket.data.table, onlyThere = false) {
    const found = rejoinSeat(socket.id, { userId: socket.data.player?.userId, key: socket.data.key, tab: socket.data.tab, returning: socket.data.returning }, code, onlyThere);
    if (!found) return false;
    sitBack(socket, found);
    return true;
  }

  function sitBack(socket, { room, seat, replaced }) {
    if (replaced) {
      io.sockets.sockets.get(replaced)?.leave(room.code);
      io.to(replaced).emit('room-closed', { reason: ELSEWHERE });
    }
    leaveMatchmaking(socket.id);
    socket.join(room.code);
    socket.emit('chat-log', { roomCode: room.code, messages: room.chat ?? [] });
    asks.check(room);
    if (!room.game) {
      tellWaitingRoom(room);
      return;
    }
    socket.emit('rejoined', {
      roomCode: room.code,
      start: startPayload(room, seat),
      state: statePayload(room, seat),
      handOver: room.game.handOver ? room.lastResult : null,
      nextHandMs: room.nextHandDue ? Math.max(0, room.nextHandDue - Date.now()) : null,
      ready: room.readyForNext.has(seat.id),
    });
    for (const p of humans(room)) {
      if (p.id !== seat.id) io.to(p.socketId).emit('player-back', { playerId: seat.id, nickname: seat.nickname });
    }
    asks.show(room, socket.id);
    tellSeats(room);
    if (room.holding) {
      if (everyoneBack(room)) release(room);
      return;
    }
    scheduleNextTurn(room);
    if (!room.game.handOver) broadcastState(room, {});
  }

  function release(room) {
    if (!room.holding || rooms.get(room.code) !== room) return;
    clearTimeout(room.holdTimer);
    room.holding = false;
    if (!room.game.handOver) {
      scheduleNextTurn(room);
      broadcastState(room, {});
      return;
    }
    if (room.nextHandDue) return;
    const ready = room.readyForNext.size;
    if (room.nextHandLeft === null && ready === 0) return;
    const allReady = ready > 0 && humans(room).every((p) => p.idle || room.readyForNext.has(p.id));
    const ms = allReady ? Math.min(500, nextHandMs) : (room.nextHandLeft ?? nextHandMs) + resumeExtraMs;
    scheduleNextHand(room, ms);
    emitToHumans(room, 'next-hand-timer', { nextHandMs: ms });
  }

  function packTable(room) {
    const now = Date.now();
    const left = (at) => (at ? Math.max(0, at - now) : null);
    return {
      ...packRoom(room),
      turnLeft: room.turnLeft ?? left(room.turnDeadline),
      nextHandLeft: room.nextHandLeft ?? left(room.nextHandDue),
    };
  }

  function unpackTable(saved) {
    const room = unpackRoom(saved);
    if (room.turnLeft !== null) room.turnLeft += resumeExtraMs;
    room.deck = isDeck(room.deck) ? room.deck : DEFAULT_DECK;
    room.cloth = isCloth(room.cloth) ? room.cloth : DEFAULT_CLOTH;
    room.paused ??= null;
    if (room.game && !room.paused) {
      room.holding = true;
      room.holdTimer = later(`hold room ${room.code} after an update`, () => release(room), holdMs);
    }
    checkAbandoned(room);
  }

  async function claimTables() {
    const saved = await store.claim();
    if (saved.length === 0) return;
    for (const table of saved) safely('restore table', () => unpackTable(table));
    broadcastRoomList();
    screens.claimed();
    for (const socket of [...seeking.keys()]) {
      if (getRoomBySocket(socket.id) || returnToSeat(socket)) seeking.delete(socket);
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
      await new Promise((resolve) => { setTimeout(resolve, claimEveryMs).unref?.(); });
    }
    claiming = false;
    screens.stopSeeking();
    for (const [socket, playing] of seeking) {
      if (playing && !handedOff && !getRoomBySocket(socket.id)) socket.emit('room-closed', { reason: TABLE_GONE });
    }
    seeking.clear();
  }

  function releaseHostedRooms(conn) {
    for (const room of roomsHostedBy(conn)) {
      const host = room.players.find((p) => p.id === room.host);
      if (!room.game) {
        closeRoomFor(room.code, 'The host closed this room.', host.socketId);
        io.to(host.socketId).emit('room-closed', { reason: 'You opened a new room, so your old one closed.' });
        continue;
      }
      const hostSocket = io.sockets.sockets.get(host.socketId);
      if (!hostSocket) continue;
      handleLeave(hostSocket, true);
      hostSocket.emit('room-closed', { reason: 'You opened a new room, so you left this game.' });
    }
  }

  function seatFor(socket) {
    const room = getRoomBySocket(socket.id);
    const seat = seatOf(room, socket.id);
    return seat && room.game ? { room, seat } : null;
  }

  function cooling(store, name, ms) {
    const now = Date.now();
    if (now - (store[name] ?? 0) < ms) return true;
    store[name] = now;
    return false;
  }

  function changeLook(socket, name, value, isKnown) {
    const room = getRoomBySocket(socket.id);
    const seat = seatOf(room, socket.id);
    if (!seat || seat.id !== room.host || !isKnown(value) || room[name] === value || cooling(socket.data, `${name}At`, LOOK_COOLDOWN_MS)) return;
    room[name] = value;
    screens.send(room, name, { [name]: value });
  }

  io.use(async (socket, next) => {
    if (handedOff) {
      socket.conn.close();
      return;
    }
    if (!allowAddress(addressOf(socket), 'connections', limits.connections, limits.connectionWindowMs)) {
      count('limit:connect');
      next(new Error(SLOW_DOWN));
      return;
    }
    socket.data.key = token(socket.handshake.auth?.key);
    socket.data.tab = token(socket.handshake.auth?.tab);
    socket.data.modern = typeof socket.handshake.auth?.version === 'string';
    try {
      const user = await getUser(socket.request.headers);
      socket.data.player = user ? await loadPlayer(user.id) : null;
    } catch (err) {
      console.error('Failed to load socket user', err);
      socket.data.player = null;
    }
    next();
  });

  createSlaps().attach(io.of('/'), (socket) => getRoomBySocket(socket.id), {
    tellPlain: (socket, p, emoteId) => {
      if (socket.data.modern) socket.emit('emote', { from: getRoomBySocket(socket.id).players[p].id, emoteId });
    },
  });

  io.on('connection', (socket) => {
    if (handedOff) {
      socket.conn.close();
      return;
    }
    if (version !== null && socket.data.modern && socket.handshake.auth.version !== version) socket.emit('outdated');
    on(socket, 'watch-rooms', () => {
      socket.join('room-browser');
      socket.emit('room-list', listOpenRooms());
    });

    on(socket, 'unwatch-rooms', () => {
      socket.leave('room-browser');
    });

    on(socket, 'create-room', ({ nickname, stake, maxPlayers, fillWithBots, isPublic, start, deck, cloth }) => {
      if (draining) {
        socket.emit('join-error', { error: UPDATING });
        return;
      }
      leaveMatchmaking(socket.id);
      if (getRoomBySocket(socket.id)) handleLeave(socket, true);
      const conn = connOf(socket, text(nickname, 40));
      releaseHostedRooms(conn);
      const code = roomsOpenedFrom(conn.ip) < limits.openRooms && createRoom(
        conn,
        clamp(whole(stake) || 10, 1, 100),
        clamp(whole(maxPlayers) || 4, 2, 4),
        fillWithBots === true,
        isPublic === true,
      );
      if (!code) {
        socket.emit('join-error', { error: 'Too many rooms are open right now. Try again in a minute.' });
        return;
      }
      const room = rooms.get(code);
      room.deck = isDeck(deck) ? deck : DEFAULT_DECK;
      room.cloth = isCloth(cloth) ? cloth : DEFAULT_CLOTH;
      socket.join(code);
      socket.emit('room-created', waitingInfo(room, room.players[0]));
      if (start === true) {
        broadcastGameStart(room, startManually(socket.id, true).dealResult);
        return;
      }
      broadcastRoomList();
    });

    on(socket, 'join-room', ({ roomCode, nickname, mine }) => {
      socket.data.returning = mine === true;
      if (draining) {
        socket.emit('join-error', { error: UPDATING });
        return;
      }
      const address = addressOf(socket);
      if (isSpent(addresses.get(address), 'wrongCodes', limits.wrongCodes)) {
        count('limit:codes');
        socket.emit('join-error', { error: SLOW_DOWN });
        return;
      }
      leaveMatchmaking(socket.id);
      const code = text(roomCode, 8).toUpperCase();
      const current = getRoomBySocket(socket.id);
      if (current && current.code !== code) handleLeave(socket, true);
      if (current?.code !== code && returnToSeat(socket, code, true)) return;
      const result = joinRoom(code, connOf(socket, text(nickname, 40)));

      if (result.error) {
        if (result.error === NO_ROOM) allowAddress(address, 'wrongCodes', limits.wrongCodes, limits.wrongCodeWindowMs);
        const error = result.error === NO_ROOM ? NO_ROOM : asks.offer(socket, rooms.get(code), result.error);
        if (error) socket.emit('join-error', { error });
        return;
      }

      socket.join(code);
      broadcastRoomList();
      if (result.room.chat?.length > 0) socket.emit('chat-log', { roomCode: code, messages: result.room.chat });

      if (result.waiting) {
        tellWaitingRoom(result.room);
        return;
      }

      broadcastGameStart(result.room, result.dealResult);
    });

    on(socket, 'ask-seat', (data) => asks.ask(socket, data));
    on(socket, 'answer-seat', (data) => asks.answer(socket, data));
    on(socket, 'cancel-seat', () => asks.cancel(socket));

    on(socket, 'start-game', ({ bots }) => {
      const result = startManually(socket.id, bots === true);
      if (result.error) {
        socket.emit('join-error', { error: result.error });
        return;
      }

      broadcastRoomList();
      broadcastGameStart(result.room, result.dealResult);
    });

    on(socket, 'play-cards', ({ cardIds }) => {
      const found = seatFor(socket);
      if (!found) return;
      const { room, seat } = found;

      const cards = cardList(cardIds);
      const result = room.paused ? { error: PAUSED } : cards ? playCards(room.game, seat.id, cards) : { error: NOT_IN_HAND };
      if (result.error) {
        socket.emit('invalid-play', { reason: result.error });
        return;
      }
      markActive(seat);
      handleResult(room, result);
    });

    on(socket, 'pass', () => {
      const found = seatFor(socket);
      if (!found) return;
      const { room, seat } = found;

      const result = room.paused ? { error: PAUSED } : pass(room.game, seat.id);
      if (result.error) {
        socket.emit('invalid-play', { reason: result.error });
        return;
      }
      markActive(seat);
      handleResult(room, result);
    });

    on(socket, 'resume', () => {
      const found = seatFor(socket);
      if (!found || !found.seat.idle) return;
      markActive(found.seat);
      scheduleNextTurn(found.room);
      if (!found.room.game.handOver) broadcastState(found.room, {});
    });

    on(socket, 'new-hand', () => {
      if (draining) return;
      const held = seatFor(socket);
      if (held?.room.paused) return;
      if (held?.room.holding && held.room.game.handOver) {
        markActive(held.seat);
        held.room.readyForNext.add(held.seat.id);
        socket.emit('waiting-for-opponent');
        return;
      }
      const result = requestNewHand(socket.id);
      if (!result) return;
      if (result.waiting) {
        if (!result.room.nextHandDue) {
          scheduleNextHand(result.room);
          emitToHumans(result.room, 'next-hand-timer', { nextHandMs });
        }
        socket.emit('waiting-for-opponent');
        return;
      }
      afterNextHand(result);
    });

    on(socket, 'rejoin', ({ playing, code, mine }) => {
      if (getRoomBySocket(socket.id)) return;
      socket.data.returning = mine === true;
      socket.data.table = text(code, 8).toUpperCase();
      if (returnToSeat(socket)) return;
      if (claiming) seeking.set(socket, playing === true);
      socket.emit('rejoin-none', { searching: claiming });
    });

    on(socket, 'find-match', async ({ bet, maxPlayers }) => {
      if (draining) {
        socket.emit('match-error', { error: UPDATING });
        return;
      }
      if (!socket.data.player) {
        socket.emit('match-error', { error: 'Sign in with Google to play Quick Match.', needsLogin: true });
        return;
      }

      const stake = clamp(whole(bet) || 10, 1, 250);
      const players = clamp(whole(maxPlayers) || 4, 2, 4);

      let player;
      let balance;
      try {
        player = await loadPlayer(socket.data.player.userId);
        balance = player ? await getBalance(player.userId) : 0;
      } catch (err) {
        console.error('Failed to load chips for matchmaking', err);
        socket.emit('match-error', { error: 'Could not load your chips. Try again.' });
        return;
      }

      if (!socket.connected || handedOff) return;
      if (!player || closedAccounts.has(player.userId)) {
        socket.data.player = null;
        socket.emit('match-error', { error: 'Sign in with Google to play Quick Match.', needsLogin: true });
        return;
      }
      socket.data.player = player;
      if (!player.termsAccepted) {
        socket.emit('match-error', { error: 'Accept the terms to play Quick Match.', needsConsent: true });
        return;
      }
      if (balance < minBalance(stake)) {
        socket.emit('match-error', { error: `You need at least ${minBalance(stake)} chips for this stake. You have ${balance}.` });
        return;
      }
      const busy = busyReason(player.userId) || (savingHands.has(player.userId) ? STILL_FINISHING : null);
      if (busy) {
        socket.emit('match-error', { error: busy });
        return;
      }

      if (getRoomBySocket(socket.id)) handleLeave(socket, true);
      const result = joinMatchmaking(connOf(socket), stake, players, balance);
      if (result.matched) {
        for (const p of result.room.players) io.sockets.sockets.get(p.socketId)?.join(result.room.code);
        broadcastGameStart(result.room, result.dealResult);
      } else {
        socket.emit('match-queued', { position: result.position, needed: result.needed, bet: stake });
      }
    });

    on(socket, 'cancel-match', () => {
      leaveMatchmaking(socket.id);
      socket.emit('match-cancelled');
    });

    on(socket, 'leave-room', () => handleLeave(socket, true));

    on(socket, 'pause', () => {
      const found = seatFor(socket);
      if (!found || found.room.ranked || found.room.paused || draining) return;
      const { room, seat } = found;
      const paused = { by: seat.id, name: seat.nickname };
      if (!withStrangers(room)) {
        pause(room, paused);
        return;
      }
      if ((seat.pauses ?? 0) >= OPEN_PAUSES) {
        socket.emit('notice', { text: NO_PAUSES_LEFT });
        return;
      }
      seat.pauses = (seat.pauses ?? 0) + 1;
      pause(room, { ...paused, until: Date.now() + openPauseMs });
      room.pauseTimer = later(`pause in room ${room.code}`, () => unpause(room), openPauseMs);
    });

    on(socket, 'unpause', () => {
      const found = seatFor(socket);
      if (found?.room.paused) unpause(found.room);
    });

    on(socket, 'reset', ({ agree }) => {
      const found = seatFor(socket);
      if (!found) return;
      const { room, seat } = found;
      if (room.ranked || room.game.handOver || room.holding || draining) return;
      markActive(seat);
      if (room.paused) {
        if (room.paused.vote) agreeReset(room, seat);
        return;
      }
      if (agree === true) return;
      const others = room.players.filter((p) => p !== seat && !p.isBot && !p.left);
      if (others.length === 0) resetHand(room);
      else if (!voters(room).some((p) => p !== seat)) socket.emit('notice', { text: NOBODY_TO_ASK });
      else if (Date.now() < (seat.askAgainAt ?? 0)) socket.emit('notice', { text: ASKED_TOO_SOON });
      else askReset(room, seat);
    });

    on(socket, 'deck', ({ deck }) => changeLook(socket, 'deck', deck, isDeck));

    on(socket, 'cloth', ({ cloth }) => changeLook(socket, 'cloth', cloth, isCloth));

    on(socket, 'tv', ({ off }) => {
      const room = getRoomBySocket(socket.id);
      if (seatOf(room, socket.id) && screens.setOff(room, off)) tellTv(room);
    });

    on(socket, 'chat', ({ text: said, ref }) => {
      const room = getRoomBySocket(socket.id);
      const seat = seatOf(room, socket.id);
      const clean = cleanChat(said);
      if (!seat || !clean || room.players.filter((p) => !p.isBot).length < 2) return;
      const chat = room.chat ?? [];
      const sentAs = token(ref);
      if (sentAs && chat.some((m) => m.p === seat.id && m.ref === sentAs)) return;
      if (withStrangers(room) && !allow(seat, 'chats', limits.chats, limits.chatWindowMs)) {
        count('limit:chat');
        socket.emit('notice', { text: CHAT_TOO_FAST });
        return;
      }
      const id = Math.max(Date.now(), (chat.at(-1)?.id ?? 0) + 1);
      const message = { id, p: seat.id, name: seat.nickname, ref: sentAs, text: clean };
      room.chat = [...chat, message].slice(-CHAT_KEPT);
      emitToHumans(room, 'chat', message);
    });

    on(socket, 'emote', ({ emoteId }) => {
      const id = typeof emoteId === 'string' && (EMOJIS.includes(emoteId) || isEmoteEnabled(emoteId)) ? emoteId : null;
      if (!id) return;
      const now = Date.now();
      if (now - (socket.data.lastEmote || 0) < EMOTE_COOLDOWN_MS) return;
      const room = getRoomBySocket(socket.id);
      const seat = seatOf(room, socket.id);
      if (!seat) return;
      socket.data.lastEmote = now;
      sendEmote(room, seat.id, id);
    });

    on(socket, 'disconnect', () => {
      asks.cancel(socket);
      seeking.delete(socket);
      handleLeave(socket, false);
    });
  });

  function closeAccount(userId) {
    closedAccounts.add(userId);
    let playing = savingHands.has(userId);
    for (const room of [...rooms.values()]) {
      const seat = room.ranked && room.players.find((p) => p.userId === userId);
      if (!seat) continue;
      if (room.game && !room.game.handOver) playing = true;
      const socket = !seat.away && io.sockets.sockets.get(seat.socketId);
      if (socket) {
        handleLeave(socket, true);
        socket.emit('room-closed', { reason: TABLE_GONE });
      } else {
        seat.left = true;
      }
    }
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.player?.userId !== userId) continue;
      socket.data.player = null;
      if (leaveMatchmaking(socket.id)) socket.emit('match-cancelled');
    }
    return playing;
  }

  function liveHands() {
    return [...rooms.values()].filter((room) => room.game && !room.game.handOver);
  }

  async function drain(maxMs = 290000) {
    draining = true;
    for (const socketId of drainMatchmaking()) io.to(socketId).emit('match-error', { error: UPDATING });
    for (const room of [...rooms.values()]) {
      if (room.paused) unpause(room);
      if (room.game && !room.game.handOver) emitToHumans(room, 'server-update', { reason: UPDATE_NOTICE });
      else closeRoomFor(room.code, UPDATE_CLOSE);
    }
    const deadline = Date.now() + maxMs;
    while (Date.now() < deadline && (liveHands().length > 0 || savesInFlight.size > 0)) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await Promise.allSettled([...savesInFlight]);
    return { unfinished: liveHands().length };
  }

  function carryOn(open) {
    handedOff = false;
    for (const room of open) {
      for (const p of [...room.players]) {
        if (p.isBot || p.away || io.sockets.sockets.has(p.socketId)) continue;
        leaveSeat(p.socketId, { left: false });
      }
      room.holding = false;
      room.turnDeadline = null;
      if (room.game && !room.game.handOver) scheduleNextTurn(room);
    }
  }

  async function handOff(maxMs) {
    if (!store) return drain(maxMs);
    handedOff = true;
    await claimNow.catch(() => {});
    const open = [...rooms.values()];
    open.forEach(stopTimers);
    try {
      await store.save(open.map(packTable));
    } catch (err) {
      onError(err, 'save tables');
      carryOn(open);
      return drain(maxMs);
    }
    drainMatchmaking();
    for (const room of open) {
      closeRoom(room.code);
      screens.reconnect(room);
    }
    for (const socket of [...io.sockets.sockets.values()]) socket.conn.close();
    await Promise.allSettled([...savesInFlight]);
    return { unfinished: 0, handedOver: open.length };
  }

  avoidCodes(screens.isTaken);
  screens.add({
    find: (code) => rooms.get(code),
    show: (room) => screenPayload(room),
    tell: tellTv,
    claiming: () => claiming,
    blocked: (ip) => isSpent(addresses.get(ip), 'wrongCodes', limits.wrongCodes),
    guessed: (ip) => allowAddress(ip, 'wrongCodes', limits.wrongCodes, limits.wrongCodeWindowMs),
  });

  if (store) keepClaiming();

  return {
    drain,
    handOff,
    closeRoomFor,
    closeAccount,
    reopenAccount: (userId) => closedAccounts.delete(userId),
    live: () => ({ ...liveSnapshot(), connections: io.engine.clientsCount }),
  };
}
