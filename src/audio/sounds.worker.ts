/// <reference lib="webworker" />
/** Renders a sound pack away from the screen: `pack` in, one message per sound out. */
import { ALL_SOUNDS, renderSound, SOUND_RATE, type SoundPackId } from './soundPacks';

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<SoundPackId>) => {
  for (const name of ALL_SOUNDS) {
    const variants = renderSound(e.data, name, SOUND_RATE);
    scope.postMessage({ pack: e.data, name, variants }, variants.map((v) => v.buffer as ArrayBuffer));
  }
};
