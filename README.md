# Tiến Lên

I made this for playing Tiến Lên with my girlfriend Vy and her workmate Thư (aka clemenfahhh). We play in person a lot, and keeping score with pen and paper got old, so I built a score tracker for whenever we play.

Then I added an online version, so they can play on my site instead of on Facebook. With chips, so there's some gambling, haha.

![Home page](screenshots/home.png)

![Online game against bots](screenshots/online-game.png)

<p>
  <img src="screenshots/score-tracker.png" width="300" alt="A score tracker session">
  <img src="screenshots/profile.png" width="300" alt="Profile with sessions grouped">
</p>

The screenshots use made-up players. The whole site switches between English, Vietnamese and Persian.

## Built with

![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?style=for-the-badge&logo=express&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?style=for-the-badge&logo=socketdotio&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Neon](https://img.shields.io/badge/Neon-00E599?style=for-the-badge&logo=neon&logoColor=black)
![Better Auth](https://img.shields.io/badge/Better_Auth-000000?style=for-the-badge&logo=betterauth&logoColor=white)
![Render](https://img.shields.io/badge/Render-000000?style=for-the-badge&logo=render&logoColor=white)

## How the game works

It uses a normal 52-card deck. 2 to 4 players get 13 cards each.

Cards go from 3 (lowest) up to A, then 2 (highest). When two cards have the same rank, the suit decides: ♠ < ♣ < ♦ < ♥.

Whoever has the 3♠ starts the first hand and has to play it. After that, the last winner starts. Each player beats what's on the table or passes. To beat a play you need the same kind of combo, but higher. Once you pass, you sit out until the round ends. When everyone else has passed, the last person who played starts a new round with anything they want.

Play goes on until only one player has cards left, so everyone gets a place: 1st, 2nd, 3rd and last.

| Combo | Example |
|---|---|
| Single | 7♦ |
| Pair | 9♠ 9♥ |
| Triple | Q♠ Q♦ Q♥ |
| Straight, 3 or more in a row, no 2s | 5♣ 6♦ 7♠ 8♥ |
| Four of a kind | 8♠ 8♣ 8♦ 8♥ |
| Pair straight, 3 or more pairs in a row, no 2s | 4♠ 4♥ 5♣ 5♦ 6♠ 6♥ |

A straight only beats a straight of the same length. Same for pair straights.

2s are the strongest cards, but you can chop them:

| To beat | Play |
|---|---|
| A single 2 | A pair straight of 3 pairs, or four of a kind |
| A pair of 2s | Four of a kind, or a pair straight of 4 pairs |
| Three 2s | A pair straight of 5 pairs |

Bigger chops beat smaller ones: 3 pairs, then four of a kind, then 4 pairs, then 5 pairs.

You win right away (tới trắng) if you're dealt all four 2s, or a dragon: one of every card from 3 to A.

Online hands are scored with the score tracker points below, and each point is worth the stake. Quick Match uses the chips on your account. Rooms you make yourself use practice chips: everyone starts with 1,000 and buys back in at 0. If you leave mid-hand, a bot finishes your hand. If you refresh or lose connection, you have a minute to jump back in.

Open `/tv` on a big screen and type the table code to watch. It works for Hokm, Pasur and 7 Khabis too. Hands stay hidden until the hand ends.

## Hokm

Open `/hokm` for a second game: Hokm, the Persian trump game, 1 vs 1 or 2 vs 2. Send friends the link, open the table to everyone, or play the bots. The cards are drawn in 3D with three.js.

- The first ace dealt makes that player hakem.
- Hakem gets 6 cards, names the hokm (trump) suit, then keeps 3. The other player also keeps 3 of 6.
- If either player's 6 cards are all 10 or lower, both hands are dealt again.
- Take turns at the deck. Take a card and the next one is thrown away, or throw it and take the next one.
- With 13 cards each, the first to 7 tricks wins the hand. If the other player gets 0, it is a kot, worth 2 points.
- Each move has 20 seconds. After that the game picks at random.
- Either player can ask to reset the hand. It is dealt again if both agree, and the score stays.
- Chaos mode: before every hand, each player picks 2 of 4 random modifiers. There are 10 in total.
- Either player can chat, change the card design for both, send emotes, or pause for as long as they like.
- `/tv` works here too, with the same table code.

2 vs 2:

- The cards pick the teams: the first ace is hakem, the next ace among the other 3 is the partner. Partners sit opposite. Bots take the free seats.
- Hakem gets 5 cards and names hokm, then everyone is dealt 13. There is no draw stage and no chaos mode.
- Hakem stays while their side wins. If not, the next player is hakem.
- A reset needs everyone at the table to agree.

## Pasur

Open `/pasur` for Pasur (also called Chahar Barg or Haft Khaj), the Persian game of making 11, for 2, 3 or 4 players. Full rules are at `/pasur/rules`.

- Everyone gets 4 cards and 4 go on the table. When hands are empty, 4 more are dealt.
- A card takes cards that add up to 11 with it. A king takes a king, a queen takes a queen, and a jack takes all but kings and queens.
- Clearing the table is a sur, worth 5 points. Not with a jack, and not in the last round. A sur takes away one from the other side first.
- Most clubs is 7, 10♦ is 3, 2♣ is 2, and each ace and jack is 1. First to 62 or 100 wins.
- 4 players are always 2 teams. The host picks a partner.
- Each move has 20 seconds. After that the game picks at random.

## 7 Khabis

Open `/khabis` for 7 Khabis (هفت خبیث), a Persian card game for 2 to 8 players, with friends or bots. Full rules are at `/khabis/rules`.

- Match the suit or the number of the top card. If nothing fits, take 1 card.
- Two cards with the same number can be played together, and both count.
- 7: the next player takes 2 cards or plays a 7 and passes it on. Every 7 adds 2 more.
- 2: pick a player who takes 1 card. 8: play again. 10: turn the direction. Ace: skip the next player. Jack: name the suit.
- With 1 card left, say "last card". If someone catches you first, you take 1.
- Cards left in your hand are points. The game ends at 100, and the lowest score wins.
- The table can change the end of the game, the cards at the start, the 2, the last 8 and the last card call.

## Daily solitaire

Open `/solitaire` to pick Klondike or FreeCell. Each has one deal a day, the same for everyone, that changes at midnight in Toronto. Rules are at `/solitaire/klondike/rules` and `/solitaire/freecell/rules`.

- The server solves every daily deal before it is used, so it can always be won.
- Signed in, the first win of the day goes on the leaderboard of that game. The server keeps the time and plays the moves again before it counts a win.
- Signed-in players can also play random deals. They never count, and some cannot be won.
- In Klondike the hidden cards stay on the server. The browser gets a card when it is turned over. Today's deal turns 1 card at a time, and random deals turn 1 or 3.

## Score tracker

Open `/scores` to start a session with 2 to 4 players. After each game, enter the finish order and any penalties. The page keeps running totals, wins and game history with undo. For Hokm (1 vs 1 or 2 vs 2), tap the side that won each hand and mark a kot. The page counts hands, kots and matches.

Default points for 3 players:

| Event | Points |
|---|---|
| 1st / 2nd / 3rd | +2 / +1 / 0 |
| Chopping a black 2 | chopper +1, chopped player -1 |
| Chopping a red 2 | chopper +2, chopped player -2 |
| Last place left holding a black 2 | last -1, player above them +1 |
| Last place left holding a red 2 | last -2, player above them +2 |
| Winning with 3♠ as the last card | winner +2 bonus |
| Cóng (never played a card) | -1 |
| Instant win | winner +3 |

Multiple 2s add up. You can change every point value when you create a session.

## Running it

```
npm install
npm run install:all
npm run dev
```

The client runs at http://localhost:5173 and the server on port 3001.

The server needs a `server/.env` file:

| Variable | What it is |
|---|---|
| `DATABASE_URL` | Neon Postgres connection string (pooled) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth client for sign-in |
| `BETTER_AUTH_SECRET` | Random string that signs login cookies |
| `BETTER_AUTH_URL` | Public URL of the site, `http://localhost:5173` locally |

The server creates its tables on startup.

## License

MIT. See [LICENSE](LICENSE).
