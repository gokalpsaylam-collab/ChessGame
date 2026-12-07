# Ranked menu concepts

`egypt.webp`, `japan.webp`, `rome.webp`, `turks.webp` are the design drafts for the main menu, kept
**unchanged** (byte-identical copies). Everything inside them – the player name, the numbers, the
buttons, the flags and pennants – is an example. The game never shows these files.

## How the live menu is built from them

The menu (`UIManager.menuScreen`) is one shared layout with separate layers:

| Layer | Source |
| --- | --- |
| Scene | `public/assets/civilizations/<civ>/menu-scene.webp` – a clean scene layer made from a copy of the draft by `clean_scenes.py`: the UI areas are cropped off, the example wall flag, the example pennant (Japan, Rome), the small pylon flags (Egypt) and the example selector box are painted out |
| Wall flag | the civilization's official `banner-cloth.webp`, in the `menu.flag` slot of the civ definition |
| Pennant | the civilization's official `banner.webp`, in the `menu.pennant` slot (with a plain pole down to the board) |
| Selector icon | the civilization's `emblem.webp` |
| Ranked crest | the civilization's `symbol.webp` |
| Panel, tabs, numbers | live UI (profile + ranked record from the server) |

The slot positions are in `src/civ/CivilizationManager.ts` (`menu`), in % of the scene picture, so the
flag and pennant scale with it. A missing file leaves its slot empty.

Rebuild the scene layers (needs Python with OpenCV):

```bash
python3 docs/design/ranked-menu-concepts/clean_scenes.py
```
