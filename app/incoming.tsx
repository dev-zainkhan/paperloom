import { useEffect } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';
import { openIncoming } from '@/features/documents';
import { takeIncomingLink } from '@/features/incomingLink';
import { defaultTitle } from '@/lib/format';
import { receive, type Incoming } from '@/lib/importer';
import { writeOut } from '@/lib/share';
import { errorText } from '@/store/ui';
import { useTheme } from '@/theme';

/** Stands in for a moment while a file from another app is copied into the library. */
export default function IncomingScreen() {
  const { open, shared } = useLocalSearchParams<{ open?: string; shared?: string }>();
  const router = useRouter();
  const { c } = useTheme();

  useEffect(() => {
    let done = false;
    (async () => {
      let opened = false;
      try {
        const files: Incoming[] = [];
        if (open) {
          const link = takeIncomingLink();
          if (link) files.push(await receive(link));
        } else {
          for (const { value } of getSharedPayloads()) {
            if (/^(content|file):/i.test(value)) files.push(await receive(value));
            else if (value.trim()) files.push(writeOut(new TextEncoder().encode(value), `${defaultTitle('Shared text')}.txt`, 'text/plain'));
          }
        }
        if (!files.length) throw new Error('Nothing that Paperloom can open was shared.');
        opened = await openIncoming(files);
      } catch (err) {
        Alert.alert("This file couldn't be opened", errorText(err));
      } finally {
        if (shared) clearSharedPayloads();
        if (!opened && !done) router.replace('/');
      }
    })();
    return () => {
      done = true;
    };
  }, [open, shared, router]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg }}>
      <ActivityIndicator size="large" color={c.dim} />
    </View>
  );
}
