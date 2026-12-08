import { describe, expect, it } from 'vitest';
import { normalizePrefs } from '../../client/src/graphics.ts';
import { formatPerfReadout, PerfMeter } from '../../client/src/perf.ts';

describe('match performance indicator', () => {
  it('counts rendered frames across a one-second window', () => {
    const meter = new PerfMeter();
    meter.frame(0, 2);
    for (let i = 1; i <= 25; i++) {
      meter.frame(i * 40 - 5, 2);
      meter.frame(i * 40, 2);
    }
    expect(meter.fps).toBe(50);
    meter.frame(1010, 2);
    expect(meter.fps).toBe(50);
  });

  it('shows an FPS average and a matching measured RTT', () => {
    const meter = new PerfMeter();
    expect(formatPerfReadout(0, meter.latency(0), 'online')).toBe('● -- FPS · -- ms');
    meter.pong(meter.ping_(20), 2, 60);
    meter.pong(meter.ping_(2020), 2, 2120);
    expect(formatPerfReadout(59.8, meter.latency(2200), 'online')).toBe('● 60 FPS · 58 ms');
  });

  it('expires old readings and ignores round trips that exceed the freshness window', () => {
    const meter = new PerfMeter();
    meter.pong(meter.ping_(5), 2, 25);
    const pending = meter.ping_(2000);
    expect(meter.latency(6025)).toBeNull();
    meter.pong(pending, 2, 8020);
    expect(meter.latency(8020)).toBeNull();
    meter.pong(meter.ping_(9000), 2, 9030);
    expect(meter.latency(9030)).toBe(30);
  });

  it('drops pending replies and smoothing history when the match reconnects', () => {
    const meter = new PerfMeter();
    meter.pong(meter.ping_(0), 2, 400);
    const old = meter.ping_(2000);
    meter.resetConnection();
    const fresh = meter.ping_(4000);
    expect(fresh).not.toBe(old);
    meter.pong(old, 2, 4010);
    expect(meter.latency(4010)).toBeNull();
    expect(meter.serverMs).toBe(0);
    meter.pong(fresh, 2, 4025);
    expect(meter.latency(4025)).toBe(25);
  });

  it('shows connection state in place of any previous RTT', () => {
    expect(formatPerfReadout(60, 42, 'offline')).toBe('● 60 FPS · -- ms · Disconnected');
    expect(formatPerfReadout(60, 42, 'connecting')).toBe('● 60 FPS · -- ms · Connecting');
  });

  it('shows the indicator for existing preferences and respects a stored opt-out', () => {
    expect(normalizePrefs({ debugPanel: true }).showPerformanceIndicator).toBe(true);
    expect(normalizePrefs({ showPerformanceIndicator: false }).showPerformanceIndicator).toBe(false);
  });
});
