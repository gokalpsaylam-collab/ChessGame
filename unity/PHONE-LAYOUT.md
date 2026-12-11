# Phone layout plan (Unity edition)

Status: **built** for the match (`App/GameScreen.Compact.cs`), the main menu, dialogs and notices
(`App/Compact.cs`, `Boot.Compact`). Win screens, match setup, lessons list, lobby and onboarding keep the
regular form, scaled to fit. Settings → Phone layout chooses Auto (safe area under 500 pt), On or Off.
The sections below are the plan the build follows.

## The problem in numbers

Every screen is designed on a 1920 × 1080 canvas. `Boot.Fit()` scales that box to fit the
safe area. On a phone held in landscape:

| Device (landscape) | Safe area (pt) | 1 canvas unit | 17-unit body text | 44-unit button | 760-unit board |
|---|---|---|---|---|---|
| iPhone 15 | ~734 × 393 | 0.36 pt | ~6 pt | ~16 pt | 276 pt |
| Small Android (360 dp tall) | ~690 × 360 | 0.33 dp | ~6 dp | ~15 dp | 253 dp |
| iPad 10th gen | 1180 × 820 | 0.61 pt | ~10 pt | ~27 pt | 467 pt |

Apple asks for touch targets of at least 44 × 44 pt and Android for 48 × 48 dp. Text should be
at least about 11 pt (15–17 pt is the iOS body size). On a phone, everything is roughly 2.5 to 3 times too small.

## Approach: one extra "compact" form, picked at runtime

1. **Detect it.** In `Boot.Fit()`, find the safe area's height in points:
   `heightPt = safeArea.height / (Screen.dpi / 160f)` on Android, and `/ (Screen.dpi / 163f)` on iOS.
   Fall back to the regular form when `Screen.dpi` is 0.
   - Below about **500 pt** tall → `Boot.Compact = true`.
   - On a change (fold or unfold, split screen), rebuild the current screen once.
2. **Use a second reference box.** Compact screens are designed on **1280 × 600** canvas units, not 1920 × 1080.
   - On an iPhone 15, 1 unit then ≈ 0.65 pt.
   - Design rules in compact canvas units:
     - minimum touch target **72 units** (≈ 47 pt);
     - body text **24 units** (≈ 15.5 pt);
     - small labels **20 units** (≈ 13 pt);
     - nothing under **18 units**.
3. **Keep one code path per screen.** Each `ScreenBase.Build` reads `Boot.Compact` and picks its
   layout constants from a small `Layout` record, for example `L.Board`, `L.Body`, `L.Touch` and `L.Gutter`.
   - Logic, dialogs and strings stay shared.
   - Only placement differs.
   - The existing `Win` window helpers get a compact variant: full-height sheet, no decorative frame, 72-unit header.

Landscape stays the only orientation. Every screen fits a wide, short box, and the board needs the height.
Portrait would mean a third layout for little gain. We can revisit it after the phone release.

## Screen by screen

### Match (`GameScreen`): the most important one
- The **board takes the full safe height** (600 units, about 390 pt) and sits left of centre.
  - Each square is then ≈ 49 pt, a good thumb target.
  - Coordinates go inside the squares (already supported by the classic board).
- **Right column** (the remaining ~620 units), stacked:
  - opponent strip (avatar, name, clock), 72 tall;
  - status line with check, turn, hint caption and illegal-move explanation, 2 lines at 22 units;
  - captured material plus the score difference, on one line;
  - **tool row**: Undo, Redo, Hint, Flip, Menu. These are icon buttons of 72 × 72 with no labels; the label shows on long-press as a toast;
  - own strip at the bottom.
- **Move history** becomes a bottom sheet that opens from a "Moves" button. It closes on a tap outside or a swipe down. Review mode keeps its prev/next arrows in the sheet header.
- **Banners** (civ cloths and flags) are hidden; the hall backdrop and a thin coloured edge on each strip stay. They cost 300+ units of width that the board needs.
- Result and rewards dialog: full-height sheet, with the buttons in a row at the bottom, 72 tall.
- Promotion picker: four 96-unit piece tiles over the board, as today but larger.
- Drag: lift the piece by 40 units above the finger, so the finger does not hide it. Show a target ring on the hovered square.

### Main menu (`MenuScreen`)
- The panoramic hall stays as the backdrop.
- The top bar shrinks to 72 tall: brand mark, player chip (avatar and level), settings icon.
- The **dock** becomes a single row of 4 large cards (Play, Lessons, Collection, Profile), each about 280 × 200 units with art, a title at 28 units and no subtitle.
- The showcase king figure and side texts are dropped.
- The leaderboards are dropped, as on the web below 1100 × 620.
- The civilization chip opens the four civilizations as one row of 72-tall tiles above it (a tap elsewhere closes it), instead of the desktop's drop-down list.

### Match setup (`MatchSetupScreen`)
- Two panes:
  - left: mode tabs (Single, Hotseat, Training) and the opponent list as a scrolling column of 96-tall rows;
  - right: VS stage (both portraits, side, time control) with a sticky **Start** button, 96 tall.
- Time controls become a horizontal chip row.

### Lessons (`LessonsScreen`)
- A list of lessons on the left (96-tall rows with a progress tick).
- The selected lesson's goal and Start button are on the right.
- In a lesson, the match layout above is used, with the instruction text in the status line.

### Profile, Appearance, Achievements, Settings (`Win` screens)
- Window chrome becomes a full-screen sheet with a 72-unit header (back arrow, title, tabs as chips).
- Grids reflow by width:
  - collection tiles about 200 units wide, 5 per row instead of 7–8;
  - achievements one per row with the icon at 72.
- Settings rows are 88 tall, with switches at least 72 wide.

### Onboarding (`OnboardingScreen`)
- One step per page instead of side-by-side panels.
- Big Next and Back buttons are pinned to the bottom corners.

### Dialogs and toasts
- `Boot.Confirm` gets a compact style: a centred card 720 wide with buttons 72 tall.
- Toasts sit at the top centre, at 22 units.

## Shared building blocks to add

- `Boot.Compact` plus `Layout` constants (regular and compact), and a rebuild on form change.
- A `Sheet` helper for bottom and full-height sheets with a scrim, close on tap outside, and swipe down to close.
- An `IconButton` with a hit area of at least 72 units even when the icon is drawn smaller. This is a transparent `Image` with `raycastTarget`.
- A long-press tooltip, because icon-only buttons need their names.
- Font sizes go through `L.Body`/`L.Small`/`L.Title`, not literals. That is a mechanical pass over every `Ui.Text(..., size)` call.

## Order of work

1. `Boot.Compact`, `Layout`, form-change rebuild, `IconButton`, `Sheet`.
2. Match screen (the core of the game), with the move-history sheet.
3. Menu and match setup.
4. `Win` screens (Profile, Appearance, Achievements, Settings) and lessons.
5. Onboarding, dialogs, toasts.
6. Device pass on real hardware:
   - a small Android phone (360 dp tall), an iPhone with a Dynamic Island, an iPad and a foldable;
   - checks: touch, text, notch and home bar, back button, rotation between both landscapes.

Test aids for development:
- the Unity Device Simulator, set to iPhone 15, a Pixel and a Galaxy Fold;
- a hidden debug toggle in Settings that forces `Compact` on desktop, so the layout can be checked in the Editor Game view.
