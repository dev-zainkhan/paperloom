import { useEffect, useState } from 'react';
import { Directory, File } from 'expo-file-system';
import { Image } from 'expo-image';
import { docKit } from '../../modules/doc-kit';
import { newWorkDir } from '@/lib/files';

/** Android draws one PDF page at a time, so requests wait their turn. */
let line: Promise<unknown> = Promise.resolve();
const folders = new Map<string, string>();

export function renderPdfPage(uri: string, index: number, width: number): Promise<string> {
  let folder = folders.get(uri);
  if (!folder || !new Directory(folder).exists) folders.set(uri, (folder = newWorkDir().uri));
  const target = new File(folder, `${index}-${width}.jpg`);
  const job = line.then(async () => (target.exists ? target.uri : (await docKit().renderPdfPage(uri, index, width, target.uri, 84)).uri));
  line = job.catch(() => {});
  return job;
}

export function PdfThumb({ uri, index, width, height, rotation = 0 }: { uri: string; index: number; width: number; height: number; rotation?: number }) {
  const [image, setImage] = useState<string>();
  useEffect(() => {
    let live = true;
    renderPdfPage(uri, index, 360).then((u) => live && setImage(u), () => {});
    return () => {
      live = false;
    };
  }, [uri, index]);
  const sideways = rotation % 180 !== 0;
  return (
    <Image
      source={image ? { uri: image } : null}
      contentFit="contain"
      style={{
        width: sideways ? height : width,
        height: sideways ? width : height,
        marginHorizontal: sideways ? (width - height) / 2 : 0,
        marginVertical: sideways ? (height - width) / 2 : 0,
        transform: [{ rotate: `${rotation}deg` }],
      }}
    />
  );
}
