/**
 * "Eter" sound channel (PLAN.md F5, P2): HQ plays a signed announcement
 * through a speaker (or a radio); phones listen through the microphone.
 * ggwave (MIT, WASM) turns ≤ 140 bytes into sound and back; the packet
 * itself (`encodeEter` / `decodeEter`) is signed with the HQ key.
 */

import type { BroadcastKind } from '@sosok/shared';

interface GgwaveParameters {
  sampleRateInp: number;
  sampleRateOut: number;
}

interface Ggwave {
  getDefaultParameters(): GgwaveParameters;
  init(params: GgwaveParameters): number;
  encode(instance: number, payload: Uint8Array, protocol: unknown, volume: number): Int8Array;
  decode(instance: number, samples: Int8Array): Int8Array | Uint8Array | null;
  disableLog(): void;
  ProtocolId: Record<string, unknown>;
}

type Factory = () => Promise<Ggwave>;

let ggwave: Promise<Ggwave> | undefined;

/** Loads the WASM module once, only when a sound screen needs it. */
export function loadGgwave(): Promise<Ggwave> {
  ggwave ??= import('ggwave').then(async (mod) => {
    const factory = ((mod as { default?: Factory }).default ?? mod) as unknown as Factory;
    const gg = await factory();
    gg.disableLog();
    return gg;
  });
  return ggwave;
}

/** Audible and fast: about 8 s for a full 132-byte packet. */
function protocol(gg: Ggwave): unknown {
  return gg.ProtocolId['GGWAVE_PROTOCOL_AUDIBLE_FAST'];
}

function instance(gg: Ggwave, sampleRate: number): number {
  const params = gg.getDefaultParameters();
  params.sampleRateInp = sampleRate;
  params.sampleRateOut = sampleRate;
  return gg.init(params);
}

/** Packet → mono float samples at `sampleRate`. */
export async function packetToSamples(
  packet: Uint8Array,
  sampleRate: number,
): Promise<Float32Array<ArrayBuffer>> {
  const gg = await loadGgwave();
  const wave = gg.encode(instance(gg, sampleRate), packet, protocol(gg), 25);
  const samples = new Float32Array(wave.byteLength / 4);
  new Uint8Array(samples.buffer).set(new Uint8Array(wave.buffer, wave.byteOffset, wave.byteLength));
  return samples;
}

/**
 * A decoder fed with chunks of microphone samples; returns a packet when one
 * was heard completely, otherwise undefined.
 */
export async function createSoundDecoder(
  sampleRate: number,
): Promise<(chunk: Float32Array) => Uint8Array | undefined> {
  const gg = await loadGgwave();
  const rx = instance(gg, sampleRate);
  return (chunk) => {
    const copy = new Float32Array(chunk);
    const result = gg.decode(rx, new Int8Array(copy.buffer));
    if (!result || result.length === 0) return undefined;
    return new Uint8Array(result.buffer, result.byteOffset, result.byteLength).slice();
  };
}

/** Plays a packet through the speaker; resolves when the sound has finished. */
export async function playPacket(packet: Uint8Array): Promise<void> {
  const context = new AudioContext();
  try {
    const samples = await packetToSamples(packet, context.sampleRate);
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
      source.start();
    });
  } finally {
    void context.close();
  }
}

/**
 * Listens on the microphone and calls `onPacket` for every complete packet.
 * Returns a function that stops listening and releases the microphone.
 */
export async function listenForPackets(
  onPacket: (packet: Uint8Array) => void,
): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const context = new AudioContext();
  let decode: Awaited<ReturnType<typeof createSoundDecoder>>;
  try {
    decode = await createSoundDecoder(context.sampleRate);
  } catch (err) {
    // The decoder did not load: release the microphone before reporting it.
    for (const track of stream.getTracks()) track.stop();
    void context.close();
    throw err;
  }
  const source = context.createMediaStreamSource(stream);
  // ScriptProcessor is deprecated but works everywhere ggwave runs, and the
  // decoder needs plain sample chunks on the main thread.
  const processor = context.createScriptProcessor(1024, 1, 1);
  processor.onaudioprocess = (event) => {
    const packet = decode(event.inputBuffer.getChannelData(0));
    if (packet) onPacket(packet);
  };
  source.connect(processor);
  processor.connect(context.destination);
  // Started without a tap (the app listens on its own), the browser may hold
  // the audio context until the first touch anywhere on the screen.
  const resume = () => {
    if (context.state === 'suspended') void context.resume();
  };
  resume();
  window.addEventListener('pointerdown', resume);
  window.addEventListener('keydown', resume);
  return () => {
    window.removeEventListener('pointerdown', resume);
    window.removeEventListener('keydown', resume);
    processor.disconnect();
    source.disconnect();
    for (const track of stream.getTracks()) track.stop();
    void context.close();
  };
}

/** The microphone is open only with the setting on and the app on screen. */
export function shouldListen({
  enabled,
  visible,
}: {
  enabled: boolean;
  visible: boolean;
}): boolean {
  return enabled && visible;
}

/** A long, unmistakable pattern for warnings; a short buzz for the rest. */
export function vibrationFor(kind: BroadcastKind): number[] {
  return kind === 'alert' ? [600, 150, 600, 150, 900] : [300];
}
