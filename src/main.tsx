import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { debugStore } from './debug/DebugStore';
import { App } from './App';
import './ui/styles.css';

debugStore.install();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
