// Shared vocabulary of the audio core. No DOM or Web Audio objects here.

export const CATEGORIES = ['music', 'ambience', 'sfx', 'voice'] as const;
export type Category = (typeof CATEGORIES)[number];

export const CHANNELS = ['master', ...CATEGORIES] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<Channel, string> = {
  master: 'Master Volume',
  music: 'Music',
  ambience: 'Ambience',
  sfx: 'Sound Effects',
  voice: 'Unit Voices',
};

/** One-shot sounds compete for slots; music and ambience are loops with their own slot. */
export type OneShotCategory = 'sfx' | 'voice';
export type LoopSlot = 'music' | 'ambience';

/** Higher wins when every slot is taken. */
export const PRIORITY = {
  detail: 10,
  combat: 20,
  impact: 40,
  voice: 50,
  command: 60,
  alert: 80,
  horn: 90,
} as const;
