// Audio files are always local to the game: relative paths only.

const FORMATS = /\.(ogg|mp3|wav|m4a|webm)$/i;

export function isSafeAudioPath(path: string): boolean {
  return FORMATS.test(path) && !/^[/\\]|[\\:?#%]|(^|\/)\.\.(\/|$)/.test(path);
}
