import { createContext, useContext } from 'react';

// Approval inspection must not execute HTML as a side effect of opening a proposal.
const HtmlPreviewPolicy = createContext<'automatic' | 'manual'>('automatic');
export const HtmlPreviewPolicyProvider = HtmlPreviewPolicy.Provider;
export const useHtmlPreviewPolicy = () => useContext(HtmlPreviewPolicy);
