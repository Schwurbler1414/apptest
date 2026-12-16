import { render } from 'preact';
import '@fontsource-variable/archivo';
import '@fontsource-variable/inter';
import './ui/styles.css';
import { App } from './ui/App';
import { init } from './data/store';
import { registerSW } from 'virtual:pwa-register';

registerSW({ immediate: true });
void init();
render(<App />, document.getElementById('app')!);
