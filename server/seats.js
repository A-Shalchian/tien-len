export const ELSEWHERE = 'You opened this table in another place.';

export const samePerson = (seat, { userId, key }) => (seat.userId ? seat.userId === userId : Boolean(key) && seat.key === key);

const otherAccount = (seat, { userId }) => Boolean(seat.userId && userId && seat.userId !== userId);

export function ownSeat(room, visitor, sameTable = false, afterLeaving = false) {
  const open = room.seats.filter((s) => !s.isBot && (!s.left || (afterLeaving && room.match)));
  const mine = open.filter((s) => samePerson(s, visitor));
  const isFull = Boolean(room.match) || room.seats.length >= room.size;
  return open.find((s) => visitor.tab && s.tab === visitor.tab && !otherAccount(s, visitor))
    || mine.find((s) => !s.socketId)
    || (sameTable && (isFull || visitor.returning) ? mine[0] : undefined);
}
