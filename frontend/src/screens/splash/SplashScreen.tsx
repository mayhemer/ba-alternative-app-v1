import { strings } from '../../i18n/strings';
import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { Text } from '../../ui/Text';
import { LoadingScreen } from '../../ui/LoadingScreen';
import { useStorageWait, type StorageWait } from '../../store/storageReadable';

type Props = {
  error: string | null;
  onRetry: () => void;
};

function waitingMessage(wait: StorageWait): string {
  switch (wait) {
    case 'locked':
      return strings().splashScreen.waitingForUnlock;
    case 'unreadable':
      return strings().splashScreen.storageUnreadable;
    case null:
      return strings().splashScreen.loading;
  }
}

export function SplashScreen({ error, onRetry }: Props) {
  // A startup read waiting for the phone's storage (store/storageReadable) says
  // so instead of "loading": the app may have been started before the phone was
  // unlocked, and shows nothing until it can read the user's data.
  const wait = useStorageWait();

  if (error === null) {
    return <LoadingScreen message={waitingMessage(wait)} />;
  }

  return (
    <View className="flex-1 items-center justify-center bg-background">
      <Text className="text-red-400 text-base text-center px-8 mb-6">
        {error}
      </Text>
      <TouchableOpacity
        onPress={onRetry}
        className="border border-border px-6 py-3"
      >
        <Text className="text-textPrimary text-sm tracking-widest uppercase">
          {strings().splashScreen.retry}
        </Text>
      </TouchableOpacity>
    </View>
  );
}
