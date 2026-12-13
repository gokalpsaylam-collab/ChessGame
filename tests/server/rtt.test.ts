/** Round-trip measurement behind lag compensation (server/app.ts RttMeter). */
import { describe, expect, it } from 'vitest';
import { RttMeter } from '../../server/app';

describe('round-trip meter', () => {
  it('takes the median of the last pings and ignores pongs it did not send', () => {
    let t = 0;
    const m = new RttMeter(() => t);
    expect(m.estimate()).toBeUndefined();
    const rtts = [80, 90, 2000, 85, 95];
    for (const r of rtts) {
      const p = m.ping();
      t += r;
      m.pong(p);
    }
    expect(m.estimate()).toBe(90); // one slow ping does not move it
    // a pong for a ping never sent, a repeated pong and a malformed payload change nothing
    const forged = Buffer.alloc(4);
    forged.writeUInt32BE(999);
    m.pong(forged);
    const p = m.ping();
    t += 10;
    m.pong(p);
    m.pong(p);
    m.pong(Buffer.from('x'));
    expect(m.estimate()).toBe(90); // 90, 2000, 85, 95, 10: one new sample, not two
    const q = m.ping();
    t += 10;
    m.pong(q);
    expect(m.estimate()).toBe(85); // 2000, 85, 95, 10, 10
  });

  it('keeps only the last five samples', () => {
    let t = 0;
    const m = new RttMeter(() => t);
    for (const r of [500, 500, 500, 500, 500, 40, 40, 40]) {
      const p = m.ping();
      t += r;
      m.pong(p);
    }
    expect(m.estimate()).toBe(40);
  });
});
