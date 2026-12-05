import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/i18n';
import { App } from './App';
import './index.css';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { Onboarding } from '@/ui/Onboarding';
import { registerServiceWorker } from '@/ui/pwa';
import { ThemeController } from '@/ui/ThemeController';
import { Toaster } from '@/ui/toast';

registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeController />
      <App />
      <Onboarding />
      <Toaster />
    </ErrorBoundary>
  </StrictMode>,
);
