import { BookOpen, Globe, Inbox, Sparkles } from 'lucide-react';
import { getPlatform } from '../../platform/runtime';

export type PrimaryWorkspaceArea = 'agent' | 'knowledge' | 'captures' | 'blog';

export function workspaceAreas() {
  return [
    { area: 'agent' as const, href: '/agent', label: 'Agent', icon: Sparkles },
    {
      area: 'knowledge' as const,
      href: getPlatform().kind === 'mobile' ? '/?home=knowledge' : '/',
      label: '知识库',
      icon: BookOpen,
    },
    { area: 'captures' as const, href: '/captures', label: '收集箱', icon: Inbox },
    { area: 'blog' as const, href: '/publishing', label: '博客', icon: Globe },
  ];
}
