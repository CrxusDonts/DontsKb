import { RouterProvider } from '@tanstack/react-router';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { router } from './app/app';
import { createNativeActionHandler } from './app/native-actions';
import { AppProviders } from './app/providers';
import { applyTheme } from './app/theme';
import { platformAppActions } from './platform/app-actions';
import './styles/tailwind.css';
import './features/editor/editor-content.css';
import './styles/tokens.css';
import './styles/base.css';

function PlatformActions() {
  useEffect(
    () =>
      platformAppActions.register(
        createNativeActionHandler({
          navigate: options =>
            'href' in options ? router.navigate({ href: options.href }) : router.navigate({ to: options.to }),
          history: router.history,
          get state() {
            return router.state;
          },
        }),
      ),
    [],
  );
  return null;
}

// 首帧前应用主题偏好，避免浅色闪烁
applyTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProviders>
      <RouterProvider router={router} />
      <PlatformActions />
    </AppProviders>
  </StrictMode>,
);
