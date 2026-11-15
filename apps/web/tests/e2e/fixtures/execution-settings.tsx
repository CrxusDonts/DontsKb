import { createRoot } from 'react-dom/client';
import { ExecutionSettingsPanel } from '../../../src/features/personal-agent/settings/execution-settings';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const values = { activeMillis: 3600000, modelRequests: 128, toolCalls: 512, outputTokens: 1048576 };
const result = {
  revision: 1,
  requested: values,
  effective: values,
  deploymentBounds: { activeMillis: 14400000, modelRequests: 512, toolCalls: 2048, outputTokens: 4194304 },
  limitedFields: [],
};
let failed = false;
const api = {
  get: async () => {
    if (location.search.includes('loading')) return new Promise<typeof result>(() => {});
    if (location.search.includes('error') && !failed) {
      failed = true;
      throw Error('synthetic');
    }
    return result;
  },
  put: async () => result,
};
createRoot(document.getElementById('root')!).render(
  <main className="mx-auto max-w-[640px] bg-kb-surface p-5 text-kb-fg">
    <ExecutionSettingsPanel api={api} scope="synthetic" />
  </main>,
);
