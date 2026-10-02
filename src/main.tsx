import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/i18n';
import '@/theme/tokens.css';
import { App } from '@/app/App';

document.documentElement.classList.add('theme-cyberpunk', 'scanlines');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
