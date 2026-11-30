import React from 'react';
import ReactDOM from 'react-dom/client';
import { ensureTemporal } from '../shared/temporal';
import '../sidepanel/styles.css';
import { OptionsApp } from './OptionsApp';

async function bootstrap(): Promise<void> {
  await ensureTemporal();
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <OptionsApp />
    </React.StrictMode>,
  );
}

void bootstrap();
