import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { AppProviders } from './app/providers';
import { router } from './app/app';
import { applyTheme } from './app/theme';
import './styles/tailwind.css';
import './features/editor/editor.css';
import './styles/tokens.css';
import './styles/workspace.css';

// 首帧前应用主题偏好，避免浅色闪烁
applyTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>
  </StrictMode>,
);
