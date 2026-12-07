import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './app/App';
import { eventPluginsReady } from './events/registry';
import './app/App.css';

// Event screens built in only for tests are loaded before the first render.
void eventPluginsReady().finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
