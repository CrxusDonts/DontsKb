import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';
import { createAppRouter } from '../../../src/app/app';
import { AppProviders } from '../../../src/app/providers';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const history = createMemoryHistory({ initialEntries: ['/', '/settings?section=blog&tab=site'], initialIndex: 1 });
const router = createAppRouter({ history, sessionAuth: { hasSession: async () => true } });
Object.assign(window, { fixtureRouter: router });
createRoot(document.getElementById('root')!).render(
  <AppProviders>
    <RouterProvider router={router} />
  </AppProviders>,
);
