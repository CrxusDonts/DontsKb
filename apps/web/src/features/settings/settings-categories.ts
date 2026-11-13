import {
  Cpu,
  Database,
  Globe,
  Keyboard,
  type LucideIcon,
  MonitorSmartphone,
  Plug,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { personalAgentEnabled } from '../../app/capabilities';

export type SettingsSlug =
  | 'general'
  | 'agent'
  | 'models'
  | 'data'
  | 'connections'
  | 'blog'
  | 'devices'
  | 'trash'
  | 'shortcuts';
export interface SettingsCategory {
  slug: SettingsSlug;
  label: string;
  description: string;
  icon: LucideIcon;
  visible: () => boolean;
}
const alwaysVisible = () => true;
export const settingsCategories = [
  {
    slug: 'general',
    label: '通用',
    description: '外观偏好会自动保存，并在你的其他设备上恢复。',
    icon: SlidersHorizontal,
    visible: alwaysVisible,
  },
  {
    slug: 'agent',
    label: 'Agent',
    description: '管理 Agent 的长期记忆。',
    icon: Sparkles,
    visible: personalAgentEnabled,
  },
  {
    slug: 'models',
    label: '模型服务',
    description: '配置 Responses 模型服务。API Key 仅在服务端加密保存。',
    icon: Cpu,
    visible: personalAgentEnabled,
  },
  {
    slug: 'data',
    label: '数据管理',
    description: '导入或导出 Markdown 与附件。导出不包含服务器完整备份。',
    icon: Database,
    visible: alwaysVisible,
  },
  {
    slug: 'connections',
    label: '连接与授权',
    description: '管理 Agent 可以使用的服务连接，以及哪些对话可以写入收集箱。',
    icon: Plug,
    visible: personalAgentEnabled,
  },
  {
    slug: 'blog',
    label: '博客',
    description: '编辑公开站点资料，管理已发布的文章与标签。',
    icon: Globe,
    visible: alwaysVisible,
  },
  {
    slug: 'devices',
    label: '设备与会话',
    description: '查看并撤销已登录的 CLI 与浏览器扩展。',
    icon: MonitorSmartphone,
    visible: alwaysVisible,
  },
  {
    slug: 'trash',
    label: '回收站',
    description: '恢复移入回收站的页面与收集卡片。',
    icon: Trash2,
    visible: alwaysVisible,
  },
  { slug: 'shortcuts', label: '快捷键', description: '常用的键盘操作。', icon: Keyboard, visible: alwaysVisible },
] as const satisfies readonly SettingsCategory[];
export type SettingsSection = (typeof settingsCategories)[number]['label'];
