import type { CapacitorConfig } from '@capacitor/cli';

// Android-Hülle um die Web-App. appId darf sich nach der ersten Installation nicht mehr ändern,
// sonst gilt ein Update als neue App.
const config: CapacitorConfig = {
  appId: 'io.github.schwurbler1414.einsatz',
  appName: 'Einsatz',
  webDir: 'dist',
  android: { backgroundColor: '#2a3cf5' },
};

export default config;
