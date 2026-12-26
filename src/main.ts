import './render/styles.css';
import { TempleApp } from './render/ui';

const appRoot = document.getElementById('app');
if (appRoot) {
  new TempleApp(appRoot);
}
