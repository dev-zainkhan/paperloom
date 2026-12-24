import type { ExpoConfig } from 'expo/config';

const INK = '#15171C';

const figtree = (weight: number, name: string) => ({
  path: `./node_modules/@expo-google-fonts/figtree/${weight}${name}/Figtree_${weight}${name}.ttf`,
  weight,
});
const bricolage = (weight: number, name: string) => ({
  path: `./node_modules/@expo-google-fonts/bricolage-grotesque/${weight}${name}/BricolageGrotesque_${weight}${name}.ttf`,
  weight,
});

/** Files that "Open with" and "Share" offer Paperloom for. */
const DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  'application/vnd.ms-excel',
  'application/vnd.ms-excel.sheet.macroenabled.12',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/rtf',
  'text/rtf',
  'text/plain',
  'text/csv',
  'text/comma-separated-values',
];

const config: ExpoConfig = {
  name: 'Paperloom',
  slug: 'paperloom',
  scheme: 'paperloom',
  // Bump `version` for every store release, and `android.versionCode` for every upload.
  version: '2.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#F3F4F7',
  android: {
    // The store identity. It must never change, or existing users stop getting updates.
    package: 'com.zainkhan.pdfimagesscanner',
    versionCode: 11,
    adaptiveIcon: {
      backgroundColor: INK,
      foregroundImage: './assets/android-icon-foreground.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    intentFilters: [
      {
        action: 'VIEW',
        category: ['DEFAULT', 'BROWSABLE'],
        data: DOCUMENT_TYPES.flatMap((mimeType) => [
          { scheme: 'content', mimeType },
          { scheme: 'file', mimeType },
        ]),
      },
    ],
    // Expo adds these by default; files go through the system pickers instead.
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.RECORD_AUDIO',
    ],
  },
  ios: {
    bundleIdentifier: 'com.zainkhan.pdfimagesscanner',
    supportsTablet: true,
  },
  plugins: [
    'expo-router',
    [
      'expo-font',
      {
        android: {
          fonts: [
            {
              fontFamily: 'Figtree',
              fontDefinitions: [figtree(400, 'Regular'), figtree(500, 'Medium'), figtree(600, 'SemiBold'), figtree(700, 'Bold')],
            },
            {
              fontFamily: 'Bricolage',
              fontDefinitions: [bricolage(600, 'SemiBold'), bricolage(700, 'Bold')],
            },
          ],
        },
      },
    ],
    ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 180, backgroundColor: INK }],
    [
      'expo-sharing',
      {
        android: {
          enabled: true,
          singleShareMimeTypes: ['image/*', ...DOCUMENT_TYPES],
          multipleShareMimeTypes: ['image/*', 'application/pdf'],
        },
      },
    ],
    [
      'expo-image-picker',
      {
        cameraPermission: 'Allow Paperloom to use the camera to photograph pages.',
        microphonePermission: false,
      },
    ],
    './plugins/withReleaseSigning',
    './plugins/withBuildSettings',
  ],
  extra: {
    router: {},
  },
};

export default config;
