import { loadInitialGame2ConfigFile } from './core/config';
import './render/styles.css';
import { DoomsdayApp } from './render/ui';

async function bootstrap(): Promise<void> {
  await loadInitialGame2ConfigFile();
  const root = document.querySelector<HTMLElement>('#app');
  if (root) {
    new DoomsdayApp(root);
  }
}

void bootstrap();
