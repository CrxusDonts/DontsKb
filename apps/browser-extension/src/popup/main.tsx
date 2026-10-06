import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import './popup.css';
document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
