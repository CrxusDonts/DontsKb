import { House, Inbox, Sparkles } from 'lucide-react';
import { getPlatform } from '../../platform/runtime';

export type PrimaryWorkspaceArea = 'knowledge' | 'captures' | 'agent';

export function workspaceAreas() {
  return [
    {
      area: 'knowledge' as const,
      href: getPlatform().kind === 'mobile' ? '/?home=knowledge' : '/',
      label: '首页',
      icon: House,
    },
    { area: 'captures' as const, href: '/captures', label: '收集箱', icon: Inbox },
    { area: 'agent' as const, href: '/agent', label: 'Agent', icon: Sparkles },
  ];
}

export function mobileWorkspaceAreas() {
  return [
    { area: 'captures' as const, href: '/captures', label: '收集箱', icon: Inbox },
    { area: 'agent' as const, href: '/agent', label: 'Agent', icon: Sparkles },
    { area: 'knowledge' as const, href: '/?home=knowledge', label: '首页', icon: House },
  ];
}
