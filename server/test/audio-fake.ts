// Minimal Web Audio double for Node: records the graph so tests can assert on real routing and gains.

export class FakeParam {
  value: number;
  ramps: { value: number; time: number }[] = [];
  constructor(value = 0) {
    this.value = value;
  }
  setValueAtTime(value: number): this {
    this.value = value;
    return this;
  }
  linearRampToValueAtTime(value: number, time: number): this {
    this.ramps.push({ value, time });
    this.value = value;
    return this;
  }
  exponentialRampToValueAtTime(value: number, time: number): this {
    return this.linearRampToValueAtTime(value, time);
  }
  cancelScheduledValues(): this {
    return this;
  }
}

export class FakeNode {
  outputs: FakeNode[] = [];
  connected = true;
  gain = new FakeParam(1);
  pan = new FakeParam(0);
  frequency = new FakeParam(440);
  playbackRate = new FakeParam(1);
  Q = new FakeParam(1);
  threshold = new FakeParam(0);
  ratio = new FakeParam(1);
  type = '';
  buffer: unknown = null;
  loop = false;
  started = false;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;
  readonly kind: string;
  constructor(kind: string) {
    this.kind = kind;
  }
  connect(target: FakeNode): FakeNode {
    this.outputs.push(target);
    return target;
  }
  disconnect(): void {
    this.connected = false;
    this.outputs = [];
  }
  start(): void {
    this.started = true;
  }
  stop(at = 0): void {
    this.stoppedAt = at;
  }
  /** True if there is a live path from this node to `target`. */
  reaches(target: FakeNode): boolean {
    return this === target || this.outputs.some((o) => o.reaches(target));
  }
}

export class FakeContext {
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  currentTime = 0;
  sampleRate = 8000;
  destination = new FakeNode('destination');
  nodes: FakeNode[] = [];
  decoded = 0;
  private make(kind: string): FakeNode {
    const n = new FakeNode(kind);
    this.nodes.push(n);
    return n;
  }
  createGain = () => this.make('gain');
  createStereoPanner = () => this.make('panner');
  createDynamicsCompressor = () => this.make('compressor');
  createBiquadFilter = () => this.make('filter');
  createOscillator = () => this.make('oscillator');
  createBufferSource = () => this.make('source');
  createBuffer(channels: number, length: number, sampleRate: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, sampleRate, duration: length / sampleRate, numberOfChannels: channels, getChannelData: (c: number) => data[c] };
  }
  async decodeAudioData(bytes: ArrayBuffer) {
    if (bytes.byteLength === 0) throw new Error('EncodingError');
    this.decoded++;
    return this.createBuffer(1, bytes.byteLength, this.sampleRate);
  }
  async resume() {
    if (this.state !== 'closed') this.state = 'running';
  }
  async suspend() {
    if (this.state !== 'closed') this.state = 'suspended';
  }
  async close() {
    this.state = 'closed';
  }
  sources(): FakeNode[] {
    return this.nodes.filter((n) => n.kind === 'source');
  }
  asContext(): AudioContext {
    return this as unknown as AudioContext;
  }
}

export function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}
