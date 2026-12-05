import { House, Inbox, Sparkles } from 'lucide-react';

export type PrimaryWorkspaceArea = 'knowledge' | 'captures' | 'agent';

export function workspaceAreas() {
  return [
    { area: 'knowledge' as const, href: '/', label: '首页', icon: House },
    { area: 'captures' as const, href: '/captures', label: '收集箱', icon: Inbox },
    { area: 'agent' as const, href: '/agent', label: 'Agent', icon: Sparkles },
  ];
}

export function mobileWorkspaceAreas() {
  return workspaceAreas();
}
