# Chess Civilizations – Unity edition

The web game rewritten for Unity (C#, uGUI). Same civilizations, pieces, boards, halls,
sound packs, profile and progression rules.

## Open it

1. Install **Unity 6** (6000.0 LTS or newer) with Unity Hub.
2. Unity Hub → **Add** → **Add project from disk** → choose `unity/ChessCivilizations`.
   If Hub offers a different Editor version, any Unity 6 version works.
3. On the first open Unity imports the art (about a minute). The setup script then creates
   `Assets/Scenes/Main.unity` with a **Boot** object and adds it to the build settings.
4. Press **Play**. (Menu *Chess Civilizations → Create or Repair Main Scene* recreates the scene.)

Build for Windows/macOS/Linux from *File → Build Profiles*.

## What is inside

| Folder | Content |
|---|---|
| `Assets/Scripts/Core` | Engine-independent C#: rules (`ChessBoard`), AI (`ChessAI`), synthesized sound packs (`SoundSynth`), catalog and profile/progression (`Catalog`) |
| `Assets/Scripts/App` | Unity layer: `Boot` (camera, canvas, screens), `BoardView`, `GameScreen`, menus, profile, settings, `Ui` helpers, `Services` (save data, sound) |
| `Assets/Scripts/Editor` | Imports art as sprites, creates the scene |
| `Assets/Resources/Art` | Pieces (48 + busts + minis), boards, halls, banners, emblems, avatars (PNG/JPG converted from the web assets) |
| `Assets/Resources/Fonts` | Spectral Regular, Medium, SemiBold – the one typeface of the game, full Turkish + English letters (SIL Open Font License, see `Assets/Licenses`) |

All UI is built from code at runtime, so there are no prefabs to wire up.

### Rules and AI

- Full rules: castling, en passant, promotion, check, checkmate, stalemate, insufficient
  material, fivefold repetition and the 75-move rule end the game; threefold repetition and the
  50-move rule can be claimed. Moves are shown in SAN; PGN can be copied.
- The web game used Stockfish (WebAssembly). Unity has no such build, so the Unity edition has
  its own engine: iterative-deepening alpha-beta with quiescence search and piece-square
  tables, on a worker thread. Easy picks among the better moves with some randomness, Normal
  searches about 0.7 s, Hard about 1.6 s. It is clearly weaker than Stockfish at Hard.

### Tests outside Unity

The `Core` folder is also built by `unity/CoreTests` with .NET 8:

```
cd unity/CoreTests && dotnet run -c Release
```

It runs perft on five standard positions (move generation is exact), special moves, SAN,
draw rules, mate-in-one and hanging-queen checks for the AI, a 60-ply AI game, the hint
sentences, refused-move reasons, the match screen's test scenarios, the match record's history review and undo / redo, and the sound, XP and profile rules.

## Differences from the web game

- Battle cries are shown as captions only (Unity has no built-in text-to-speech).
- No music track, no ambient hall animation, no keyboard play on the board yet.
- Main menu: the same panoramic layout as the web game: a thin top bar (pawn mark `Ui/pawn-mark`, the Play tab
  with its gold underline, the player's avatar and name, exit), the hall painting across the upper part, and a stone
  dock with a crown cap, the five mode cards (Play vs Computer selected), PLAY in the centre, Profile on the left and the
  civilization chip above Settings. Only Play vs Computer is in this build; the other four cards show a lock and
  "Coming soon". There is no Ranked tab, no keyboard focus ring and no narrow (phone) layout. In a WebGL build the exit
  button shows a notice to close the tab. The match screen's title carries the same pawn mark.
- Piece sets: the Unity build has the four civilization sets only; the web game's three starter sets (Ivory & Ebony,
  Cut Stone from level 3, Palace Seal from level 5) and the menu themes are not ported.
- Every menu uses the same window design as the web game (`App/Window.cs`: app bar, framed
  window, stone/gold plates, foot bar). The Player Profile window shows the active civilization's
  banner, name and tag in its head and has the PROFILE / APPEARANCE / YOUR ARMY toggle; the
  username is edited under the avatar. The portrait and the name carry small gold pencil buttons;
  clicking the portrait opens the avatar picker under it. APPEARANCE shows a live preview (hall +
  board + pieces) and the board list side by side, sharing one title line and the same top and
  bottom edges, with the halls in two rows (own, shared) under them. Notices use the game's serif
  on dark leather in a thin gold frame. PROFILE
  lists the profile frames (with a preview) and the six ranks (Recruit, Novice, Tactician,
  Sentinel, Regent, Sovereign) with their insignia; locked ones show a lock and level. YOUR ARMY
  shows the civilization's six pieces (the web game's animated showcase is not ported yet).
- Match screen: each banner is the civilization's own long banner (`Civ/<civ>/banner-plain`, drawn as
  a 9-slice so the rod, the V point and the fringe keep their shape): the civilization's symbol in its
  own colours (`Civ/<civ>/symbol`), the portrait in a laurel ring, name, civilization and side, rank
  insignia and a seal in the V. Text colours follow the banner (navy on Japan's ivory cloth; Rome's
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
  The art is rebuilt with `scripts/build-boards.py`, `build-match-art.py`, `build-match-banners.py`
  and `build-match-cloaks.py` (on top of the base from `build-match-backdrop.mjs`).
- Rank progress (XP, level, title, frame) is kept separately for each civilization: a level 20
  Roman starts Japan at level 1. Old saves give their XP to the civilization they were playing.
- Text uses Unity's built-in UI Text with the game's fonts (no TextMeshPro setup step needed).
