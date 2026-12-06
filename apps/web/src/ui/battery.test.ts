import { describe, expect, it } from 'vitest';
import { batteryTone } from './battery';

describe('batteryTone', () => {
  it('is green from 30%, orange from 10% and red below', () => {
    expect(batteryTone(1)).toBe('ok');
    expect(batteryTone(0.3)).toBe('ok');
    expect(batteryTone(0.29)).toBe('low');
    expect(batteryTone(0.1)).toBe('low');
    expect(batteryTone(0.09)).toBe('critical');
    expect(batteryTone(0)).toBe('critical');
  });
});
