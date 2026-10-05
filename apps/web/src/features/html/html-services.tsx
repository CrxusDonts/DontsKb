import { createContext, useContext } from 'react';
import type { AssetApi } from '../assets/asset-api';

export interface HtmlServices {
  workspaceId: string;
  documentId: string;
  assetApi: AssetApi;
  onPending?: (blockId: string, pending: boolean) => void;
  excludedOrigins?: readonly string[];
}

export const HtmlServicesContext = createContext<HtmlServices | null>(null);
export const HtmlServicesProvider = HtmlServicesContext.Provider;
export function useHtmlServices() {
  return useContext(HtmlServicesContext);
}
