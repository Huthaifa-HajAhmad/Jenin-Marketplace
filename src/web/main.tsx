import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, defaultQueryClient } from '@web/App';
import { bootstrapHomeLoad } from '@web/lib/prefetch-home';
import '@web/lib/fonts.css';
import '@web/index.css';

void bootstrapHomeLoad(defaultQueryClient);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if ('serviceWorker' in navigator && window.isSecureContext) {
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}
