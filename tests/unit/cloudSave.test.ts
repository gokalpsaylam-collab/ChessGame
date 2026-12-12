/** The shared cloud save: the web profile ↔ save conversion, and the fixture the Unity test reads too. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { normalizeCloudSave, mergeCloudSaves } from '../../src/online/cloudSave';
import { fromCloud, toCloud } from '../../src/profile/cloudProfile';
import { defaultProfile, normalize } from '../../src/profile/ProfileStore';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/cloud-save.v1.json', import.meta.url), 'utf8'));

describe('cloud save', () => {
  it('the shared fixture is already in canonical form', () => {
    expect(normalizeCloudSave(fixture)).toEqual(fixture);
  });

  it('a save becomes a web profile and back without losing anything', () => {
    const { profile, puzzles } = fromCloud(fixture, defaultProfile(), true);
    expect(profile).toMatchObject({ username: 'Alice', civ: 'roman', avatarId: 'roman-2', onboarded: true });
    expect(profile.progress.points).toEqual({ tutorial: 20, single: 45, vs: 8 });
    expect(profile.progress.achievementPoints).toBe(10);
    expect(profile.progress.rating).toBeNull();
    expect(toCloud(profile, puzzles, fixture.updatedAt)).toEqual(fixture);
  });

  it('keeps the rating mirror for the same account, drops it for another', () => {
    const cur = normalize({ ...defaultProfile(), progress: { ...defaultProfile().progress, rating: { mmr: 1040, peak: 1040, games: 2 } } });
    expect(fromCloud(fixture, cur).profile.progress.rating?.mmr).toBe(1040);
    expect(fromCloud(fixture, cur, true).profile.progress.rating).toBeNull();
  });

  it('a fresh profile makes a valid save that merges with the fixture', () => {
    const fresh = toCloud(defaultProfile(), { solved: {} }, 1);
    expect(normalizeCloudSave(fresh)).toEqual(fresh);
    const m = mergeCloudSaves(fixture, fresh);
    expect(m.progress.points.single).toBe(45);
    expect(m.profile.username).toBe('Alice'); // the fixture's profile is newer
  });
});
