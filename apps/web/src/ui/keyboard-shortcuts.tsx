import { Kbd } from '@dontskb/ui/kit/kbd';
import { personalAgentEnabled } from '../app/capabilities';
import { SettingsGroup } from '../features/settings/settings-layout';

export const shortcutGroups = [
  {
    title: '写作',
    shortcuts: [
      ['Mod + B', '加粗'],
      ['Mod + I', '斜体'],
      ['Mod + U', '下划线'],
      ['Mod + Shift + S', '删除线'],
      ['Mod + E', '行内代码'],
      ['Mod + Shift + H', '高亮'],
      ['Mod + Z', '撤销'],
      ['Mod + Shift + Z', '重做'],
      ['Mod + F', '查找替换'],
      ['/', '行首 / 插入'],
      ['', '选中文字出现格式工具条'],
      ['[[', '链接工作区页面'],
      ['Mod + A', '逐级全选：当前块 → 父块 → 正文'],
    ],
  },
  {
    title: '块操作',
    shortcuts: [
      ['Escape', '切换当前块选择 / 返回文字编辑'],
      ['Shift + ↑ / ↓', '块选择中扩展选区'],
      ['Mod + Shift + ↑ / ↓', '向上 / 向下移动块'],
      ['Tab / Shift + Tab', '增加 / 减少块缩进（表格与代码块除外）'],
      ['Mod + Enter', '退出代码块'],
    ],
  },
  {
    title: '导航',
    shortcuts: [
      ['Mod + K', '命令面板'],
      ['Mod + J', 'Agent 面板'],
      ['Mod + Shift + I', '详情'],
      ['Mod + \\', '折叠侧栏'],
      ['Mod + /', '快捷键'],
      ['↑ / ↓', '在页面树、搜索或插入菜单中选择'],
      ['← / →', '在页面树中折叠 / 展开'],
      ['Enter', '打开选中页面或应用菜单命令'],
      ['F6 / Shift + F6', '切换页面树、正文与打开的辅助面板'],
      ['Tab / Shift + Tab', '移动界面焦点'],
      ['Escape', '关闭当前弹层'],
    ],
  },
] as const;

export function KeyboardShortcutsContent() {
  const mac = /Mac|iPhone|iPad|iPod/i.test(
    (navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData?.platform ?? navigator.userAgent,
  );
  return (
    <>
      {shortcutGroups.map(group => (
        <SettingsGroup key={group.title} title={group.title}>
          <dl className="m-0">
            {group.shortcuts
              .filter(([, action]) => action !== 'Agent 面板' || personalAgentEnabled())
              .map(([keys, action]) => (
                <div
                  key={action}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-0 border-b border-solid border-kb-line px-3.5 py-2.75 last:border-b-0"
                >
                  <dt className="text-[13px]">{action}</dt>
                  {keys && (
                    <dd className="m-0 flex items-center gap-1">
                      {keys
                        .replaceAll('Mod', mac ? '⌘' : 'Ctrl')
                        .replaceAll('Shift', mac ? '⇧' : 'Shift')
                        .split(' + ')
                        .map((key, i) => (
                          <Kbd key={`${i}:${key}`}>{key}</Kbd>
                        ))}
                    </dd>
                  )}
                </div>
              ))}
          </dl>
        </SettingsGroup>
      ))}
    </>
  );
}
