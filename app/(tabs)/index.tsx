import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Mark } from '@/components/Brand';
import { DocMenu } from '@/components/DocMenu';
import { DocRow } from '@/components/DocRow';
import { Button, Empty, IconButton, type IconName } from '@/components/ui';
import { APP_NAME } from '@/config/app';
import { startFromPhotos, startScan } from '@/features/capture';
import { openDoc, openFromPhone } from '@/features/documents';
import { lastUsed, useLibrary } from '@/store/library';
import { createStyles, font, KIND_COLOR, radius, space, useTheme } from '@/theme';

const RECENT = 8;

export default function Home() {
  const s = useStyles();
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const docs = useLibrary((l) => l.docs);
  const [menu, setMenu] = useState<string | null>(null);
  const recent = useMemo(() => [...docs].sort((a, b) => lastUsed(b) - lastUsed(a)).slice(0, RECENT), [docs]);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: 48 }}>
        <View style={s.top}>
          <Mark height={34} />
          <Text style={s.name} accessibilityRole="header">{APP_NAME}</Text>
          <IconButton icon="search" label="Search your files" onPress={() => router.navigate('/files?search=1')} />
        </View>

        <Pressable accessibilityRole="button" onPress={startScan} style={({ pressed }) => [s.scan, pressed && { opacity: 0.88 }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.scanTitle}>Scan pages</Text>
            <Text style={s.scanText}>Straight, bright and free of shadows</Text>
          </View>
          <Ionicons name="scan" size={44} color={c.onSun} />
        </Pressable>

        <View style={s.quick}>
          <Quick icon="folder-open" color={KIND_COLOR.word} label="Open file" onPress={openFromPhone} />
          <Quick icon="images" color={KIND_COLOR.image} label="From photos" onPress={startFromPhotos} />
          <Quick icon="git-merge" color={KIND_COLOR.pdf} label="Merge" onPress={() => router.push('/tool/merge')} />
          <Quick icon="pencil" color={KIND_COLOR.sheet} label="Sign" onPress={() => router.push('/tool/sign')} />
        </View>

        {recent.length ? (
          <>
            <View style={s.sectionHead}>
              <Text style={s.section} accessibilityRole="header">Recent</Text>
              {docs.length > RECENT ? (
                <Pressable onPress={() => router.navigate('/files')} hitSlop={10} accessibilityRole="button">
                  <Text style={[font.small, { color: c.dim }]}>All {docs.length}</Text>
                </Pressable>
              ) : null}
            </View>
            <View style={s.list}>
              {recent.map((doc) => (
                <DocRow key={doc.id} doc={doc} onPress={() => openDoc(doc)} onLongPress={() => setMenu(doc.id)} onMenu={() => setMenu(doc.id)} />
              ))}
            </View>
          </>
        ) : (
          <Empty icon="documents-outline" title="Your documents will be here" body="Scan a page, or open a PDF, Word, PowerPoint or Excel file. Everything stays on this phone.">
            <Button label="Open a file" icon="folder-open-outline" tone="quiet" onPress={openFromPhone} style={{ marginTop: 8 }} />
          </Empty>
        )}
      </ScrollView>
      <DocMenu id={menu} onClose={() => setMenu(null)} />
    </View>
  );
}

function Quick({ icon, color, label, onPress }: { icon: IconName; color: string; label: string; onPress: () => void }) {
  const s = useStyles();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.quickItem, pressed && { opacity: 0.7 }]}>
      <View style={[s.quickIcon, { backgroundColor: color }]}>
        <Ionicons name={icon} size={23} color="#FFFFFF" />
      </View>
      <Text style={s.quickLabel} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const useStyles = createStyles((c) => ({
  top: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingLeft: space.lg, paddingRight: space.sm, marginBottom: 18 },
  name: { ...font.hero, color: c.ink, flex: 1 },
  scan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: space.lg,
    paddingHorizontal: 20,
    paddingVertical: 22,
    borderRadius: radius.lg,
    backgroundColor: c.sun,
  },
  scanTitle: { ...font.title, color: c.onSun },
  scanText: { ...font.small, color: '#4A3B0E', marginTop: 4 },
  quick: { flexDirection: 'row', paddingHorizontal: space.sm, marginTop: 20 },
  quickItem: { flex: 1, alignItems: 'center', gap: 8 },
  quickIcon: { width: 54, height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  quickLabel: { ...font.small, color: c.ink },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, marginTop: 30, marginBottom: 10 },
  section: { ...font.title, color: c.ink },
  list: { paddingHorizontal: space.lg, gap: 8 },
}));
