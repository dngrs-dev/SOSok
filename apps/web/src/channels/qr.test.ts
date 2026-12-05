import { randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { createQrReceiver, makeQrFrames } from './qr';

it('reassembles compressed operations scanned out of order with duplicates', async () => {
  const ops = Array.from({ length: 10 }, (_, i) => ({
    opId: String(i),
    value: randomBytes(96).toString('hex'),
  }));
  const frames = await makeQrFrames(ops);
  expect(frames.length).toBeGreaterThan(1);
  const accept = createQrReceiver((value) => value);
  expect(await accept('unrelated')).toBeUndefined();
  expect(await accept(frames.at(-1)!)).toMatchObject({ received: 1 });
  expect(await accept(frames.at(-1)!)).toMatchObject({ received: 1 });
  for (const frame of frames.slice(1, -1)) await accept(frame);
  expect(await accept(frames[0]!)).toEqual({ received: frames.length, total: frames.length, ops });
  expect(await accept(frames[0]!)).toBeUndefined();
});

it('rejects damaged data and accepts a fresh scan after failure', async () => {
  const frames = await makeQrFrames([{ opId: 'test' }]);
  const accept = createQrReceiver((value) => value);
  const damaged = frames[0]!.slice(0, -1) + (frames[0]!.endsWith('x') ? 'y' : 'x');
  await expect(accept(damaged)).rejects.toThrow('QR checksum mismatch');
  await expect(accept(frames[0]!)).resolves.toMatchObject({ ops: [{ opId: 'test' }] });
});

it('validates every operation before returning a batch', async () => {
  const [frame = ''] = await makeQrFrames([{}]);
  const accept = createQrReceiver(() => {
    throw new Error('invalid operation');
  });
  await expect(accept(frame)).rejects.toThrow('invalid operation');
});
