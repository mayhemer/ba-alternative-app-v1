import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  hydrateSocial,
  loadFriends,
  loadMyShare,
  saveFriends,
  saveMyShare,
  type FriendSchedule,
  type MyShare,
} from './socialCache';

// ── Friends and own share: never written before they have been read ───────────
//
// The caller builds the whole list it saves from what was read, so a save for an
// edition whose list was never read (or whose read failed: the phone not unlocked
// since a restart) would replace the stored friends with a partial list.
//
// Dimensions: the edition's list read by startup (hydrateSocial) / read directly
// (loadFriends, loadMyShare) / never read / read failed.

let slugCounter = 0;
const freshSlug = (): string => `socialtest${++slugCounter}`;

const getItem = AsyncStorage.getItem as jest.MockedFunction<typeof AsyncStorage.getItem>;

function friend(slug: string, token: string): FriendSchedule {
  return { token, label: token, slug, interests: {}, fetchedAt: 1 };
}

const SHARE: MyShare = { token: 't', url: 'https://example.test/t', label: 'Me' };

async function storedFriends(slug: string): Promise<string | null> {
  return AsyncStorage.getItem(`social:friends:${slug}`);
}

describe('saving friends', () => {
  it('is refused for an edition whose friends were never read', async () => {
    const slug = freshSlug();
    await AsyncStorage.setItem(`social:friends:${slug}`, JSON.stringify([friend(slug, 'old')]));

    await expect(saveFriends(slug, [friend(slug, 'new')])).rejects.toThrow();

    expect(await storedFriends(slug)).toBe(JSON.stringify([friend(slug, 'old')]));
  });

  it('is refused after a read that failed', async () => {
    const slug = freshSlug();
    await AsyncStorage.setItem(`social:friends:${slug}`, JSON.stringify([friend(slug, 'old')]));
    getItem.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(loadFriends(slug)).rejects.toThrow('storage unavailable');

    await expect(saveFriends(slug, [friend(slug, 'new')])).rejects.toThrow();

    expect(await storedFriends(slug)).toBe(JSON.stringify([friend(slug, 'old')]));
  });

  it('is allowed once startup has read them', async () => {
    const slug = freshSlug();
    await hydrateSocial(slug);

    await saveFriends(slug, [friend(slug, 'new')]);

    expect(await storedFriends(slug)).toBe(JSON.stringify([friend(slug, 'new')]));
  });

  it('is allowed for another edition once its friends have been read directly', async () => {
    const slug = freshSlug();
    await loadFriends(slug);

    await saveFriends(slug, [friend(slug, 'new')]);

    expect(await storedFriends(slug)).toBe(JSON.stringify([friend(slug, 'new')]));
  });
});

describe('saving the own share', () => {
  it('is refused for an edition whose share was never read', async () => {
    const slug = freshSlug();

    await expect(saveMyShare(slug, SHARE)).rejects.toThrow();

    expect(await AsyncStorage.getItem(`social:myshare:${slug}`)).toBeNull();
  });

  it('is allowed once it has been read', async () => {
    const slug = freshSlug();
    await loadMyShare(slug);

    await saveMyShare(slug, SHARE);

    expect(await AsyncStorage.getItem(`social:myshare:${slug}`)).toBe(JSON.stringify(SHARE));
  });
});
