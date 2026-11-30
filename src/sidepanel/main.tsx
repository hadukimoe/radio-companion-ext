import React from 'react';
import ReactDOM from 'react-dom/client';
import { ensureTemporal } from '../shared/temporal';
import { App } from './App';
import './styles.css';

async function bootstrap(): Promise<void> {
  await ensureTemporal();
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void bootstrap();
