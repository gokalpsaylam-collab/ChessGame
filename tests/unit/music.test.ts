import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TRACK, resolveTrack, shownTracks, TRACKS, trackOpen, tracksOpenedBy } from '../../src/audio/music';

describe('background music', () => {
  it('has a file for each of the 17 tracks, the same list as the phone app', () => {
    expect(new Set(TRACKS.map((x) => x.key)).size).toBe(17);
    expect(TRACKS[0].key).toBe(DEFAULT_TRACK);
    for (const x of TRACKS) expect(existsSync(`public/assets/music/${x.key}.mp3`), x.key).toBe(true);
    const app = readFileSync('unity/ChessCivilizations/Assets/Scripts/Core/Catalog.cs', 'utf8');
    for (const x of TRACKS) expect(app, x.key).toContain(`"${x.key}"`);
  });

  it('shows the shared tracks and only the own civilization\u2019s two', () => {
    for (const civ of ['turkish', 'japanese', 'roman', 'egyptian'] as const) {
      const list = shownTracks(civ);
      expect(list).toHaveLength(11);
      expect(list.filter((x) => x.civ).map((x) => [x.civ, x.level])).toEqual([[civ, 6], [civ, 12]]);
    }
  });

  it('plays a civilization track from its level on, else the default', () => {
    const key = 'turkish-drum-of-the-sky';
    expect(resolveTrack(key, 'turkish', 5).key).toBe(DEFAULT_TRACK);
    expect(resolveTrack(key, 'turkish', 6).key).toBe(key);
    expect(resolveTrack(key, 'roman', 20).key).toBe(DEFAULT_TRACK);
    expect(resolveTrack('silk-road', 'roman', 1).key).toBe('silk-road');
    expect(resolveTrack('gone', 'roman', 1).key).toBe(DEFAULT_TRACK);
    expect(shownTracks('turkish').filter((x) => trackOpen(x, 'turkish', 1))).toHaveLength(9);
  });

  it('names what a level-up opened', () => {
    expect(tracksOpenedBy('japanese', 5, 6).map((x) => x.key)).toEqual(['japan-rain-on-the-koto']);
    expect(tracksOpenedBy('japanese', 6, 7)).toEqual([]);
    expect(tracksOpenedBy('japanese', 1, 12)).toHaveLength(2);
  });
});
