/** Load the packaged catalog once. A later welcome retries a failed request. */
export function createAudioPackLoader(
  url: string,
  addPack: (input: unknown) => boolean,
  fetchPack: (url: string) => Promise<Pick<Response, 'ok' | 'json'>> = fetch,
): () => Promise<void> {
  let loaded = false;
  let pending: Promise<void> | undefined;
  let retryRequested = false;

  async function load(): Promise<void> {
    const response = await fetchPack(url);
    if (!response.ok) return;
    const packs: unknown = await response.json();
    if (!Array.isArray(packs) || !packs.length) return;
    const accepted = packs.map((entry) => addPack(entry));
    loaded = accepted.every(Boolean);
  }

  async function loadUntilSettled(): Promise<void> {
    try {
      do {
        retryRequested = false;
        try {
          await load();
        } catch {
          // The procedural mix remains available while the catalog is offline.
        }
      } while (!loaded && retryRequested);
    } finally {
      pending = undefined;
    }
  }

  return () => {
    if (loaded) return Promise.resolve();
    if (pending) {
      retryRequested = true;
      return pending;
    }
    pending = loadUntilSettled();
    return pending;
  };
}
