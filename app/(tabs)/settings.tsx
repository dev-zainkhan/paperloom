import { type ReactNode, useState } from 'react';
import { Alert, Linking, ScrollView, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Row, Segmented, Sheet, ToggleRow } from '@/components/ui';
import { APP_NAME, PRIVACY_POLICY_URL, SUPPORT_EMAIL } from '@/config/app';
import { makeBackup, restoreBackup } from '@/features/backup';
import { runSave, runShare } from '@/features/documents';
import { fileSize } from '@/lib/files';
import { formatBytes } from '@/lib/format';
import { LOOKS } from '@/lib/pages';
import type { OutFile } from '@/lib/share';
import { usePrefs } from '@/store/prefs';
import { createStyles, font, radius, space } from '@/theme';

const PAPER = [
  { id: 'a4', label: 'A4' },
  { id: 'letter', label: 'Letter' },
  { id: 'fit', label: 'Same as scan' },
] as const;

const LOOK_DETAIL = {
  original: 'The photo exactly as captured',
  clean: 'White paper, natural colours, no shadows',
  vivid: 'Stronger ink and colours',
  gray: 'Clean, without colour',
  bw: 'Pure black and white, smallest files',
};

export default function Settings() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { theme, look, paper, searchable, signature, autoCapture, googleScanner, set } = usePrefs();
  const [pickingLook, setPickingLook] = useState(false);
  const [backup, setBackup] = useState<OutFile | null>(null);
  const openUrl = (url: string) => Linking.openURL(url).catch(() => Alert.alert('No app can open this', url));

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 48 }}>
      <Text style={s.title} accessibilityRole="header">Settings</Text>

      <Section title="Appearance">
        <View style={s.pad}>
          <Segmented
            value={theme}
            onChange={(id) => set({ theme: id })}
            options={[{ id: 'system', label: 'Like the phone' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]}
          />
        </View>
      </Section>

      <Section title="New scans">
        <ToggleRow
          icon="timer-outline"
          title="Automatic photos"
          detail="Takes the photo as soon as the page is held still"
          value={autoCapture}
          onChange={(on) => set({ autoCapture: on })}
        />
        <Row icon="color-wand-outline" title="Page look" detail={`${LOOKS.find((l) => l.id === look)?.label}. ${LOOK_DETAIL[look]}`} onPress={() => setPickingLook(true)} />
        <ToggleRow
          icon="search-outline"
          title="Searchable PDFs"
          detail="Recognises printed text in Latin letters, on this phone, when you make a PDF"
          value={searchable}
          onChange={(on) => set({ searchable: on })}
        />
        <ToggleRow
          icon="logo-google"
          title="Google's camera screen"
          detail="Use it instead of Paperloom's, if page edges are often missed"
          value={googleScanner}
          onChange={(on) => set({ googleScanner: on })}
        />
        <View style={s.pad}>
          <Text style={s.label}>PDF paper size</Text>
          <Segmented value={paper} onChange={(id) => set({ paper: id })} options={[...PAPER]} />
        </View>
      </Section>

      {signature ? (
        <Section title="Signature">
          <Row
            icon="trash-outline"
            title="Delete saved signature"
            detail="It is stored only on this phone"
            onPress={() =>
              Alert.alert('Delete your signature?', 'You can draw a new one the next time you sign.', [
                { text: 'Keep', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => set({ signature: null }) },
              ])
            }
          />
        </Section>
      ) : null}

      <Section title="Backup">
        <Row icon="archive-outline" title="Make a backup" detail="All your scans and files in one file, to keep somewhere safe" onPress={async () => setBackup((await makeBackup()) ?? null)} />
        <Row icon="refresh-outline" title="Restore a backup" detail="Adds its documents. Nothing on this phone is replaced" onPress={restoreBackup} />
      </Section>

      <Section title="About">
        <Row icon="shield-checkmark-outline" title="Your files stay here" detail="Scanning, reading and converting all happen on this phone. There is no account and no upload." />
        <Row icon="document-text-outline" title="Privacy policy" onPress={() => openUrl(PRIVACY_POLICY_URL)} />
        <Row icon="mail-outline" title="Contact support" detail={SUPPORT_EMAIL} onPress={() => openUrl(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(APP_NAME)}`)} />
        <Row icon="information-circle-outline" title={APP_NAME} detail={`Version ${Constants.expoConfig?.version ?? ''}`} />
      </Section>

      <Sheet open={!!backup} onClose={() => setBackup(null)} title="Backup ready">
        {backup ? (
          <View style={s.ready}>
            <Text style={s.note}>
              {formatBytes(fileSize(backup.uri))}. Keep it outside this phone, for example on a computer or in your cloud drive. It has no password: anyone who gets this file can open the documents in it.
            </Text>
            <Button
              label="Share"
              icon="share-social-outline"
              onPress={() => {
                setBackup(null);
                void runShare([backup], backup.name);
              }}
            />
            <Button
              label="Save to phone"
              icon="download-outline"
              tone="quiet"
              onPress={() => {
                setBackup(null);
                void runSave([backup]);
              }}
            />
          </View>
        ) : null}
      </Sheet>
      <Sheet open={pickingLook} onClose={() => setPickingLook(false)} title="Page look">
        {LOOKS.map((l) => (
          <Row
            key={l.id}
            icon={l.id === look ? 'radio-button-on' : 'radio-button-off'}
            title={l.label}
            detail={LOOK_DETAIL[l.id]}
            onPress={() => {
              set({ look: l.id });
              setPickingLook(false);
            }}
          />
        ))}
      </Sheet>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const s = useStyles();
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle} accessibilityRole="header">{title}</Text>
      <View style={s.card}>{children}</View>
    </View>
  );
}

const useStyles = createStyles((c) => ({
  title: { ...font.hero, fontSize: 27, color: c.ink, paddingHorizontal: space.lg, minHeight: 48, textAlignVertical: 'center' },
  section: { paddingHorizontal: space.lg, marginBottom: 22 },
  sectionTitle: { ...font.heading, color: c.dim, marginBottom: 8 },
  card: { backgroundColor: c.surface, borderRadius: radius.lg, overflow: 'hidden', paddingVertical: 4 },
  pad: { padding: 14, gap: 10 },
  label: { ...font.strong, color: c.ink },
  ready: { padding: space.lg, paddingTop: 0, gap: 12 },
  note: { ...font.body, color: c.dim },
}));
