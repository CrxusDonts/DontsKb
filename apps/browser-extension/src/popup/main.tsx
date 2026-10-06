import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import './popup.css';
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => {
  document.documentElement.dataset.theme = systemTheme.matches ? 'dark' : 'light';
};
applyTheme();
systemTheme.addEventListener('change', applyTheme);
const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
