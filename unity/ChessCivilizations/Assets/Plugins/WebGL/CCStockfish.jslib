// Stockfish in a WebGL build (App/Engine.cs): the web game's single-threaded "lite" WASM build in a Web Worker,
// as src/ai/AIController.ts. The build copies the two files into StreamingAssets/Stockfish/web
// (Editor/StockfishWebBuild.cs). Each line the engine prints goes to the C# callback; "__error__" if the worker fails.
mergeInto(LibraryManager.library, {
  CC_SfStart: function (urlPtr, cb) {
    if (typeof Worker === 'undefined') return 0;
    var url = UTF8ToString(urlPtr);
    var send = function (text) {
      var size = lengthBytesUTF8(text) + 1, ptr = _malloc(size);
      stringToUTF8(text, ptr, size);
      try { {{{ makeDynCall('vi', 'cb') }}}(ptr); } finally { _free(ptr); }
    };
    try {
      if (Module.ccStockfish) Module.ccStockfish.terminate();
      var worker = new Worker(url);
      worker.onmessage = function (e) {
        var data = typeof e.data === 'string' ? e.data : String(e.data);
        var lines = data.split('\n');
        for (var i = 0; i < lines.length; i++) if (lines[i].length) send(lines[i]);
      };
      worker.onerror = function () { send('__error__'); };
      Module.ccStockfish = worker;
      return 1;
    } catch (err) {
      return 0;
    }
  },

  CC_SfPost: function (cmdPtr) {
    if (Module.ccStockfish) Module.ccStockfish.postMessage(UTF8ToString(cmdPtr));
  },

  CC_SfStop: function () {
    if (Module.ccStockfish) { Module.ccStockfish.terminate(); Module.ccStockfish = null; }
  },
});
