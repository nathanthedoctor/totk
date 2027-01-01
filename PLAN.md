# TotK Bingo: plan

Status, 2026-12-22: everything in the build order is done and live.

## The game in one paragraph

Pick a username and land in the lobby. Start a new game or join an open one. The host picks the
rules, everyone gathers in the game's waiting room, and the host starts it. A 5x5 board of random
challenges appears and the clock runs. Mark challenges as you complete them and watch opponents'
progress live. Games are saved, so you can stop and resume another day. Meet the win condition,
press Confirm, and the board celebrates.

## Stack

| Part | Choice | Why |
|---|---|---|
| Frontend | React + TypeScript + Vite | Full control of layout and animation, which Streamlit lacks |
| Hosting | Cloudflare Pages (free) | Static files, so there is no server to fall asleep |
| Data | Supabase Postgres (free) | Games, marks and challenges persist |
| Live updates | Supabase Realtime | Opponents' marks appear without a refresh |
| Game rules | Postgres functions | The server decides who won and checks the admin password |

**Why not Render?** It would work, but a free Render web service sleeps after 15 idle minutes and
takes about a minute to wake. This app needs no server of its own, so we can skip that entirely.

**Supabase free-tier catches**
- A project pauses after about a week of low activity. The data is kept. A small scheduled job
  that queries the database every few days should prevent it; otherwise unpause in the dashboard.
- Two active free projects maximum. Nate's account has one (Deep Cut), so this takes the second.

## Screens

1. **Sign in**: email and password, or a passkey. New players then pick a username. You stay signed
   in on each device until you sign out.
2. **Lobby**: New game, Your games (resume), Open games (join), Rules, Challenges.
3. **New game**: deck (Standard or Combat), win mode, and the modes below.
4. **Waiting room**: rules for this game, who has joined, each player's colour and symbol, a link to
   share, and Start (host only).
5. **Board**: the game itself.
6. **Rules**: how to play and what each mode means.
7. **Settings**: change username or password, manage passkeys. The email is fixed and private.
8. **Challenges**: anyone can browse. Changes need the password and a second person.
9. **History**: finished games, and removing them.

## Win modes

- **One line**: 5 in a row (row, column or diagonal)
- **Three lines**: any 3 different lines; lines may share squares
- **Full board**: all 25 squares
- **Most squares**: always with Lockout; the first player who can't be overtaken

## Decks and board generation

Source: the old app in `~/Downloads/totk-main` (`challenges.json`, `combat_challenges.json`).

| Deck | Standalone | In variation groups | Total | Groups |
|---|---|---|---|---|
| Standard | 41 | 24 | 65 | 12 |
| Combat | 41 | 26 | 67 | 11 |

A variation group holds versions of one task (4, 8 or 12 shrines), so a board never gets two.

**Board generation (decided).** The old app puts one challenge from EVERY group on every board, so 12 of 25
Standard squares always cover the same topics (11 of 25 in Combat). Instead, treat each group as
one candidate alongside the standalone challenges and draw 25 at random. Still never two from the
same group, but boards vary much more.

**Clean up on import**
- "Catch 10 different fres" is cut off: "Catch 10 different fresh fish"
- Fix "lighning" and make "no re-trys / no-retrys / no retrys" consistent
- Standard has both "Clear monster camp naked" and "Clear an enemy camp naked": keep one
- Combat's "Defeat the hands", "Flurry rush the hands" and the skull knight group can all land on
  one board: group them, or leave as is?

The add-challenge form asks for text, deck, and optionally a variation group.

## Clock

One shared clock counts up. Any player can pause or resume, for everyone. While paused, squares
cannot be marked. Elapsed time is saved on the server, so closing the browser loses nothing.
If nobody opens the board for 2 hours, the game pauses itself as of when it was last open. It is
long on purpose: phones and laptops sleep while people are holding a controller.

## Showing progress on the board (decided)

Avoid a big red X: an X reads as "failed", and it hides the challenge text.

- **Your squares**: the whole tile fills with your colour and gets a large translucent stamp of
  your symbol. The text stays readable on top.
- **Opponents, same tile**: a small badge in the corner with their colour and symbol.
- **Opponents, overall**: a mini 5x5 board per opponent at the side (below the board on phones),
  with no count of squares: it's visual noise next to the board itself. Clicking one shows that board full size, in every mode.
- Every player has a colour AND a symbol, so it never depends on colour alone.
- Everyone sees themselves as the prominent one, on their own screen.

## Winning

1. Marking a square is on the honour system. Click again to undo.
2. When your marks meet the win condition, the Confirm button lights up.
3. Confirm asks the server to check the marks. The first valid confirm wins, even while paused.
4. On every screen: the winning line lights up square by square, the board flips to the winner's
   colour, then a results card shows the time and everyone's final board.

## Data

- `players`: username
- `challenges`: text, deck, variation group (optional), active or retired, who added it
- `games`: host, deck, win mode, elapsed time, running since, status (waiting / playing / paused / finished), winner
- `game_players`: colour, symbol
- `game_tiles`: board (0 when mirrored, otherwise the player's mark), position and a copy of the challenge text, so later edits never alter a live board
- `marks`: player, tile, time
- `penalty_cards`: each player's penalty challenge and penalty, secret until given
- `messages`: chat, deleted an hour after the game ends

The browser can read tables but writes only through Postgres functions.

**Admin password**: stored hashed in the database and checked there. It must never appear in the
frontend code or in this repo, because the repo is public.

## Build order

1. DONE: Database, challenge list, and the Challenges page with its password
2. DONE: Sign in, lobby, new game, waiting room, rules page
3. DONE: Board, marking, win detection (playable solo)
4. DONE: Live multiplayer, pause and resume
5. DONE: Win animation, visual polish, phone layout
6. DONE: Deploy, then a real test game with two players

## Assumptions (change any of these)

- Two players can both complete the same challenge, unless Lockout is on.
- 2 to 6 players per game. Nobody new joins after the start.
- The game ends at the first confirmed win.
- Open games are visible to anyone with the site; no private games at first.

## Decided (2026-12-22)

- Modes are checkboxes on the new game form: Lockout, Mirror and Penalties. No free squares (some early
  games had one, so the board can still show it).
- Penalties deals each player a card (`penalty_cards`): a challenge that is on nobody's board and a
  random penalty. No two players get the same ones, and Mirror does not change that. Only its owner can
  read a card until they do the challenge (it fills no square) and pick an opponent to get the penalty.
  Row level security enforces this, so it can't be peeked at. One card per player per game, so
  both sides can be punished. The clock keeps running, and it is on the honour system.
  The punished player presses "I completed it". There is no paying or forfeiting (changed 2027-01-01).
  The list is a tab on the Challenges page, edited the same way.
  A full-screen animation reveals it (`src/PenaltyShow.tsx`): gloom takes the punished player's mark,
  and everyone else sees the giver's mark strike it. Until they complete it, their mini board is red
  and says what the penalty is.
- When an opponent finishes a square or completes a penalty, a short notice at the top says so
  (`src/News.tsx`).
- Mirror gives everyone the same 25 challenges. Without it, each player gets their own draw.
- Ways to win: one line, three lines, full board, or most squares, which always has Lockout on.
- Lockout blocks a challenge, matched by its text, on every other board. When it leaves nobody able
  to reach the goal, the first player whose number of squares can't be beaten wins.
- One shared, pausable clock.
- Colour fill and stamp for you; corner badges plus mini boards for opponents.
- Boards draw 25 at random, never two from the same variation group.
- Supabase project "TotK Bingo" sits in its own free organization, separate from Deep Cut.
- Hosting on Cloudflare Pages.
- Look: see below.
- Real accounts, so that strangers who find the game could play it too. No email validation.
- Two decks, Standard and Combat. A Mixed deck (half of each) was dropped on 2026-12-31; games already
  made with it still work, so the database keeps supporting it.

- Changes to the challenge and penalty lists: one signed-in player with the password suggests, a
  different one approves (`list_changes`). A deck can't shrink below what a board needs.
- Anyone can give up. The last player left wins.
- The host can cancel an unfinished game, which deletes it for everyone. Only the host, so that someone
  who is losing can't wipe the game.
- Only finished solo games can be removed, from History. Finished games with 2 or more players never can.
  Giving up a solo game ends it with no winner, which moves it to History.
- A player can have 20 unfinished games at most. The lobby lists open games from the last 24 hours.

- Chat (`messages`): in the waiting room and on the board, for games with 2 or more players. Only the
  game's players can read it. It stays open for an hour after the game;
  a `pg_cron` job then deletes it.

## Live

- https://totk-bingo.pages.dev, on Cloudflare Pages. Publish with `npm run deploy`.
- Security headers are in `public/_headers`. A new outside service must be added there too.
- Never change `rp_id`: every passkey is tied to that address.
- Passkey settings must be set in the Supabase dashboard; `supabase config push` skips them.
- Phones: the same site, installable to the home screen (manifest and icons in `public/`).
- Reset emails only reach members of the Supabase project until a real email sender (SMTP) is set
  under Authentication > Emails in the dashboard.
- Winning animations (`src/celebrate.ts`): one line plays Recall, three lines and full board play
  Ascend, and about 1 game in 4 plays Fuse instead, chosen from the game's id so everyone sees the
  same one. The winning squares must stay visible at the end. Early versions are in `previews/`.

## Look and feel

Tears of the Kingdom mood with original artwork, minimal overall.

- **Lobby, waiting room, loading, win screen**: room for style (dark stone, green glow, glyphs).
- **Board during play**: quiet. Flat dark background, readable text, no decoration or idle motion.
  The only strong colours are the players' marks. Motion only when a square is marked or
  Confirm becomes available.
