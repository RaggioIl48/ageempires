/** Load the packaged catalog once. A later welcome retries a failed request. */
export function createAudioPackLoader(
  url: string,
  addPack: (input: unknown) => boolean,
  fetchPack: (url: string) => Promise<Pick<Response, 'ok' | 'json'>> = fetch,
): () => Promise<void> {
  let loaded = false;
  let pending: Promise<void> | undefined;

  async function load(): Promise<void> {
    const response = await fetchPack(url);
    if (!response.ok) return;
    const packs: unknown = await response.json();
    if (!Array.isArray(packs) || !packs.length) return;
    const accepted = packs.map((entry) => addPack(entry));
    loaded = accepted.every(Boolean);
  }

  return () => {
    if (loaded) return Promise.resolve();
    pending ??= load().catch(() => {
      // The procedural mix works while the catalog is unavailable.
    }).finally(() => { pending = undefined; });
    return pending;
  };
}
