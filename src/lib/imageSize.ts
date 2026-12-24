import { Image } from 'expo-image';

/** Height divided by width of an image file. */
export async function getImageRatio(uri: string): Promise<number> {
  const image = await Image.loadAsync({ uri }, { maxWidth: 400, maxHeight: 400 });
  const ratio = image.height / image.width;
  image.release();
  return ratio || 1.414;
}
