// Check calls in a WebGL build (App/Speech.cs): the browser's speechSynthesis, as the web game
// (src/audio/voice.ts) – only a voice of the civilization's language; 0 when there is none.
mergeInto(LibraryManager.library, {
  CC_SpeechWarm: function () {
    if (typeof speechSynthesis === 'undefined') return;
    speechSynthesis.getVoices();
    if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', function () { speechSynthesis.getVoices(); });
  },

  CC_Speak: function (textPtr, langsPtr, pitch, rate, volume) {
    if (typeof speechSynthesis === 'undefined') return 0;
    var text = UTF8ToString(textPtr), tags = UTF8ToString(langsPtr).split(',');
    var voices = speechSynthesis.getVoices(), voice = null;
    for (var i = 0; i < tags.length && !voice; i++) {
      var tag = tags[i].toLowerCase(), pick = [];
      for (var j = 0; j < voices.length; j++) {
        var l = voices[j].lang.toLowerCase().replace('_', '-');
        if (l === tag || (tag.length === 2 && l.indexOf(tag) === 0)) pick.push(voices[j]);
      }
      for (var k = 0; k < pick.length && !voice; k++) if (pick[k].localService) voice = pick[k];
      if (!voice && pick.length) voice = pick[0];
    }
    if (!voice) return 0;
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    try { u.voice = voice; } catch (e) {}
    u.lang = voice.lang;
    u.pitch = pitch;
    u.rate = rate;
    u.volume = Math.min(1, volume * 1.1);
    speechSynthesis.speak(u);
    return 1;
  },
});
