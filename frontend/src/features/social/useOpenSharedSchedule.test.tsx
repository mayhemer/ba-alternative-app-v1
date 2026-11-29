import React from 'react';
import { act, render } from '@testing-library/react-native';
import { useOpenSharedSchedule } from './useOpenSharedSchedule';

// ── Opening a friend's shared schedule ────────────────────────────────────────
//
// Adds the friend, switches to their edition when it is another one, and puts
// the lens on them, the same in both cases: the lens carries the scope over the
// remount the switch causes (LensContext). Dimensions: the friend's edition
// (this one; another one).

const mockAddFriend = jest.fn();
const mockSetScope = jest.fn();
const mockSetSelectedSlug = jest.fn();

jest.mock('./SocialContext', () => ({
  useSocialActions: () => ({ addFriend: mockAddFriend }),
}));
jest.mock('./LensContext', () => ({
  useLens: () => ({ setScope: mockSetScope }),
}));
jest.mock('../../store/AppContext', () => ({
  useAppContext: () => ({ state: { selectedSlug: 'ba2025' }, setSelectedSlug: mockSetSelectedSlug }),
}));

const FRIEND_SCOPE = { kind: 'friend', token: 'tok', level: null };

let open: ReturnType<typeof useOpenSharedSchedule>;

function Probe() {
  open = useOpenSharedSchedule();
  return null;
}

async function openFriendIn(slug: string): Promise<void> {
  mockAddFriend.mockResolvedValue({ token: 'tok', slug, label: 'Eva' });
  await render(<Probe />);
  await act(async () => { await open('a'.repeat(48)); });
}

it('puts the lens on a friend in this edition, without switching', async () => {
  await openFriendIn('ba2025');
  expect(mockSetScope).toHaveBeenCalledWith(FRIEND_SCOPE);
  expect(mockSetSelectedSlug).not.toHaveBeenCalled();
});

it('switches to a friend\'s other edition and puts the lens on them', async () => {
  await openFriendIn('ba2024');
  expect(mockSetSelectedSlug).toHaveBeenCalledWith('ba2024');
  expect(mockSetScope).toHaveBeenCalledWith(FRIEND_SCOPE);
});
