import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, View } from 'react-native';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { EncodingType, readAsStringAsync } from 'expo-file-system/legacy';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { docKit } from '../../modules/doc-kit';
import { newWorkDir } from '@/lib/files';
import type { ViewerFormat } from '@/lib/kinds';
import { useTheme } from '@/theme';

export interface PrintableHtml {
  html: string;
  /** Page size in points. */
  width: number;
  height: number;
}

export interface ViewerHandle {
  goTo: (index: number) => void;
  setReading: (on: boolean) => void;
  find: (query: string) => void;
  findNext: (step: 1 | -1) => void;
  getText: () => Promise<string>;
  getPrintable: () => Promise<PrintableHtml>;
}

interface Props {
  uri: string;
  format: ViewerFormat;
  onReady?: () => void;
  onError: (message: string) => void;
  onPosition?: (index: number, total: number) => void;
  onFound?: (index: number, total: number) => void;
}

type Message =
  | { type: 'ready' | 'rendered' }
  | { type: 'error' | 'printable-failed'; message: string }
  | { type: 'position' | 'found'; index: number; total: number }
  | { type: 'need-page' | 'page-failed'; index: number }
  | { type: 'text'; value: string }
  | { type: 'link'; url: string }
  | ({ type: 'printable' } & PrintableHtml);

/** Bytes per message. */
const PIECE = 3 * 128 * 1024;
const PAGE_WIDTH = 1700;

let page: Promise<string> | undefined;
/** The bundled viewer page, unpacked to a file the WebView can open. */
function viewerPage(): Promise<string> {
  page ??= (async () => {
    const asset = Asset.fromModule(require('../../assets/viewer/viewer.html'));
    await asset.downloadAsync();
    if (!asset.localUri) throw new Error('The document viewer is missing from this build.');
    return asset.localUri;
  })();
  page.catch(() => (page = undefined));
  return page;
}

function openLink(url: string) {
  if (!/^(https?|mailto|tel):/i.test(url)) return;
  Alert.alert('Open this link?', url, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Open', onPress: () => Linking.openURL(url).catch(() => {}) },
  ]);
}

/**
 * Shows PDFs and Office files. Office files are drawn by the bundled page (viewer/);
 * PDF pages are drawn by Android and streamed in as you scroll.
 */
export const DocViewer = forwardRef<ViewerHandle, Props>(function DocViewer(
  { uri, format, onReady, onError, onPosition, onFound },
  ref,
) {
  const { c, dark } = useTheme();
  const web = useRef<WebView>(null);
  const [source, setSource] = useState<string>();
  const [loading, setLoading] = useState(true);
  const waiting = useRef<{
    text?: (value: string) => void;
    printable?: { resolve: (value: PrintableHtml) => void; reject: (err: Error) => void };
  }>({});
  const renderDir = useRef<string>(undefined);
  const queue = useRef<number[]>([]);
  const drawing = useRef(false);
  const alive = useRef(true);

  /** Settles anything still waiting for an answer from the page, so no progress panel stays open. */
  const dropWaiting = useCallback((reason: string) => {
    waiting.current.printable?.reject(new Error(reason));
    waiting.current.text?.('');
    waiting.current = {};
  }, []);

  const run = useCallback((js: string) => web.current?.injectJavaScript(`${js};true;`), []);

  useEffect(() => {
    alive.current = true;
    viewerPage().then(setSource, (err) => onError(String(err?.message ?? err)));
    return () => {
      alive.current = false;
      dropWaiting('The document was closed.');
    };
    // The page is the same for every file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    try {
      run(`viewer.open(${JSON.stringify({ format, dark })})`);
      if (format === 'pages') {
        const sizes = await docKit().pdfPageSizes(uri);
        renderDir.current = newWorkDir().uri;
        run(`viewer.openPages(${JSON.stringify(sizes)})`);
        return;
      }
      const { size } = new File(uri);
      let position = 0;
      while (position < size && alive.current) {
        const piece = await readAsStringAsync(uri, { encoding: EncodingType.Base64, position, length: PIECE });
        if (!piece) throw new Error('This file could not be read to the end.');
        run(`viewer.chunk("${piece}")`);
        // Go by what was really read; every piece is decoded by itself.
        position += (piece.length / 4) * 3 - (piece.endsWith('==') ? 2 : piece.endsWith('=') ? 1 : 0);
      }
      run('viewer.render()');
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  /** Draws requested pages one at a time, newest request first: that's where the reader is. */
  const drawPages = async () => {
    if (drawing.current) return;
    drawing.current = true;
    while (queue.current.length && alive.current) {
      const index = queue.current.pop()!;
      const target = new File(renderDir.current!, `${index}.jpg`);
      try {
        const url = target.exists ? target.uri : (await docKit().renderPdfPage(uri, index, PAGE_WIDTH, target.uri, 88)).uri;
        run(`viewer.setPage(${index}, ${JSON.stringify(url)})`);
      } catch {
        // One damaged page shouldn't stop the rest of the document.
      }
    }
    drawing.current = false;
  };

  const onMessage = (event: WebViewMessageEvent) => {
    const m = JSON.parse(event.nativeEvent.data) as Message;
    switch (m.type) {
      case 'ready':
        void start();
        break;
      case 'rendered':
        setLoading(false);
        onReady?.();
        break;
      case 'error':
        setLoading(false);
        onError(m.message);
        break;
      case 'position':
        onPosition?.(m.index, m.total);
        break;
      case 'found':
        onFound?.(m.index, m.total);
        break;
      case 'need-page':
        queue.current = [...queue.current.filter((i) => i !== m.index).slice(-60), m.index];
        void drawPages();
        break;
      case 'link':
        openLink(m.url);
        break;
      case 'text':
        waiting.current.text?.(m.value);
        break;
      case 'printable':
        waiting.current.printable?.resolve(m);
        break;
      case 'printable-failed':
        waiting.current.printable?.reject(new Error(m.message));
        break;
    }
  };

  useImperativeHandle(ref, () => ({
    goTo: (index) => run(`viewer.goTo(${index})`),
    setReading: (on) => run(`viewer.setReading(${on})`),
    find: (query) => run(`viewer.find(${JSON.stringify(query)})`),
    findNext: (step) => run(`viewer.findNext(${step})`),
    getText: () =>
      new Promise((resolve) => {
        waiting.current.text = resolve;
        run('viewer.text()');
      }),
    getPrintable: () =>
      new Promise((resolve, reject) => {
        waiting.current.printable = { resolve, reject };
        run('viewer.printable()');
      }),
  }), [run]);

  return (
    <View style={{ flex: 1, backgroundColor: dark ? '#0C0D10' : '#E9EBEF' }}>
      {source ? (
        <WebView
          ref={web}
          source={{ uri: source }}
          onMessage={onMessage}
          // Everything goes through the check below; other lists would open links unasked.
          originWhitelist={['*']}
          // Only the bundled page and page pictures are read from disk, and scripts can't read files.
          allowFileAccess
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          mixedContentMode="never"
          setSupportMultipleWindows={false}
          setBuiltInZoomControls
          setDisplayZoomControls={false}
          textZoom={100}
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          onShouldStartLoadWithRequest={({ url }) => url.split('#')[0] === source}
          onRenderProcessGone={() => {
            const reason = 'This document is too large for the memory of this phone.';
            dropWaiting(reason);
            onError(reason);
          }}
          style={{ flex: 1, backgroundColor: 'transparent' }}
        />
      ) : null}
      {loading ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={c.dim} />
        </View>
      ) : null}
    </View>
  );
});
