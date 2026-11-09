import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { router } from './app/app';
import { AppProviders } from './app/providers';
import { applyTheme } from './app/theme';
import './styles/tailwind.css';
import './features/editor/editor-content.css';
import './styles/tokens.css';
import './styles/base.css';

// 首帧前应用主题偏好，避免浅色闪烁
applyTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>
  </StrictMode>,
);
