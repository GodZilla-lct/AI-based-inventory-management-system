import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './auth/AuthContext';
import { MoodProvider } from './theme';
import App from './App';
// Fonts are bundled with the app (Latin subset only), so no page load contacts Google Fonts.
import '@fontsource/instrument-sans/latin-400.css';
import '@fontsource/instrument-sans/latin-500.css';
import '@fontsource/instrument-sans/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './tailwind.css';
import './styles.css';

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true } } });
// Reference data that rarely changes is reused for 5 minutes instead of refetched on every screen.
// Stock, sales, payments and balances keep the short default above and are never cached for long.
qc.setQueryDefaults(['locations'], { staleTime: 5 * 60_000 });
qc.setQueryDefaults(['categories'], { staleTime: 5 * 60_000 });

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <MoodProvider>
      <QueryClientProvider client={qc}>
        <BrowserRouter>
          <AuthProvider><App /></AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </MoodProvider>
  </StrictMode>,
);
