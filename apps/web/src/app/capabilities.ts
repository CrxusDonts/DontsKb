/** Explicit migration boundary. Deferred Agent code must not initialize sessions or issue legacy API calls. */
export const backendCapabilities = { agent: false } as const;

/** Stage acceptance is opt-in in local Vite only; production stays closed. */
export function personalAgentEnabled() {
  return backendCapabilities.agent || (import.meta.env.DEV && import.meta.env.VITE_AGENT_PREVIEW === 'true');
}

/** Retired Pi/Nest request paths never follow the new Agent rollout switch. */
export const legacyAgentEnabled = false;
