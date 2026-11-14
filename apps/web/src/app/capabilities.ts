/** Agent 尚未启用时，不初始化会话或调用旧接口。 */
export const backendCapabilities = { agent: false } as const;

/** Stage acceptance is opt-in in local Vite only; production stays closed. */
export function personalAgentEnabled() {
  return backendCapabilities.agent || (import.meta.env.DEV && import.meta.env.VITE_AGENT_PREVIEW === 'true');
}

/** Retired Pi/Nest request paths never follow the new Agent rollout switch. */
export const legacyAgentEnabled = false;
