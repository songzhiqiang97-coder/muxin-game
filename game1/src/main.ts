import './render/styles.css';
import { loadStaticBalanceConfig } from './core/balance';
import { TempleApp } from './render/ui';

async function bootstrap() {
  await loadStaticBalanceConfig();
  const appRoot = document.getElementById('app');
  if (appRoot) {
    new TempleApp(appRoot);
  }
}

void bootstrap();
