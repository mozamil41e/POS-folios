import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// The fonts are part of the site (R4.5): no request to Google, and no change
// of letters while the page opens on a slow line. The weights the screens use;
// each file holds the Arabic and Latin letters, fetched as a page needs them.
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/500.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import App from './App.tsx';
import './index.css';

// StrictMode runs effects twice in development only, to bring out code that
// is not safe to run again (R4.5); production renders once.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
