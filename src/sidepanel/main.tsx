import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { loadSettings } from '../shared/settings';
import { installSyncHook } from '../data/sync';
import { vault } from '../data/crypto';

void loadSettings().then((s) => {
  vault.setIdleMinutes(s.vaultAutoLockMinutes);
  installSyncHook();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
