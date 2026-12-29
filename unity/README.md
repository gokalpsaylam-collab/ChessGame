# Chess Civilizations – Unity edition

The web game rewritten for Unity (C#, uGUI). Everything the web game does offline is here:
play vs the computer, a local match on one device (optional clock), the six lessons, a custom
position (FEN or PGN), the collection (board, hall and pieces chosen separately, three starter
piece sets), the five menu themes, game points, levels, the 54 achievements and the English /
Turkish interface. Online play (Play a Friend, Ranked with MMR) uses the web game's server, and
every game against the computer (and its hints and the game analysis) uses Kale, the game's own
engine, on every platform including iOS.

## Open it

1. Install **Unity 6** (6000.0 LTS or newer) with Unity Hub.
2. Unity Hub → **Add** → **Add project from disk** → choose `unity/ChessCivilizations`.
   If Hub offers a different Editor version, any Unity 6 version works.
3. On the first open Unity imports the art (about a minute). The setup script then creates
   `Assets/Scenes/Main.unity` with a **Boot** object and adds it to the build settings.
4. Press **Play**. (Menu *Chess Civilizations → Create or Repair Main Scene* recreates the scene.)

Build for Windows/macOS/Linux from *File → Build Profiles*.

## iOS and Android

The project is prepared for both stores. Phones are held upright: every screen has a portrait form in the same
theme ([PHONE-LAYOUT.md](PHONE-LAYOUT.md)); tablets keep the regular landscape one.

Already in the project:

- **Safe area and every aspect ratio.** `Boot.Fit()` scales the 1920 × 1080 design box to fit
  `Screen.safeArea` (notch, Dynamic Island, home bar, punch-hole). The box is centred, with extra room above and
  below on 4:3 iPads and at the sides on wide phones. Backgrounds, the menu bars and window shades extend past the
  safe area to the screen edges (`Ui.Bleed`). A rotation or resize is picked up every frame, with no rebuild.
- **Texture memory.** The art importer gives Android and iOS **ASTC 6×6** (about 1/9 of the uncompressed size).
  It is 2048 for the full-screen halls and match backdrops and 1024 for everything else. All of it is
  about 36 MB on a phone, so it stays loaded; only the system's low-memory signal releases it (`Boot`, `Theme.ClearCache`).
- **Screens open without a hitch.** While the first screen stands, `Theme.Preload` reads the pictures the other screens use
  (`Resources/art-preload.txt`; add a new screen's pictures there, `tests/unit/artPreload.test.ts` checks the names) and
  `Sfx.Warm` makes the pack's sounds on another thread. A choice that repaints a screen keeps every list where it was
  (`Win.KeepPlace`, called by the scroll helpers); opening another screen starts at its top (`Win.ForgetScrolls`).
- **Battery.** On phones and tablets the game runs at 60 fps while something moves (a touch, a move, a piece
  sliding) and drops to 30 fps when idle. The screen stays on during a match only.
- **Player Settings** (`Assets/Scripts/Editor/MobileSetup.cs`). These are applied on the first open and from
  *Chess Civilizations → Apply Mobile Player Settings*:
  - product name;
  - bundle id `com.chesscivilizations.game`, which you must **change it to your own** in `MobileSetup.BundleId`;
  - portrait and both landscapes allowed (the game locks phones to portrait and tablets to landscape at run time), status bar hidden;
  - IL2CPP, ARM64 only;
  - Android min API 24 and target API 36 (Google Play's minimum since August 2026), internet permission;
  - iOS 15+ (App Store Connect requires it from April 2027);
  - the app icon `Assets/Branding/app-icon.png` (1024 × 1024, the gold pawn).
- **Command-line iOS export** (`Assets/Scripts/Editor/BuildIOS.cs`). `ChessCiv.EditorTools.BuildIOS.Export` creates the
  scene if needed, applies the mobile Player Settings, sets version 1.0 and writes the Xcode project to the
  folder given by `-customBuildPath`. The private iOS build repository runs it in GitHub Actions (game-ci, Unity
  6000.0.40f1) before archiving, signing and uploading to TestFlight on a Mac runner.
- **Command-line Android bundle** (`Assets/Scripts/Editor/BuildAndroid.cs`). `ChessCiv.EditorTools.BuildAndroid.Bundle`
  does the same for Google Play: the adaptive icon (`Assets/Branding/android-icon-*.png`), an AAB, and two manifest
  entries: the Back key keeps working on Android 16 and `chesscivilizations://signin` returns from the sign-in page.
  The workflow `android.yml` in the same private repository runs it; the owner signs the bundle.
- **Navigation buttons.** Android brings them back with the keyboard and leaves them over the game's bottom buttons;
  `App/SystemBars.cs` hides them again.
- **Platform rules.** On iOS there is no Exit button (Apple's guidelines). On Android the system Back key on the
  main menu asks to quit. `Assets/Plugins/iOS/PrivacyInfo.xcprivacy` declares no tracking, the data an online account
  keeps (e-mail from Google or Apple, user id, games; app functionality only) and the UserDefaults reason CA92.1 (PlayerPrefs
  holds the save). Settings and the account screen link the privacy policy, the terms and the support page (`Core/Legal.cs`: set
  `SiteUrl` to the public web address; until then the online server's address is used).

Still needed on your side:

- **iOS:**
  - a Mac with Xcode;
  - an Apple Developer account (signing team in *Player Settings → iOS*);
  - build the Xcode project from Unity, then archive and upload from Xcode.
- **Android:**
  - a Google Play Console account and the upload key; sign the workflow's AAB with it (`docs/android.md`);
  - for builds on your own computer, the Android Build Support module (SDK, NDK and JDK) in Unity Hub.
- **Both:**
  - store screenshots and store texts; the privacy policy URL is `https://<your site>/legal/gizlilik.html`
    (fill in the `[…]` fields of `public/legal/*.html` first);
  - a test on real devices (small phone, notch phone, iPad).
- The editor scripts (`ProjectSetup.cs`, `MobileSetup.cs`) were written against the Unity 6 API but could not be
  compiled outside Unity here. If Unity reports an error in one of them on first open, fix that line, or set the
  same values by hand in Player Settings.

## What is inside

| Folder | Content |
|---|---|
| `Assets/Scripts/Core` | Engine-independent C#: rules (`ChessBoard`), AI (`ChessAI`), synthesized sound packs (`SoundSynth`), catalog and profile (`Catalog`), game points and levels (`Balance`), achievements (`Achievements`, `ProgressEngine`), lessons (`Lessons`), puzzles (`Puzzles`, `PuzzleData`), opening names (`Openings`, `OpeningData`), game analysis (`Analysis`), looks and menu themes (`Looks`), FEN/PGN start positions (`PositionInput`), interface language (`Lang`, `Strings`), online client and protocol (`NetClient`, `Online`, `Json`), accounts and game archive (`Accounts`), UCI engine bridge (`UciEngine`) |
| `Assets/Scripts/App` | Unity layer: `Boot` (camera, canvas, screens, match mode), `BoardView`, `GameScreen` (every mode, online in `GameScreen.Online`, upright phone form in `GameScreen.Compact`; the other screens' upright forms in `*.Upright.cs`), `Online` (lobby), `AccountScreen` (account, game archive, blocks), `Compact` (phone layout parts), `Motion` (hall dolly, focus ring, showcase motion), `LessonsScreen` (Lessons / Puzzles tabs), the analysis window in `AnalysisWindow` (opened from `GameScreen.Analysis` and the archive replay), menus, profile, settings, `Ui` and `Window` helpers, `Services` (save data, sound), `Music` (menu music) |
| `Assets/Scripts/Editor` | Imports art as sprites (ASTC on mobile), creates the scene, applies the mobile Player Settings |
| `Assets/Resources/Art` | Pieces (four civilization sets and three starter sets, each with busts and minis), boards, halls and menu-theme paintings, banners, emblems, avatars (PNG/JPG converted from the web assets) |
| `Assets/Resources/Fonts` | Spectral Regular, Medium, SemiBold – the one typeface of the game, full Turkish + English letters (SIL Open Font License, see `Assets/Licenses`) |

All UI is built from code at runtime, so there are no prefabs to wire up.

### Opening film

`App/Intro.cs` plays `Assets/StreamingAssets/intro.mp4` (the same 720p film as the web game) once per launch over
the whole window with a `VideoPlayer` into a RenderTexture, sound at the effects volume. Two large
plates (under the film on an upright screen, else in its lower right corner) turn the sound off and on and skip it; **Skip**, Esc, Enter or
Space fade it out, as does the end of the film; a film that fails or has not started after 6 s closes at once.
Settings → Opening film turns it off. It needs the Video module (`com.unity.modules.video` in `Packages/manifest.json`).

### First launch (`App/WelcomeScreen.cs`)

A player without a profile meets the sign-in screen right after the film: **Continue with Apple**, **Continue with
Google** or **Continue as a guest** (`Boot.FirstScreen`; players with a profile never see it, a guest who resets the
profile does). A guest and a new account go on to the profile form, whose foot says where the profile is kept; an account
that already has a profile gets it back (`CloudSync.LoadFirst`) and lands on the main menu. The guest plate does not wait
for the server, so the game also starts offline. Nothing blank is ever sent to an account: until the profile is made
`CloudSync` stays silent, and a player who closed the game in between goes on from there (`NetClient.CheckSession`).
The provider plates, the provider's page and the polling are shared with the account screen (`App/SignInFlow.cs`).

### Shop (`App/ShopScreen.cs`, `App/Iap.cs`)
One pack: the civilization change (consumable `com.chesscivilizations.game.civchange`, $2.99). The player picks the new
civilization, `Iap.Buy` opens Apple's sheet, the signed transaction goes to the game server (`/api/shop/redeem`) and the
change is applied (`/api/shop/use`, `CloudSync.TakeCivilization`). A transaction is finished at Apple only after the server
recorded it, so an interrupted purchase comes back at the next start. The native side is our own StoreKit 2 plugin
(`Plugins/iOS/CCStore.swift`), not Unity IAP: that package reports to Unity and links the advertising identifier, which the
game's privacy policy rules out. Outside iOS nothing can be bought; an unused change on the account can still be applied.

### Background music and the sound switch

`App/Music.cs` plays the background music (`Core/Catalog.cs` `MenuMusic`, files in `Assets/Resources/Music`):
- nine shared tracks: Amber, Deep Lake, Sleepy Valley and Stone Arch (made for the game, seamless loops, `.ogg`) and
  Lanternlight, Silent Atlas, Silk Road, Jade Garden and Marble Hall (supplied by the project owner, `.mp3`);
- two tracks per civilization (supplied by the project owner, `.mp3`), heard only by that civilization's players and
  opened at player levels 6 and 12 (`Balance.CivMusicLevels`): Turks – Drum of the Sky, Winds of Orkhon; Romans –
  The Gilded Kithara, Bronze at Dawn; Egyptians – Lotus on the Nile, Echoes of Hathor; Japanese – Rain on the Koto,
  The Phoenix Court. The picker shows the player's civilization's two with a lock and their level until they open;
  the match result names a track a level-up opened. A pick of another civilization (after a change of civilization)
  plays the default track and comes back with its civilization (`MenuMusic.Resolve`).

The chosen track loops through the whole game, softer during a match (`Music.InMatch`); a new pick crossfades. The match
menu's "Turn the music off / on" is for matches only (`Settings.matchMusic`). It stays silent while the opening film plays,
and starts again by itself after a call or a change of headphones stopped it. An iPhone's silent switch mutes it like every
other sound of the game.
`Editor/ProjectSetup.cs` `MusicImporter` imports the files as streamed Vorbis (quality 0.6, 44.1 kHz).

Settings → Audio: **Sound** (on/off), effects and music volume, **Background music** (‹ track ›). The same on/off switch is
the Sound plate of the main menu, the last of its four equal plates (Profile · Shop · Settings · Sound). Off silences music, effects, check calls and the film's sound
(`Settings.EffectsVolume`); the choice is saved.

### Rules and AI

- Full rules: castling, en passant, promotion, check, checkmate, stalemate, insufficient
  material, fivefold repetition and the 75-move rule end the game; threefold repetition and the
  50-move rule can be claimed. Moves are shown in SAN; PGN can be copied.
- Eight computer levels under the three tiers (Easy 1–2, Normal 3–5, Hard 6–8; `Core/AiLevels.cs`): levels 1–5
  add a shrinking random spread to the move scores, 6–8 play their best move and search deeper and longer
  (up to 1.6 s). The computer's
  move shows two seconds after the player's (0.3 s when its own clock is under 30 s).
- **Kale, the game's own engine, for every game against the computer** (Single and Training, the hint and the
  game analysis). `Core/Kale.cs` is a line-for-line port of the web game's `src/ai/kale.ts` (0x88 board,
  iterative deepening with PVS, transposition table, null move, LMR, quiescence, tapered evaluation) using
  integer maths only, so both play exactly the same moves for the same position, level and seed;
  `tests/fixtures/kale-bench.json` holds the shared numbers and both test suites check them.
  `Kale.Levels` is the level table (depth / time cap / noise: level 1 depth 1 with wide noise … level 6
  depth 6 without noise, level 7 depth 9 / 1 s, level 8 full depth / 1.6 s); the hint is full strength for
  0.7 s. `Core/ChessAI.cs` adapts it to the board types. The search runs on a worker thread (`Task.Run`);
  on WebGL, which has no threads, it runs in the frame capped at 0.3 s, and the analysis scores one position
  per frame. No engine files, plugins or native libraries are needed on any platform, and there is no
  third-party licence to honour.

### Tests outside Unity

The `Core` folder is also built by `unity/CoreTests` with .NET 8:

```
cd unity/CoreTests && dotnet run -c Release
```

It runs perft on five standard positions (move generation is exact), special moves, SAN,
draw rules, mate-in-one and hanging-queen checks for the AI, a 60-ply AI game, the hint
sentences, refused-move reasons, the match screen's test scenarios, the match record's history review and undo / redo
(also one move at a time on one device), the sound rules, game points and levels, lesson rewards (once per lesson,
repeated results ignored), achievements, unlock levels, looks and menu themes, FEN / PGN start positions, the
migration of old XP saves, and the Turkish texts (placeholders, case endings in the hint and refusal sentences).

It also replays every puzzle (and refuses a wrong move), checks the opening names (transpositions included)
and the analysis maths (Scholar's mate: 3… Nf6 is a blunder, the mate is the best move).

It checks dead positions (a locked pawn wall is dead, also with a bishop shut in behind it; a gap, a capture, a free
pawn, a reachable pawn or a piece that can get at one is not; the walk gives the web engine's answers)
and who can still mate after a flag fall.

It checks the name filter (flagged, allowed and staff names, the same cases as the web), the quick-phrase ids
against `src/online/phrases.ts`, and the leaderboard's own place (`me`). With `CC_TEST_SERVER=http://127.0.0.1:<port>` it also plays the
friends and stars against a real server (request, accept, presence, invitation, busy and hidden status, stars).

The lessons, puzzles, openings and the name filter's word list are generated from the web game's TypeScript by
`npx tsx scripts/gen-unity-data.ts` (run from the repository root after changing them).

It also checks the online protocol helpers (invite codes, watch codes, request ids, state replay, ranked events,
a spectator's view and a player's watch block) and Kale (perft, hash keys, evaluation, search and level
choices against the web game's bench, mate finding, time limit, cancelling). With a running server it plays a friend game (with a third client watching it: read only,
the players' count, closing it sends the spectator away) and a ranked game against it:

```
DATABASE_URL=postgres://… PORT=4192 APP_ORIGINS=app://chess-civilizations npx tsx tests/e2e/server.mts
CC_TEST_SERVER=http://127.0.0.1:4192 dotnet run -c Release
```

`tests/e2e/server.mts` is the real server with a stand-in for Google's and Apple's token endpoints: the test plays
the provider's page itself (a code that carries the identity). It signs one player in with Google (after a cancelled
try) and one with Apple, plays a ranked game, and checks the game archive (list, moves, PGN), report + block,
unblock, the data export, the account's cloud save, a second device signing in with the same Google account and
"sign out everywhere", and the first launch (sign in before a profile exists, with a new and a known account). Last, one
account on every device: Apple with the same address, connecting the second sign-in, joining two accounts, and an open
device hearing of new progress (it waits 35 s first: the server allows an address ten new guests a minute).

### Account (`App/AccountScreen.cs`, `Core/Accounts.cs`)

Opened from Profile → "Account & games", or from the lobby when a guest tries a ranked game. It is the web's
account window. "Continue with Apple" and "Continue with Google" stay visible on both layouts. Unavailable methods are disabled with a reason and a retry action
(`/api/auth/providers`). The button opens the provider's page: on iPhone and iPad in Apple's own sheet over the game (`App/SignInSheet.cs`,
`Plugins/iOS/CCAuth.swift`: `ASWebAuthenticationSession`; App Review does not like players sent out to Safari), elsewhere in the system browser (`Application.OpenURL`); the
screen asks the server every 2 s (`NetClient.PollSignIn`) until the player is back, at once when the sign-in page's
`chesscivilizations://signin` link brings the app forward (`Application.deepLinkActivated`; the iOS URL scheme is set
by `MobileSetup`). A new identity makes this guest the account (its progress goes up); a known one moves the device to
that account. There is no password of the game's own. Signed in, the window shows how the account signs in, its
e-mail address (Apple's forwarding one, with a note, when the player hides theirs) and since when; sign out (here or everywhere), delete the account (after a question) and save
the data export (to `Application.persistentDataPath/chess-civilizations-data.json`). A finished online game's result window has "Report or block": it opens that game in the archive on its
report step (`AccountScreen.ReportMatch`). A player the operator banned (`npm run admin -- ban`) sees "Online play is
closed for this player" in the lobby; `NetClient.Banned` stops the reconnect loop.
The account's progress follows it (`App/CloudSync.cs`, `Core/CloudSave.cs`): points, achievements, lessons, solved
puzzles, looks and history go to the server as the same JSON document the web game uses
(`tests/fixtures/cloud-save.v1.json`; CoreTests round-trips it). Signing in loads the account's progress and puts
the device's guest progress aside; signing out brings it back. Every change is sent 3 s later and the server's
joined result is taken over. The MMR is the server's own.
The Games tab lists your archived online games (kept 365 days, only you and your opponent can see them) and
replays one on a board (first / previous / next / last, arrow keys, Home / End), analyses it (the same game analysis
as after a match; a key moment steps the replay there and marks the better move), copies its PGN and lets you block
or report the opponent. The Blocked tab lists blocked players. The session token is kept like the guest token and
sent as a bearer token; the server's rules are in [docs/online.md](../docs/online.md).

## Modes

- **Play vs Computer** – both civilizations, side, difficulty with its level (1–8) and an optional clock
  (5+0 or 10+5; the computer's thinking runs on its own clock). Level and clock are remembered. Game points by
  result and tier (win 10 / 20 / 35, draw 4 / 8 / 14, loss 1 / 2 / 3, +5 for a checkmate win); a game needs at
  least 5 of the player's moves.
- **Unfinished game** – a game vs the computer, a custom position or a local match is kept after every move
  (and when the app goes to the background); the next start offers Continue / Let it go. Moves, clocks and the
  reward id come back; time away is not charged. A finished game is let go.
- **Local Match** – two people on one device. The profile's side earns the rewards (win 6, draw 4, loss 2,
  at least 10 of its moves); the other side is the guest. Optional clock 5+0 or 10+5 (runs from the first
  move; a flag fall loses unless the other side cannot mate). Undo and Redo step one move, only without a clock.
  No hint.
- **Lessons** – twelve tasks on real positions (short and long castling, en passant, promotion, back-rank
  mate, knight fork, escaping check, the stalemate trap, pin, skewer, smothered mate, underpromotion). Only the
  learner moves; a legal move that is not the answer is refused, counted and the lesson's hint is shown. The
  first completion of each lesson gives 20 game points.
- **Puzzles** – the second tab of the Lessons window: the web game's 44 engine-checked positions (mate in 1,
  2 and 3, win material). A wrong move is refused; the other side answers by itself after 0.6 s; on the last
  move of a mate puzzle any mate counts. A hint costs the clean solve. No game points, but six achievements (first puzzle, solver, clean solves,
  mate in 3, puzzle of the day, daily streak); solved and clean puzzles are kept in PlayerPrefs
  (`chess-civilizations.puzzles.v1`). The **puzzle of the day** sits on top of the Puzzles tab: the same puzzle
  for everyone on a calendar day (`Puzzles.Daily`), counted once a day, with a streak of days in a row.
- **Opening name** – a game from the standard start shows the opening's ECO code and name under the title
  (the web game's list of about 160 openings, found by position, so transpositions get the same name).
- **Game analysis** – "Analyse the game" in the result window (local and online) and in the archived-game replay
  (`App/AnalysisWindow.cs`, shared by both): every position is scored by
  Kale at full strength (0.25 s per position, on a worker thread); accuracy and inaccuracy / mistake /
  blunder counts per side, a winning-chances graph and the key moments with the better move. A moment opens its
  position on the board with the better move marked. Same formulas as the web (Lichess winning chances and
  accuracy).
- **Custom Position** – paste a FEN or a PGN (empty = standard start) and play it against the computer;
  no rewards. PGN moves are replayed, so the move list, undo and repetition work from the loaded game.
- **Play a Friend** – a private room on the web game's server: create one (time control, colour) and share
  the invite code, or join with a code. Both press Ready; the match, clocks, draw offers, resignation,
  claims and a rematch run on the server. **Ranked** (its own tab in the menu) is the rated queue: pick a
  time control, the server pairs players and rates the result (MMR, peak); the ranked reward and the
  ranked achievements count only from the server's record.
- **Quick messages** (online) – the speech-bubble button (top bar; in the phone tool row) opens eight fixed
  phrases (Hello!, Good luck!, Nice move!, Thanks!, Oops!, Let me think…, Well played!, Rematch?). Only the
  phrase id is sent (`match.say`), never text; the server passes it to the opponent alone, at most one per
  3 s per player. It shows for 4 s in a speech bubble that comes out of the sender's portrait, in each game's own
  language. Settings → Opponent messages hides the opponent's.
- **Server processes** (online) – the server may run as several processes behind a load balancer (see
  `docs/online.md` → "Birden fazla süreç"). The app needs nothing for it: it reconnects to whichever process answers
  and gets its game back, as after any dropped connection.
- **Fair play** (online) – each move tells the server how long the player thought on this device (`elapsedMs`),
  so network lag is given back (at most 1 s a move, 10 s a game, and never more than the round trip the server
  measures with WebSocket pings, which `ClientWebSocket` answers by itself: nothing to do in Unity). A dead position ends at once as a draw: with every
  pawn locked, Kale walks every position the pieces can reach without a pawn move or a capture and finds no mate
  (`ChessBoard.IsDeadPosition`, `Kale.MateReach`; a flag fall walks further). When the
  opponent's last connection drops, a bar over the board (in the side column on a phone) counts down and, after
  45 s, offers Claim the win / Call it a draw (`match.claimAbandon`).
- **Spectators** (online) – the match menu copies the 10-letter watch code ("Copy watch code") and opens or
  closes the game to spectators; an eye with a count ("3") by the top-bar buttons (at the end of the phone tool
  row) shows how many watch. A friend types the code (or the whole `#watch=` link) under Play a Friend →
  Watch a game: the board is read only, white at the bottom, a "Watching · live, 3 s behind" line on top,
  Leave / Flip / History / Menu tools, the winner's name at the end and no rewards. A rematch takes the spectator
  along; when a player closes the game, the spectator is sent back to the menu.
- **Leaderboards** – your own place under the ten ("Your place: 33 of 40 · 1097 MMR") when you are not among
  them, or how to get onto a board you are not on yet (from the server's `me` standing).
- **Name filter** – the profile name goes through the web game's word list (`Core/NameFilter.cs`, list
  generated into `Core/NameFilterData.cs`): Turkish and English swear words, slurs and sexual words, also
  written with look-alike digits, stretched letters or dots between the letters, and staff names (Admin,
  Moderator, Yönetici…). The server applies the same list and shows a flagged name as "Guest".
- **Server address.** Always the game's own server, `https://chesscivilization.com` (`Settings.DefaultServer`); it is not a setting, and `Store.Load` replaces any address an older save holds. The web game, the Android/iOS web apps and the desktop game use the same server, so an account carries rating, achievements and progress across all of them. `Assets/link.xml` keeps HttpClient and ClientWebSocket from being stripped by IL2CPP. The server must allow the app's
  origin: start it with `APP_ORIGINS=app://chess-civilizations` (the app sends that `Origin`, a bearer token
  and the `cc.v1` WebSocket subprotocol). A WebGL build can use it only when served from an allowed origin.
  Telemetry and logs carry no session token or invite secret.

## Progress and collection

- One level for the whole profile from all game points (level L needs 25·(L−1)·L points). Titles and frames
  open together in six steps (`Balance.RankTiers`): levels 1 and 10, then a highest ranked MMR of 1200, 1400, 1600 and
  1800. The two finest frames (Conqueror's Laurel, Sovereign's Crown) are also worn in the menu, in the match and on the
  friends list; each civilization keeps its own chosen title and frame. Old saves: their XP becomes game
  points at half value (once), the old board and civilization hall move to the look, a shared hall becomes the
  menu theme with the same painting.
- 54 achievements (Lessons and puzzles, Vs computer, Vs players, skills, game points, civilization collection) with tiers and
  achievement points, shown in the profile's ACHIEVEMENTS tab. The ranked ones are shown as "Online only".
- Collection: board, hall and pieces are chosen separately. Classic board and hall and the
  Ivory & Ebony pieces are open from the start, Cut Stone at level 3, Palace Seal at level 5. A civilization's
  own boards, halls and piece set are shown only while playing it. They open with the highest ranked MMR
  (1060 / 1120 / 1200), as in the web game.
- Menu themes: five paintings (Endless Observatory from the start, then levels 5, 10, 15, 20) behind the main
  menu, with a soft copy behind the other screens. The chosen hall (when not classic) is the backdrop of the match.
- Language: English or Turkish in Settings (the web game's wording; texts are keyed by their English).

## Differences from the web game

- Account: the data export is saved to a file in the app's data folder instead of downloaded. On phones the account window has its own upright form.
- Check calls are spoken as on the web: the army that gives check calls "Check!" in its own language (Ottoman
  "Şah!", Japanese "王手！", Roman "Scacco!", Arabic "كش ملك!") with the platform's voice for that language
  (`App/Speech.cs`: Android TextToSpeech, iOS AVSpeechSynthesizer in `Plugins/iOS/CCSpeech.mm`, the browser's
  speechSynthesis in `Plugins/WebGL/CCSpeech.jslib`, `say` on macOS, System.Speech on Windows, espeak on Linux),
  and only when such a voice exists. A caption in the civilization's colours shows the word over the board
  (with its reading where the script's font is missing). Off with the Battle cries setting.
- The throne hall behind the menu has the web hall's celestial effects (`App/HallFx.cs`, in the painting's
  1672 × 941 coordinates): stars, the moon halo and beam, the king's glow and turning rings, sparks, the
  waterfall, flickering fires, the floor sheen and two fog layers that follow the pointer, over the slow camera
  dolly (`App/Motion.cs`). All of it stops with Animations off and behind other screens.
- Keyboard: arrows move a square cursor on the board and Enter / Space picks and moves (Esc drops the
  picked piece); Tab / Shift+Tab move between controls with a gold focus ring.
- The same engine (Kale) as the web game on every platform, iOS included (see Rules and AI).
- Main menu (`App/MenuDesk.cs`), the web menu at 1920 × 1080: a 64-unit top bar (pawn mark, Play / Ranked tabs,
  exit, and the nameplate: avatar, name and the civilization (chosen once, with the profile, and changed only by the shop's pack; an account keeps it through a reset, a guest chooses again; the name of an account stays too and is nobody else's, `CloudSync.NameFixed`, `TakeName`; nothing opens there),
  a gold cornice, and two leaderboards on worn cloth banners hanging straight from it
  (Ranked by MMR on crimson, 2.6–31.6 % of the width; Achievement by points on blue, 68.4–97.4 %; no side pennants).
  The cloth (`Resources/Art/Ui/banner-cloth-*.png`, rendered from the web's `banner-cloth-*.svg`) is see-through,
  faded and frayed with a swallow tail, and sways slowly from its top edge (`ClothSway`). Each board is a Hall of
  Champions (`App/MenuHall.cs`, the web's `src/ui/hallOfChampions.ts`): the first three on a podium ("Kürsü") of gold
  (laurel, crown, slow rays), silver and bronze medallions with the player's avatar or the civilization's symbol on
  its colours, each with name / flag + civilization / score on one baseline and a gold thread under the three;
  places 4–10 on one even grid (rank · portrait · name · flag · score, ranked games under the score) with gold
  threads between them; your own place lit by a soft gold glow with a YOU tag on both boards; the podium rises, the
  places slide in, sparks drift up and the cloth sways unless animations are off. The boards come from the web server
  (`GET /api/leaderboard`, refreshed every 20 s; the achievement points are reported first with `POST /api/progress`
  when signed in) and show a note while loading, when unreachable or empty.
  The bottom menu is one design on every device (`App/Menu.Bottom.cs`, the web's `src/menu-dock.css`): it stands free on
  the painting over a light shade, at most 1240 units wide: the five modes without a ground or a frame (a tap selects, a
  double tap starts; on the Ranked tab MMR, wins, losses and win rate), PLAY / Find Match as the only gold plate with what it
  starts under its name, Profile · Shop · Settings · Sound as four equal plates (two on each side of PLAY; on phones in a
  row under it) and the friends plate, from edge to edge down to the end of the screen (own status in a recess, Friends, how
  many are online). On phones the menu uses the upright form ([PHONE-LAYOUT.md](PHONE-LAYOUT.md)): the two leaderboard banners side by
  side over the same bottom menu, and the player's civilization in the top bar.
  Friends (`App/Social.cs`): the own status is Online, Busy (friends see it, but cannot invite) or Offline; it is
  set on the friends bar or in the friend list, which is a sheet over the menu on phones and a window elsewhere.
  A request is answered with Decline / Accept in the list, on the player's card and in the result window (`SocialUi.FriendRow`,
  which follows what happens while the window is open); requests the player sent are listed and can be taken back; the card
  also blocks. News about friends on the menu and in the shop carries a Show button (`Boot.Toast` with an action).
  In a WebGL build the exit button shows a notice to close the tab; on iOS it is hidden. The match screen's title
  carries the crown.
- Wording as on the web: Lessons, Vs computer, Vs players, Ranked and MMR (no "Single", "Tutorial" or "Rating").
- Disabled gold plates turn into dark plates with muted ivory text (`GoldPlateState`), so they stay readable;
  the selected square has a gold ring with a dark outline as well as its tint.
- Onboarding is one step, as on the web: a name, the civilization (four banners, Turkish preselected; the avatars and the preview follow it) and a portrait. The civilization stays with the profile: the profile and the match setup show the other three locked (`Win.Locked`); the opponent's stays free.
- Text (`App/TextFit.cs`): every label made by `Ui.Label` is fitted once laid out. A one-line label gets a box at least
  one Spectral line (1.52 em) tall, never wraps and shrinks (down to 62 %) only when it is wider than its box; spaced
  capitals (`Ui.Spaced` / `Ui.Track`: thin and hair spaces, 0.15 em for labels, 0.075 em for titles of 26 pt and more,
  as the web's letter-spacing) never break between their letters and close up when even the smallest size is too wide.
- Every menu uses the same window design as the web game (`App/Window.cs`: app bar, framed
  window, stone/gold plates, foot bar). The Player Profile window shows the active civilization's
  banner, name and tag in its head and has the PROFILE / STATISTICS / COLLECTION / ACHIEVEMENTS toggle (YOUR ARMY opens from the collection); the
  username is edited under the avatar. The portrait and the name carry small gold pencil buttons;
  clicking the portrait opens the avatar picker under it. The tabs are drawn in
  `App/Profile.Parts.cs` for the desktop and the phone alike. PROFILE is the road of ranks: a line that shows how
  far the player is over two headings, the frames and the titles (Recruit, Novice, Tactician, Sentinel, Regent,
  Sovereign); a press opens the six cards of one and closes the other. A closed frame can be tried on the own picture. STATISTICS shows the record, the rating with its next reward, the points
  and the match history. COLLECTION has the stage (match or main menu) beside four rows of tiles, all on one screen; a
  closed tile is only shown on the stage. ACHIEVEMENTS has a tab for each family and medals of iron, bronze and gold.
  Notices use the game's serif on dark leather in a thin gold frame. YOUR ARMY
  shows the civilization's six pieces in the Ivory or Obsidian set; the cards rise in one after another and a
  selected piece is lifted for study.
- Match screen: each banner is the civilization's own long banner (`Civ/<civ>/banner-plain`, drawn as
  a 9-slice so the rod, the V point and the fringe keep their shape): the civilization's symbol in its
  own colours (`Civ/<civ>/symbol`), the opponent's painted portrait in its laurel oval (`Civ/<civ>/portrait-man`)
  and on the player's banner the player's own avatar (or the civilization's emblem when playing another
  civilization) masked into the oval under the laurel ring `Ui/portrait-ring`, the name in capitals, civilization and side, a large rank
  insignia and a seal in the V. The title carries the crown; Redo shows only while there is a move to bring back. Text colours follow the banner (navy on Japan's ivory cloth; Rome's
  laurel and insignia are tinted silver). The civilization's small flag (`banner-cloth`) hangs on its
  own rod outside it, clear of the long rod's ends. The cloaks, dock and metal follow the host (the profile's
  player): `Ui/match-backdrop-navy` (Japan), `-charcoal` (Rome), `-crimson` (Turkish), `-teal` (Egypt), each the
  smoky hall with the two worn warrior cloak pieces cut from the approved reference and dyed for the host; teal dock
  for Egypt, charcoal and silver for Rome. The web game's 1672 × 941 reference grid is not ported: the Unity
  match screen keeps its own 1920 × 1080 layout. Each civilization has one board cut from the same reference (Crimson Velvet,
  Navy & Ivory, Marble & Silver, Nile Teal) plus the shared Stone & Walnut. A dock below holds Move
  history (and the status), Captured and Undo / Redo / Hint / Flip. Restart, Copy PGN and Main menu are
  in the menu at the top right.
  - Clicking a move in the history shows the position after it. While reviewing, the player
    cannot move and Undo / Redo / Hint are off. A strip above the board steps back and forward
    (‹ ›) and has "Return to match" (Esc does the same). The AI's reply can still arrive while
    reviewing: it is added to the record, and the board shows it after the player returns. Reviewing never changes the record
    (`Core/MoveTimeline.cs`).
  - Hint keeps the AI's suggestion and its arrow marks on the board. A strip above the board adds one sentence
    on what the move achieves, read from the real position (`Core/HintExplainer.cs`, on a copy):
    a check, a capture, or a new attack on an enemy piece (in that order), e.g. after 1. e4 Nf6
    the suggestion e4–e5 reads "The pawn advances to e5 and attacks the knight on f6." Other moves show only
    the suggested move. Any change of the shown position (a move, Undo, Redo, review) clears it.
  - A refused move leaves the board as it was and shows a short reason in the same strip for three seconds
    (`Core/IllegalMoveExplainer.cs`). The king's safety comes first: a pinned piece ("If you move this bishop,
    your king is left exposed."), a check left unanswered, or the king stepping into check. Then castling
    (rights lost, pieces between, castling out of, through or into check, king dropped on its rook). Anything else
    reads "The knight cannot move to b3."
  - Drag and two clicks both send one move request. Each square press resets the drag flag, so the
    first click after a drag is no longer lost. A legal drop stays on its square, with no jump back.
  - Redo plays back what Undo removed, in the same order: the player's move, then the AI's
    recorded reply (no new search). If the player plays a different move, the undone moves are
    dropped and Redo turns off. The AI's rank follows its difficulty (Tactician, Regent, Sovereign).
  The match uses the look's board and piece set for both sides (civilizations are identity: banners and names);
  the classic board is drawn (maple and walnut squares in a dark-wood frame).
  The art is rebuilt with `scripts/build-boards.py`, `build-match-art.py`, `build-match-banners.py`
  and `build-match-cloaks.py` (on top of the base from `build-match-backdrop.mjs`).
- Text uses Unity's built-in UI Text with the game's fonts (no TextMeshPro setup step needed).
