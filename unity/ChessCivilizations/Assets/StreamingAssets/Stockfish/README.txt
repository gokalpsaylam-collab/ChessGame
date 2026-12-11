Stockfish for Training mode (see "Rules and AI" in unity/README.md)

Desktop builds: put a Stockfish executable here, named for the platform:
  Windows:  Stockfish/stockfish.exe
  macOS:    Stockfish/stockfish        (chmod +x; sign it with the app for distribution)
  Linux:    Stockfish/stockfish        (chmod +x)

Android: put the arm64 build at Assets/Plugins/Android/libs/arm64-v8a/libstockfish.so (not here).
WebGL: nothing to do. The build copies the web game's WASM build into Stockfish/web and removes it afterwards
(Editor/StockfishBuild.cs; run `npm install` in the repository root first).
iOS: the built-in engine (iOS apps may not start other programs).

Download: https://stockfishchess.org/download/ (GPL-3.0). Without the engine Training uses the built-in engine.

Stockfish is free software under the GNU General Public License v3 (COPYING.txt here).
Its source code: SOURCE.txt. Shipping the binary means shipping these notices with it.
