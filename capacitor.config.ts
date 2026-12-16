import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kitchenassistant.xiaobaixiachuu',
  appName: '小白下厨',
  android: { includePlugins: ['@capacitor-community/text-to-speech', '@capacitor/app', '@capacitor/local-notifications'] },
  webDir: 'dist',
  server: {
    androidScheme: 'http',
    allowNavigation: ['10.130.125.11'],
  },
};

export default config;

