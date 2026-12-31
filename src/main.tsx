import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { loadConfig, syncDesktopServerConfig } from './store/config';
import './index.css';

async function bootstrap(): Promise<void> {
  // Prime Electron main-process WAF header & CORS hooks before any React view fires initial requests.
  await syncDesktopServerConfig(loadConfig());

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void bootstrap();
