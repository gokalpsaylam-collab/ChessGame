# Phone layout (Unity edition)

Status: **built**. On phones every screen has an upright (portrait) form with the same theme as the regular
one: the stone and cloth panels, gold plates, banners, colours and fonts are unchanged; only the placement
differs. Tablets and desktops keep the regular landscape form.

## Which form is used

`Boot.DetectCompact()` decides once at start and again on every `Relayout()`:

- Settings → **Phone layout**: *On* forces the upright form, *Off* forces the regular one, *Auto* (default)
  decides by device.
- *Auto* only applies on iOS and Android:
  - iOS: `SystemInfo.deviceModel` – iPhone and iPod use the upright form, iPad does not (`Screen.dpi` is not
    reliable enough for this on iOS);
  - Android: the short side of the screen under 600 dp (short side under 1300 px when `Screen.dpi` is 0).

`Boot.ApplyOrientation()` then locks phones to **portrait** and lets tablets rotate between the two landscapes.
The editor script `Chess Civilizations/Apply Mobile Player Settings` (`Editor/MobileSetup.cs`) allows portrait
and both landscapes in the Player settings; the runtime lock picks the right ones. Projects set up before the
upright form are fixed automatically when the editor loads.

A phone that starts lying sideways is given up to 1.5 s to turn upright before the first screen is built
(`Boot.Start`). Whenever the upright canvas height changes later (`Boot.Fit`: rotation, safe area), the current
screen is built again for the new height, once no dialog is open. The match is the exception: rebuilding
would reset the game.

## The upright canvas

- Width **600 units** (`Boot.PortraitW`); the height follows the safe area (at least 1000 units,
  `Boot.PortraitMinH`). On a 393 pt wide iPhone 1 unit ≈ 0.655 pt.
- `Boot.Canvas` returns this size while the current screen is built in the upright form
  (`ScreenBase.Compact`, `Boot.ScreenCompact`). A screen that does not support it (`SupportsCompact = false`)
  keeps the 1920 × 1080 canvas, scaled.
- On a window wider than 600 × scale the canvas is a centred column.
- Sizes (`L` in `App/Compact.cs`):

| Rule | Units | On an iPhone |
|---|---|---|
| touch target `L.Touch` | 72 | ≈ 47 pt |
| body text `L.Body` | 24 | ≈ 15.7 pt |
| small text `L.Small` | 20 | ≈ 13 pt |
| smallest text `L.Min` | 18 | ≈ 11.8 pt |

## Shared chrome (`Win` in `App/Window.cs`)

`Win.Build` builds the upright window when `Boot.ScreenCompact` is set:

- an app bar 76 tall: crown and brand on the left, "‹ MENU" on the right;
- the window head (kicker + title at 38), 128 tall, with the old side slot (`Aside`) as a strip at its foot;
- the body: usually one vertical scroll (`Win.BodyScroll` … `Win.EndScroll`);
- the stone foot, 168 tall, with the gold line and gem: status lines (`Win.Status`) and one row of plates
  (`Win.Actions` → `Win.PlateRow`, all plates equally wide; the status lines are centred over them).

Helpers for the body: `Win.PSection` (gold spaced caption with a hairline), `Win.Para` (wrapped paragraph that
returns the y below it), `Win.PlateRow`.

Dialogs have their own upright form (`PDialog` in `App/Dialogs.Upright.cs`): 576 wide, not scaled down, one
column of text built from the top (`Kicker`, `Title`, `Text`) and rows of 72-tall plates (`Row`); `Finish`
sets the height to the content. Upright forms exist for the confirmation, resume-game, promotion, match
result, online result (with rematch), lesson / puzzle complete, draw offer and game analysis windows. A
dialog without one (`OpenModal` alone) is scaled to fit the canvas. Toasts run the full width at 22 units.

No text in the upright files is set below `L.Min`; a one-line label that does not fit its box is shrunk by
`TextFit` (to 62 % at most).

## Screen by screen

| Screen | File | Upright form |
|---|---|---|
| Main menu | `Menu.Upright.cs`, `Menu.Bottom.cs` | top bar (pawn mark, PLAY / RANKED tabs, avatar, name, civilization), the two cloth banners with the leaderboards (an eye mark; a tap opens that board across the full width with larger type, a tap anywhere closes it), then, free on the painting over a light shade: the five modes without a ground or a frame (a tap chooses, PLAY starts; Ranked: MMR, wins, losses, win rate), the gold PLAY plate with the chosen mode under its name, Profile / Shop / Settings / Sound as four equal plates, and the friends plate from edge to edge down to the end of the screen: the own status in a recess (Online / Busy / Offline), Friends, how many are online. Android quits with the Back button |
| Friends | `Social.cs` (`FriendsScreen.Sheet`) | a sheet over the main menu: the own status in three segments, requests (Decline / Accept under the player), friends by Online / Offline with Invite or Watch, the requests sent (Take back), the own code, Ranking (the sportsmanship board) and Add friend |
| Shop | `ShopScreen.cs` (both forms) | the pack (four banners, price, what it does), what the player has, the four civilizations in two columns, Back and Buy / Apply in the foot |
| Match | `GameScreen.Compact.cs` | top bar, opponent strip, board 576 wide, own strip, status well with a "Moves" peek (opens the move sheet), material bar, tool plates (Undo / Redo / Hint / Flip; online Resign / Draw / Say / Flip; watching Leave / Flip), hint bar and review bar over them |
| Match setup | `Setup.Upright.cs` | face-off line, your civilization and the opponent as the same four tiles in a row, side, AI tier and level 1–8, clock, Begin battle in the foot |
| Sign-in (first launch) | `WelcomeScreen.cs` | the menu painting with the game's name and a TR / EN switch, a stone dock with Apple, Google and guest plates, terms and privacy links |
| Onboarding | `Setup.Upright.cs` | name, civilization banners, avatars, preview, where the profile is kept, Back (guest), Create profile |
| Profile | `Profile.Upright.cs`, `Profile.Parts.cs` | four tabs in one line that stay in place over the scroll. **Profile**: the player card (picture in its frame, name beside it; a frame that is still closed can be tried on it), level and rank, then the road of ranks: frames and titles as two headings with what is worn; a tap opens the six cards of one (three a line, each with what opens it) and closes the other. **Statistics**: record with its dial, rating, points, match history (two lines a game). **Collection**: stage, civilization, army and shop, then board / hall / pieces / menu theme as four headings with what is chosen; a tap opens one line of tiles under its heading and closes the others. **Achievements**: six families, then one medal a line. Your army opens from the collection. The foot is one low row (Cancel · Save) except on Profile |
| Settings | `SettingsScreen.cs` | the bar names the screen, no head; trays cut into the stone (`Win.Panel`) for sound (switch in its caption, effects and music volume, background music ‹ track ›, piece sounds), play, language and phone layout (with a note on what *Off* does), then the small links. Everything fits one screen: the rows share the height there is (46–64) and the explanations stay on the desktop |
| Lessons | `Lessons.Upright.cs` | Lessons / Puzzles plates, the daily puzzle card, one card per lesson or puzzle |
| Lobby | `Lobby.Upright.cs` | connection line, time-control plates, rating, create / join / watch sections, the room seats and invite code |
| Account | `Account.Upright.cs` | three tab plates, sign up / sign in, account facts, password / contact / delete steps, game archive with replay (the board shrinks so its five equal step plates stay above the foot), report, blocked players |

## Checks on real devices

- a small Android phone (360 dp wide), an iPhone with a Dynamic Island, an iPad (stays landscape);
- touch targets, text size, the notch and the home bar, the back button, keyboard over input fields.

Development aid: Settings → Phone layout → On forces the upright form in the Editor Game view
(use a portrait Game view size such as 1080 × 2340).

## Player frames, speech bubbles and results

- **Player frame** (`PlayerFrame.cs`): `Round` draws a portrait in an engraved metal ring (`Art/Ui/frame-ring`, a grey
  ring tinted by the frame's colour) with a band in the civilization's colour; `Plate` is the gold-edged plate of the
  match strips and the profile card. In a match `LightFrames` lights the frame of the side to move.
- **Speech bubble** (`PlayerFrame.Bubble`, `GameScreen.ShowBubble`): a quick phrase grows out of the sender's portrait,
  its tail pointing at it, over the name lines; it stays for 4 s. The clock and the rank stay in view. On the desktop it
  hangs under the portrait on the cloth.
- **Result windows** (`GameScreen.ResultHead`, phone and desktop, local and online): the winner's name and the king of the
  winner's civilization (whatever set is on the board) take the place of Victory / Defeat; a draw shows both kings.
  The cross, "See the board" and the back button close them. The tools of the finished match are then Prev / Next / Result /
  (Say) / Flip (`GameScreen.RefreshDoneTools`): they step through the game without the review bar, and Result opens the
  window again. A rematch asked for meanwhile is told in a toast with the way back to it.
- **Match tools**: the icon over a one-word name, equal plates (`ToolPlate`); the draw plate reads Draw, Offered or Accept.
- **Ranked record**: the rating on the middle axis, wins, losses and win rate in three equal columns under it.
- Low screens (16:9): the player strips go down to 62 units, so they no longer slide under the status well.
