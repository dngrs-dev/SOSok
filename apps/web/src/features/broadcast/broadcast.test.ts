import { describe, expect, it } from 'vitest';
import {
  BROADCAST_MAX_AGE_MS,
  broadcastMessage,
  currentBroadcast,
  type ReceivedBroadcast,
} from './broadcast';

const NOW = 1_800_000_000_000;

function row(seq: number, payload: unknown, receivedAt = NOW): ReceivedBroadcast {
  return { id: `b${seq}`, seq, kind: 'alert', payload, receivedAt };
}

describe('broadcastMessage', () => {
  it('reads the message the dashboard sends, a text field or a plain string', () => {
    expect(broadcastMessage({ message: ' Woda wróciła ' })).toBe('Woda wróciła');
    expect(broadcastMessage({ text: 'Alert' })).toBe('Alert');
    expect(broadcastMessage('Info')).toBe('Info');
  });

  it('ignores payloads without text', () => {
    expect(broadcastMessage({ message: '  ' })).toBeUndefined();
    expect(broadcastMessage({ level: 3 })).toBeUndefined();
    expect(broadcastMessage(null)).toBeUndefined();
    expect(broadcastMessage(42)).toBeUndefined();
  });
});

describe('currentBroadcast', () => {
  it('shows the newest announcement by HQ sequence', () => {
    expect(currentBroadcast([row(1, 'a'), row(3, 'c'), row(2, 'b')], new Set(), NOW)?.id).toBe(
      'b3',
    );
  });

  it('skips closed, stale and empty announcements', () => {
    const rows = [
      row(4, 'closed'),
      row(3, { message: '' }),
      row(2, 'old', NOW - BROADCAST_MAX_AGE_MS),
      row(1, 'fresh'),
    ];
    expect(currentBroadcast(rows, new Set(['b4']), NOW)?.id).toBe('b1');
    expect(currentBroadcast(rows, new Set(['b4', 'b1']), NOW)).toBeUndefined();
  });
});
