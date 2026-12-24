import type { KeyValueStore } from '@bannertv/core';

// The sync engine forgets these opaque local pointers on sign-out along
// with the rest of sync/. The journal stays under its profile prefix.
// No account ID, credential or profile name is used to create a key.
export function trialSpace(
  device: KeyValueStore,
  profile: KeyValueStore,
  linked: boolean,
  active: () => boolean,
  random: () => number,
  binding: (token: string) => Promise<string>,
): KeyValueStore {
  const pointer = 'sync/local-trials/v1/' + (linked ? 'linked' : 'local');
  const check = () => {
    if (!active() || !device.deletePrefix) throw Error('Comparison session unavailable');
  };
  const read = async () => {
    check();
    const saved = await device.get(pointer);
    check();
    if (saved === undefined) return undefined;
    const { token, tag } = (saved ?? {}) as { token?: unknown; tag?: unknown };
    if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token))
      throw Error('Unreadable comparison session');
    // Failed sign-out cleanup may leave a valid pointer for another account.
    if (linked && (typeof tag !== 'string' || tag !== (await binding(token)))) return undefined;
    check();
    return token;
  };
  // Create the pointer only on an explicit preference change. The first
  // settings write completes before the journal starts mirroring progress.
  let pending: Promise<string> | undefined;
  async function open() {
    const previous = await read();
    if (previous) return previous;
    check();
    const token = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16)).join('');
    const tag = linked ? await binding(token) : undefined;
    check();
    await device.set(pointer, { token, tag });
    if ((await read()) !== token) throw Error('Comparison session not saved');
    return token;
  }
  function space() {
    pending ??= open().catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
    return pending;
  }
  return {
    async get(key) {
      const token = await read();
      if (!token) return undefined;
      check();
      const result = await profile.get('local/' + token + '/' + key);
      check();
      return result;
    },
    async set(key, value) {
      const token = await space();
      check();
      await profile.set('local/' + token + '/' + key, value);
      check();
    },
  };
}
