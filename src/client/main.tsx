import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { setUpPwa } from './pwa';
import { unlockSoundOnFirstGesture } from './sound';
import './styles/base.css';
import './styles/cards.css';
import './styles/screens.css';

unlockSoundOnFirstGesture();
setUpPwa();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
