import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { File } from 'expo-file-system';
import * as Print from 'expo-print';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { docKit, errorCode } from '../../modules/doc-kit';
import { DocMenu } from '@/components/DocMenu';
import { DocViewer, type ViewerHandle } from '@/components/DocViewer';
import { ActionBar, BarAction, Button, Empty, Field, Header, IconButton, Prompt, Row, Sheet } from '@/components/ui';
import { openDocElsewhere, shareDoc } from '@/features/documents';
import { TOOLS, type ToolId } from '@/features/tools';
import { newWorkFile } from '@/lib/files';
import { formatBytes } from '@/lib/format';
import { addResult } from '@/lib/importer';
import { KIND_LABEL, typeOf } from '@/lib/kinds';
import { unlockPdf } from '@/lib/pdfEdit';
import { useDoc } from '@/store/library';
import { errorText, runTask, showToast } from '@/store/ui';
import { createStyles, font, space, useTheme } from '@/theme';

const PDF_TOOLS: ToolId[] = ['split', 'compress', 'to-word', 'to-excel', 'to-images', 'numbers', 'watermark', 'lock'];

/** Keyed, so moving from one file straight to another starts clean. */
export default function ViewRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ViewScreen key={id} />;
}

function ViewScreen() {
  const s = useStyles();
  const { c } = useTheme();
  const router = useRouter();
  const { id, pdf: convert } = useLocalSearchParams<{ id: string; pdf?: string }>();
  const doc = useDoc(id);
  const viewer = useRef<ViewerHandle>(null);

  const [uri, setUri] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [locked, setLocked] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [ready, setReady] = useState(false);
  const [position, setPosition] = useState<{ index: number; total: number } | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ index: number; total: number } | null>(null);
  const [reading, setReading] = useState(false);
  const [menu, setMenu] = useState(false);
  const [more, setMore] = useState(false);
  const [jumping, setJumping] = useState(false);

  const file = doc && doc.kind !== 'scan' ? doc : undefined;
  const format = file ? typeOf(file.ext)?.format : undefined;
  const isPdf = file?.kind === 'pdf';

  useEffect(() => {
    if (!file) return;
    if (!new File(file.uri).exists) {
      setProblem('The file is missing from the library.');
      return;
    }
    if (!isPdf) {
      setUri(file.uri);
      return;
    }
    docKit().pdfPageSizes(file.uri).then(
      () => setUri(file.uri),
      (err) => {
        if (errorCode(err) !== 'ERR_PDF_PASSWORD') return setProblem(errorText(err));
        setLocked('You need the password to read this PDF.');
        setAsking(true);
      },
    );
    // Only when another file is opened, not when its title changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id]);

  if (!file || !format) {
    return (
      <View style={{ flex: 1 }}>
        <Header title="" />
        <Empty icon="document-outline" title="This file is gone" body="It may have been deleted." />
      </View>
    );
  }

  const unlock = async (password: string) => {
    const open = await runTask('Unlocking', async () => {
      try {
        const bytes = await unlockPdf(await new File(file.uri).bytes(), password);
        // Only an unprotected copy in the cache; the library keeps the protected file.
        const copy = newWorkFile('open.pdf');
        copy.create();
        copy.write(bytes);
        return copy.uri;
      } catch (err) {
        if ((err as { code?: string }).code === 'ERR_PDF_PASSWORD') return null;
        throw err;
      }
    });
    if (open) setUri(open);
    else if (open === null) {
      setLocked('That password is not correct.');
      setAsking(true);
    }
  };

  const toPdf = async () => {
    const result = await runTask('Making the PDF', async () => {
      const page = await viewer.current!.getPrintable();
      const { uri: printed } = await Print.printToFileAsync({ html: page.html, width: page.width, height: page.height });
      const paper = new File(printed);
      const made = await addResult(await paper.bytes(), file.title, 'pdf');
      paper.delete();
      return made;
    });
    if (result) router.replace(`/view/${result.id}`);
  };

  const copyText = async () => {
    const text = (await viewer.current?.getText())?.trim();
    if (!text) return showToast('There is no text to copy');
    await Clipboard.setStringAsync(text);
    showToast('Text copied');
  };

  const closeSearch = () => {
    setSearching(false);
    setQuery('');
    setFound(null);
    viewer.current?.find('');
  };

  const unit = file.kind === 'slides' ? 'Slide' : 'Page';
  const details = `${KIND_LABEL[file.kind]}, ${formatBytes(file.size)}`;

  return (
    <View style={{ flex: 1 }}>
      <Header title={file.title} subtitle={details}>
        {ready && !isPdf ? <IconButton icon="search" label="Find in this file" selected={searching} onPress={() => (searching ? closeSearch() : setSearching(true))} /> : null}
        <IconButton icon="ellipsis-vertical" label="More" onPress={() => setMenu(true)} />
      </Header>

      {searching ? (
        <View style={s.find}>
          <View style={{ flex: 1 }}>
            <Field
              autoFocus
              value={query}
              placeholder="Find in this file"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onChangeText={(q) => {
                setQuery(q);
                viewer.current?.find(q);
              }}
              onSubmitEditing={() => viewer.current?.findNext(1)}
            />
          </View>
          <Text style={s.count}>{query ? (found?.total ? `${found.index + 1}/${found.total}` : '0') : ''}</Text>
          <IconButton icon="chevron-up" label="Previous match" onPress={() => viewer.current?.findNext(-1)} disabled={!found?.total} />
          <IconButton icon="chevron-down" label="Next match" onPress={() => viewer.current?.findNext(1)} disabled={!found?.total} />
        </View>
      ) : null}

      <View style={{ flex: 1 }}>
        {problem ? (
          <Empty icon="alert-circle-outline" title="This file can't be shown" body={problem}>
            <Button label="Open in another app" icon="open-outline" tone="quiet" onPress={() => openDocElsewhere(file)} style={{ marginTop: 8 }} />
          </Empty>
        ) : uri ? (
          <DocViewer
            ref={viewer}
            uri={uri}
            format={format}
            onError={setProblem}
            onPosition={(index, total) => setPosition({ index, total })}
            onFound={(index, total) => setFound({ index, total })}
            onReady={() => {
              setReady(true);
              if (convert) void toPdf();
            }}
          />
        ) : locked ? (
          <Empty icon="lock-closed-outline" title="Protected with a password" body={locked}>
            <Button label="Enter password" onPress={() => setAsking(true)} style={{ marginTop: 8 }} />
          </Empty>
        ) : null}
        {position && position.total > 1 && !problem ? (
          <Pressable style={s.position} onPress={() => setJumping(true)} accessibilityRole="button" accessibilityLabel={`${unit} ${position.index + 1} of ${position.total}. Go to another.`}>
            <Text style={s.positionText}>{position.index + 1} / {position.total}</Text>
          </Pressable>
        ) : null}
      </View>

      {!problem ? (
        <ActionBar>
          <BarAction icon="share-social-outline" label="Share" onPress={() => shareDoc(file)} />
          {isPdf ? (
            <>
              <BarAction icon="pencil" label="Sign" disabled={file.locked} onPress={() => router.push(`/sign/${file.id}`)} />
              <BarAction icon="grid-outline" label="Pages" disabled={file.locked} onPress={() => router.push(`/organize/${file.id}`)} />
              {file.locked ? (
                <BarAction icon="lock-open-outline" label="Remove lock" onPress={() => router.push(`/tool/unlock?docs=${file.id}`)} />
              ) : (
                <BarAction icon="construct-outline" label="Tools" onPress={() => setMore(true)} />
              )}
            </>
          ) : (
            <>
              <BarAction icon="copy-outline" label="Copy text" disabled={!ready} onPress={copyText} />
              {format === 'docx' ? (
                <BarAction
                  icon="reader-outline"
                  label={reading ? 'Page view' : 'Reading view'}
                  selected={reading}
                  disabled={!ready}
                  onPress={() => {
                    viewer.current?.setReading(!reading);
                    setReading(!reading);
                    setPosition(null);
                  }}
                />
              ) : null}
              <BarAction icon="document-text-outline" label="Make PDF" strong disabled={!ready} onPress={toPdf} />
            </>
          )}
        </ActionBar>
      ) : null}

      <DocMenu id={menu ? file.id : null} onClose={() => setMenu(false)} onDeleted={() => router.dismissTo('/')} />
      <Sheet open={more} onClose={() => setMore(false)} title="Tools for this PDF">
        {PDF_TOOLS.map((tool) => (
          <Row
            key={tool}
            icon={TOOLS[tool].icon}
            iconColor={TOOLS[tool].color}
            title={TOOLS[tool].title}
            detail={TOOLS[tool].detail}
            onPress={() => {
              setMore(false);
              router.push(`/tool/${tool}?docs=${file.id}`);
            }}
          />
        ))}
      </Sheet>
      <Prompt
        open={asking && !uri}
        title="Enter the password"
        detail={locked ?? undefined}
        placeholder="Password"
        action="Open"
        secret
        onClose={() => setAsking(false)}
        onSubmit={unlock}
      />
      <Prompt
        open={jumping}
        title={`Go to ${unit.toLowerCase()}`}
        placeholder={`1 to ${position?.total ?? 1}`}
        action="Go"
        numeric
        onClose={() => setJumping(false)}
        onSubmit={(v) => {
          const n = Number.parseInt(v, 10);
          if (position && n >= 1 && n <= position.total) viewer.current?.goTo(n - 1);
          else showToast(`Choose a number from 1 to ${position?.total}`);
        }}
      />
    </View>
  );
}

const useStyles = createStyles((c) => ({
  find: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.md, paddingRight: 4, paddingBottom: 8, gap: 2 },
  count: { ...font.small, color: c.dim, minWidth: 48, textAlign: 'center' },
  position: { position: 'absolute', right: 14, bottom: 14, backgroundColor: 'rgba(21, 23, 28, 0.86)', borderRadius: 10, paddingHorizontal: 13, paddingVertical: 9 },
  positionText: { ...font.small, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
}));
