import crypto from 'crypto';
import { createGame, dealHand } from './game/engine.js';
import { createBotId, pickBotName } from './game/bot.js';
import { minBalance, PRACTICE_CHIPS } from './game/payout.js';
import { shortText } from './names.js';
import { pickListed } from './open-tables.js';
import { samePerson } from './seats.js';

export const REJOIN_GRACE_MS = 60000;
export const PAUSED_GRACE_MS = 1800000;
export const MAX_ROOMS = 500;
export const NO_ROOM = 'Room not found';

const rooms = new Map();
const socketToRoom = new Map();
let usedElsewhere = () => false;

export function sanitizeNickname(name) {
  const raw = typeof name === 'string' ? name : '';
  return shortText(raw.replace(/[<>&"'/]/g, ''), 20) || 'Player';
}

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[crypto.randomInt(chars.length)];
  }
  return code;
}

const isTaken = (code) => rooms.has(code) || usedElsewhere(code);

function avoidCodes(isUsed) {
  usedElsewhere = isUsed;
}

function newCode() {
  let code = generateCode();
  while (isTaken(code)) code = generateCode();
  return code;
}

function ownerKey(conn) {
  if (conn.userId) return `u:${conn.userId}`;
  if (conn.key) return `k:${conn.key}`;
  return `s:${conn.socketId}`;
}

function humanSeat(conn) {
  return {
    id: `p_${crypto.randomBytes(6).toString('hex')}`,
    owner: ownerKey(conn),
    socketId: conn.socketId,
    key: conn.key || null,
    tab: conn.tab || null,
    userId: conn.userId || null,
    nickname: sanitizeNickname(conn.nickname),
    isBot: false,
    away: false,
    left: false,
    awaySince: null,
  };
}

function seatOf(room, socketId) {
  return room?.players.find((p) => p.socketId === socketId && !p.away) || null;
}

function createRoom(conn, stake = 10, maxPlayers = 4, fillWithBots = false, isPublic = false) {
  if (rooms.size >= MAX_ROOMS) return null;
  const code = newCode();
  const host = humanSeat(conn);
  rooms.set(code, {
    code,
    host: host.id,
    players: [host],
    game: null,
    stake,
    maxPlayers: Math.min(Math.max(maxPlayers, 2), 4),
    fillWithBots,
    isPublic,
    ranked: false,
    tvOff: isPublic,
    readyForNext: new Set(),
    lastResult: null,
    createdAt: Date.now(),
    openedFrom: conn.ip || null,
  });
  socketToRoom.set(conn.socketId, code);
  return code;
}

function roomsOpenedFrom(ip) {
  return [...rooms.values()].filter((room) => room.openedFrom === ip).length;
}

function joinRoom(code, conn) {
  const room = rooms.get(code);
  if (!room || room.ranked) return { error: NO_ROOM };
  if (room.game) return { error: 'Game already in progress' };
  if (seatOf(room, conn.socketId)) return { error: 'Already in room' };

  const humans = room.players.filter((p) => !p.isBot).length;
  if (room.players.length >= room.maxPlayers || humans >= room.maxPlayers) return { error: 'Room is full' };

  room.players.push(humanSeat(conn));
  socketToRoom.set(conn.socketId, code);

  const humanCount = humans + 1;
  const shouldStart = humanCount >= room.maxPlayers || (room.fillWithBots && humanCount >= 2);
  if (!shouldStart) return { room, waiting: true };

  if (room.fillWithBots) fillRoomWithBots(room);
  return startGame(room);
}

function startManually(socketId, bots = false) {
  const room = getRoomBySocket(socketId);
  if (!room) return { error: NO_ROOM };
  if (room.host !== seatOf(room, socketId)?.id) return { error: 'Only the host can start the game' };
  if (room.game) return { error: 'Game already in progress' };

  if (room.fillWithBots || bots || room.players.length < 2) fillRoomWithBots(room);

  return startGame(room);
}

function fillRoomWithBots(room) {
  const usedNames = room.players.map((p) => p.nickname);
  while (room.players.length < room.maxPlayers) {
    const botName = pickBotName(usedNames);
    usedNames.push(botName);
    room.players.push({ id: createBotId(), socketId: null, nickname: botName, isBot: true, away: false });
  }
}

function startGame(room) {
  room.game = createGame(room.players.map((p) => p.id), room.stake, room.startingBalances);
  return { room, dealResult: dealCards(room) };
}

function dealCards(room) {
  room.openingHand = room.game.firstHand;
  return dealHand(room.game);
}

function redealHand(room) {
  room.readyForNext.clear();
  room.game.firstHand = room.openingHand ?? room.game.require3S;
  return dealCards(room);
}

function getRoomBySocket(socketId) {
  const code = socketToRoom.get(socketId);
  return code ? rooms.get(code) || null : null;
}

function getNicknames(room) {
  return Object.fromEntries(room.players.map((p) => [p.id, p.nickname]));
}

function getBotFlags(room) {
  return Object.fromEntries(room.players.map((p) => [p.id, p.isBot]));
}

function getAway(room) {
  return room.players.filter((p) => p.away).map((p) => p.id);
}

function isAutoPlayed(room, playerId) {
  return room.players.some((p) => p.id === playerId && (p.isBot || p.away || p.idle));
}

function activeHumans(room) {
  return room.players.filter((p) => !p.isBot && !p.away);
}

const graceMs = (room) => (room.paused ? PAUSED_GRACE_MS : REJOIN_GRACE_MS);

function canReturn(seat, room) {
  return seat.away && !seat.left && Date.now() - seat.awaySince < graceMs(room);
}

function deleteRoom(room) {
  for (const p of room.players) if (p.socketId) socketToRoom.delete(p.socketId);
  rooms.delete(room.code);
}

function dropPlayer(room, playerId) {
  const seat = room.players.find((p) => p.id === playerId);
  if (seat?.socketId && socketToRoom.get(seat.socketId) === room.code) socketToRoom.delete(seat.socketId);
  room.players = room.players.filter((p) => p.id !== playerId);
  if (room.game) {
    room.game.players = room.game.players.filter((p) => p !== playerId);
    delete room.game.hands[playerId];
    delete room.game.balances[playerId];
    if (room.game.previousWinner === playerId) room.game.previousWinner = null;
  }
  room.readyForNext.delete(playerId);
}

function leaveSeat(socketId, { left }) {
  const room = getRoomBySocket(socketId);
  const seat = seatOf(room, socketId);
  socketToRoom.delete(socketId);
  if (!seat) return null;

  const handLive = room.game && !room.game.handOver;
  const goesOn = room.game && !room.ranked && activeHumans(room).length > 1;
  const keep = handLive || !left || goesOn;
  if (keep) {
    seat.away = true;
    seat.left = left;
    seat.awaySince = Date.now();
  } else {
    dropPlayer(room, seat.id);
  }

  const someoneCanReturn = room.players.some((p) => canReturn(p, room));
  if (activeHumans(room).length === 0 && !someoneCanReturn && (!handLive || room.paused)) {
    deleteRoom(room);
    return { room, seat, away: keep, closed: true };
  }
  const waitForHost = !room.game && keep;
  if (room.host === seat.id && !waitForHost && activeHumans(room).length > 0) room.host = activeHumans(room)[0].id;
  return { room, seat, away: keep, closed: false };
}

function rejoinSeat(socketId, { userId, key, tab, returning }, code = null, onlyThere = false) {
  const isFull = (room) => room.game || room.players.length >= room.maxPlayers;
  const isTab = (p) => Boolean(tab) && p.tab === tab;
  const takeOver = (p, room) => isTab(p) || (room.code === code && (returning || isFull(room)) && samePerson(p, { userId, key }));
  const free = (p, room) => (p.away ? room.game || canReturn(p, room) : takeOver(p, room));
  const someoneElse = (p, room) => (room.ranked || p.userId) && userId && p.userId !== userId;
  const open = [...rooms.values()].filter((room) => !onlyThere || room.code === code).flatMap((room) => room.players
    .filter((p) => !p.isBot && (!p.left || (onlyThere && room.game && !room.ranked)) && !someoneElse(p, room) && free(p, room) && ((userId && p.userId === userId) || (key && p.key === key)))
    .map((seat) => ({ room, seat })));
  const there = open.filter(({ room }) => room.code === code);
  const choices = there.length > 0 ? there : open;
  const found = choices.find(({ seat }) => isTab(seat)) || choices.find(({ seat }) => seat.away) || choices[0];
  if (!found) return null;
  const replaced = found.seat.away ? null : found.seat.socketId;
  if (replaced) socketToRoom.delete(replaced);
  Object.assign(found.seat, { socketId, tab: tab || found.seat.tab, away: false, left: false, awaySince: null });
  socketToRoom.set(socketId, found.room.code);
  return { ...found, replaced };
}

function giveSeat(room, id, conn) {
  const seat = room.players.find((p) => p.id === id);
  const userId = conn.userId || seat.userId;
  Object.assign(seat, { socketId: conn.socketId, key: conn.key || null, tab: conn.tab || null, userId, owner: ownerKey({ ...conn, userId }), away: false, left: false, awaySince: null });
  socketToRoom.set(conn.socketId, room.code);
  return { room, seat, replaced: null };
}

function packRoom(room) {
  const { code, host, players, game, stake, maxPlayers, fillWithBots, isPublic, ranked, readyForNext, lastResult, createdAt, moves, handId, openingHand, deck, cloth, paused, tvOff } = room;
  return {
    code, host, players, stake, maxPlayers, fillWithBots, isPublic, ranked, lastResult, createdAt, moves, handId, openingHand, deck, cloth, tvOff,
    paused: paused?.until ? null : paused,
    readyForNext: [...readyForNext],
    game: game && { ...game, passed: [...(game.passed || [])] },
  };
}

function unpackRoom(saved) {
  const { game } = saved;
  if (game && !saved.players.every((p) => Array.isArray(game.hands[p.id]) && Number.isFinite(game.balances[p.id]))) {
    throw new Error(`Saved table ${saved.code} is damaged`);
  }
  const now = Date.now();
  const room = {
    ...saved,
    code: isTaken(saved.code) ? newCode() : saved.code,
    tvOff: saved.tvOff ?? (saved.isPublic || saved.ranked),
    players: saved.players.map((p) => ({
      ...p,
      socketId: null,
      away: !p.isBot,
      awaySince: p.isBot ? null : p.awaySince ?? now,
    })),
    readyForNext: new Set(saved.readyForNext),
    game: saved.game && { ...saved.game, passed: new Set(saved.game.passed) },
  };
  rooms.set(room.code, room);
  return room;
}

function everyoneBack(room) {
  return !room.players.some((p) => !p.isBot && canReturn(p, room));
}

function dropAwayPlayers(room) {
  if (room.game && (!room.game.handOver || (!room.ranked && activeHumans(room).length > 0))) return [];
  const gone = room.players.filter((p) => p.away && !canReturn(p, room)).map((p) => p.id);
  for (const id of gone) dropPlayer(room, id);
  return gone;
}

function closeIfAbandoned(room) {
  if (!rooms.has(room.code)) return true;
  dropAwayPlayers(room);
  if (!room.players.some((p) => p.id === room.host)) room.host = activeHumans(room)[0]?.id ?? room.players[0]?.id;
  if (activeHumans(room).length > 0 || room.players.some((p) => canReturn(p, room))) return false;
  if (room.game && !room.game.handOver && !room.paused) return false;
  deleteRoom(room);
  return true;
}

function checkAndRemoveBrokePlayers(room) {
  const needed = minBalance(room.stake);
  const kicked = room.players
    .filter((p) => room.game.balances[p.id] < needed)
    .map((p) => ({ id: p.id, socketId: p.socketId, nickname: p.nickname, isBot: p.isBot, balance: room.game.balances[p.id] }));
  for (const k of kicked) dropPlayer(room, k.id);
  return kicked;
}

function buyBackIn(room) {
  const { balances } = room.game;
  const broke = room.players.map((p) => p.id).filter((id) => balances[id] <= 0);
  for (const id of broke) balances[id] = PRACTICE_CHIPS;
  return broke;
}

function requestNewHand(socketId) {
  const room = getRoomBySocket(socketId);
  const seat = seatOf(room, socketId);
  if (!seat || !room.game || !room.game.handOver) return null;

  seat.idle = false;
  seat.timeouts = 0;
  room.readyForNext.add(seat.id);
  const waitingOn = activeHumans(room).filter((p) => !p.idle && !room.readyForNext.has(p.id));
  if (waitingOn.length > 0) return { room, waiting: true };
  return startNextHand(room);
}

function forceNextHand(room) {
  if (!rooms.has(room.code) || !room.game || !room.game.handOver || room.readyForNext.size === 0) return null;
  const idled = [];
  for (const p of activeHumans(room)) {
    if (p.idle || room.readyForNext.has(p.id)) continue;
    p.idle = true;
    idled.push(p.id);
  }
  return { ...startNextHand(room), idled };
}

function startNextHand(room) {
  room.readyForNext.clear();
  dropAwayPlayers(room);
  const kicked = room.ranked ? checkAndRemoveBrokePlayers(room) : [];
  if (room.players.length < 2 || activeHumans(room).length === 0) {
    return { room, type: 'game-over', kicked };
  }
  room.lastResult = null;
  const boughtIn = room.ranked ? [] : buyBackIn(room);
  return { room, deal: dealCards(room), kicked, boughtIn };
}

const matchQueues = new Map();

function drainMatchmaking() {
  const socketIds = [...matchQueues.values()].flat().map((p) => p.socketId);
  matchQueues.clear();
  return socketIds;
}

const networkOf = (entry) => entry.ip || entry.socketId;

function pickTable(queue, size) {
  const picked = [];
  const networks = new Set();
  for (const entry of queue) {
    if (networks.has(networkOf(entry))) continue;
    networks.add(networkOf(entry));
    picked.push(entry);
    if (picked.length === size) return picked;
  }
  return null;
}

function joinMatchmaking(conn, stake, maxPlayers = 4, balance = 0) {
  const queueKey = `${stake}-${maxPlayers}`;
  if (!matchQueues.has(queueKey)) matchQueues.set(queueKey, []);
  const queue = matchQueues.get(queueKey);
  const waiting = () => ({ queued: true, position: new Set(queue.map(networkOf)).size, needed: maxPlayers });

  if (queue.some((p) => p.socketId === conn.socketId)) return waiting();

  queue.push({ ...conn, balance });
  const entries = pickTable(queue, maxPlayers);
  if (!entries) return waiting();

  for (const entry of entries) queue.splice(queue.indexOf(entry), 1);
  if (queue.length === 0) matchQueues.delete(queueKey);
  const code = newCode();
  const players = entries.map(humanSeat);
  const room = {
    code,
    host: players[0].id,
    players,
    game: null,
    stake,
    maxPlayers,
    fillWithBots: false,
    isPublic: false,
    ranked: true,
    tvOff: true,
    startingBalances: Object.fromEntries(players.map((p, i) => [p.id, entries[i].balance])),
    readyForNext: new Set(),
    lastResult: null,
    createdAt: Date.now(),
  };
  rooms.set(code, room);
  for (const p of players) socketToRoom.set(p.socketId, code);

  const result = startGame(room);
  return { matched: true, room, dealResult: result.dealResult };
}

function leaveMatchmaking(socketId) {
  for (const [queueKey, queue] of matchQueues) {
    const idx = queue.findIndex((p) => p.socketId === socketId);
    if (idx !== -1) {
      queue.splice(idx, 1);
      if (queue.length === 0) matchQueues.delete(queueKey);
      return true;
    }
  }
  return false;
}

function listOpenRooms() {
  const humansIn = (room) => room.players.filter((p) => !p.isBot);
  const open = [...rooms.values()].filter((room) => room.isPublic && !room.game && humansIn(room).length < room.maxPlayers);
  return pickListed(open).map((room) => {
    const humans = humansIn(room);
    const host = room.players.find((p) => p.id === room.host);
    return {
      code: room.code,
      host: host ? host.nickname : humans[0]?.nickname,
      stake: room.stake,
      players: humans.length,
      maxPlayers: room.maxPlayers,
      fillWithBots: room.fillWithBots,
    };
  });
}

function roomsHostedBy(conn) {
  const owner = ownerKey(conn);
  return [...rooms.values()].filter((room) => {
    const host = room.players.find((p) => p.id === room.host);
    return !room.ranked && host && (!host.away || !room.game) && host.owner === owner;
  });
}

function closeRoom(code) {
  const room = rooms.get(code);
  if (!room) return null;
  deleteRoom(room);
  return room;
}

function liveSnapshot() {
  const roomList = [...rooms.values()].map((room) => {
    const game = room.game;
    const live = game && !game.handOver;
    return {
      code: room.code,
      ranked: room.ranked,
      isPublic: room.isPublic,
      stake: room.stake,
      maxPlayers: room.maxPlayers,
      status: !game ? 'waiting' : room.paused ? 'paused' : live ? 'playing' : 'between',
      createdAt: room.createdAt,
      players: room.players.map((p) => ({
        nickname: p.nickname,
        userId: p.userId || null,
        isBot: p.isBot,
        away: p.away,
        cards: live ? game.hands[p.id]?.length ?? null : null,
        balance: game ? game.balances[p.id] ?? null : null,
      })),
    };
  });
  const queues = [...matchQueues].map(([key, queue]) => {
    const [stake, maxPlayers] = key.split('-').map(Number);
    return { stake, maxPlayers, players: queue.map((p) => ({ nickname: p.nickname, userId: p.userId || null })) };
  });
  return { rooms: roomList, queues };
}

const ALREADY_PLAYING = 'You are already in a Quick Match in another tab.';
const STILL_FINISHING = 'The Quick Match you left is still finishing. Try again when that hand ends.';

function busyReason(userId) {
  for (const queue of matchQueues.values()) {
    if (queue.some((p) => p.userId === userId)) return ALREADY_PLAYING;
  }
  for (const room of rooms.values()) {
    if (!room.ranked || !room.game) continue;
    const seat = room.players.find((p) => p.userId === userId);
    if (!seat) continue;
    if (!seat.left) return ALREADY_PLAYING;
    if (!room.game.handOver) return STILL_FINISHING;
  }
  return null;
}

export {
  rooms, avoidCodes, createRoom, joinRoom, startManually, redealHand, activeHumans, graceMs,
  getRoomBySocket, seatOf, getNicknames, getBotFlags, getAway, isAutoPlayed,
  packRoom, unpackRoom, everyoneBack,
  leaveSeat, rejoinSeat, giveSeat, dropAwayPlayers, closeIfAbandoned, requestNewHand, forceNextHand,
  joinMatchmaking, leaveMatchmaking, drainMatchmaking,
  listOpenRooms, busyReason, closeRoom, liveSnapshot, STILL_FINISHING, roomsHostedBy, roomsOpenedFrom,
};
