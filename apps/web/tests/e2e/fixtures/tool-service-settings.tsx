import { BackendApiError } from '@dontskb/api-client';
import { createRoot } from 'react-dom/client';
import { ToolServiceSettingsPanel } from '../../../src/features/settings/tool-service-settings';
import type {
  ToolServiceProvider,
  ToolServiceSettings,
  ToolServiceSettingsApi,
} from '../../../src/features/settings/tool-service-settings-api';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const values = new Map<ToolServiceProvider, ToolServiceSettings>();
const defaults = (provider: ToolServiceProvider): ToolServiceSettings => ({
  provider,
  revision: 0,
  enabled: false,
  credentialConfigured: false,
  templateId: null,
  credentialStorageReady: true,
  available: false,
  allowInternet: false,
});
let fail = new URLSearchParams(location.search).get('failure');
const api: ToolServiceSettingsApi = {
  get: async provider => values.get(provider) ?? defaults(provider),
  put: async (provider, body) => {
    if (fail) {
      const failure = fail;
      fail = null;
      if (failure === 'conflict') {
        values.set(provider, { ...defaults(provider), revision: 3 });
        throw new BackendApiError(409, 'revision_conflict', 'synthetic');
      }
      throw new Error('synthetic offline');
    }
    const previous = values.get(provider) ?? defaults(provider);
    const result: ToolServiceSettings = {
      provider,
      revision: previous.revision + 1,
      enabled: body.enabled,
      credentialConfigured: body.clearCredential ? false : !!body.apiKey || previous.credentialConfigured,
      templateId: body.templateId ?? null,
      credentialStorageReady: true,
      available:
        !body.clearCredential &&
        (!!body.apiKey || previous.credentialConfigured) &&
        (provider !== 'e2b' || !!body.templateId),
      allowInternet: provider === 'e2b' && !body.clearCredential ? !!body.allowInternet : false,
    };
    values.set(provider, result);
    return result;
  },
};
createRoot(document.getElementById('root')!).render(
  <main className="mx-auto max-w-[680px] bg-kb-surface p-5 text-kb-fg">
    <p className="mb-4 text-xs text-kb-fg-muted">隔离 UI fixture：仅验证交互，不连接真实 Tavily / E2B。</p>
    <ToolServiceSettingsPanel api={api} scope="synthetic" />
  </main>,
);
