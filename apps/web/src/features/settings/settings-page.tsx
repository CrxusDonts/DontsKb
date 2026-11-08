import { Button } from '@dontskb/ui/kit/button';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Download, Upload, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { personalAgentEnabled } from '../../app/capabilities';
import { BlogSettings } from '../blog/blog-settings';
import { useDocumentApi } from '../documents/use-document';
import { ExportDialog } from '../exports/export-dialog';
import { ImportDialog } from '../imports/import-dialog';
import { PersonalAgentSettings } from '../personal-agent/agent-settings-page';
import { WorkspaceAppFrame } from '../workspace/workspace-app-frame';
import { ConnectionsSettings } from './connections-settings';
import { DeviceSessionsSection } from './device-sessions';
import { settingsCategories } from './settings-categories';
import { SettingsSectionHeader } from './settings-layout';
import { SettingsNavigation, type SettingsSection } from './settings-navigation';
import { SettingsPreferences } from './settings-preferences';
import type { AgentSettingsTab } from './settings-search';
import './settings-page.css';
export function SettingsPage({
  initialSection = '通用',
  agentTab,
  conversation,
  returnTo = '/',
  onSectionChange,
}: {
  initialSection?: SettingsSection;
  agentTab?: AgentSettingsTab | undefined;
  conversation?: string | undefined;
  returnTo?: string | undefined;
  onSectionChange?: ((section: SettingsSection) => void) | undefined;
  onAgentTabChange?: ((tab: AgentSettingsTab) => void) | undefined;
} = {}) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const documentApi = useDocumentApi();
  const available = (value: SettingsSection) =>
    settingsCategories.find(category => category.label === value)?.visible() ? value : '通用';
  const [section, setSection] = useState<SettingsSection>(available(initialSection));
  useEffect(() => setSection(available(initialSection)), [initialSection]);
  const content = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [section]);
  const [blogVisited, setBlogVisited] = useState(initialSection === '博客');
  useEffect(() => {
    if (section === '博客') setBlogVisited(true);
  }, [section]);
  const category = settingsCategories.find(category => category.label === section)!;
  const [importOpen, setImportOpen] = useState(false),
    [exportOpen, setExportOpen] = useState(false),
    [transferNotice, setTransferNotice] = useState('');
  return (
    <WorkspaceAppFrame active="settings" onNavigate={href => void navigate({ href })}>
      <section aria-label="设置" className="flex min-h-0 min-w-0 flex-1 flex-col bg-kb-surface font-kb-ui text-kb-fg">
        <header className="box-border flex h-[46px] shrink-0 items-center justify-between border-0 border-b border-solid border-kb-line px-4">
          <span className="font-semibold">设置</span>
          <Button asChild variant="ghost" size="sm" className="text-kb-fg-muted">
            <a
              href={returnTo}
              onClick={event => {
                if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                  event.preventDefault();
                  void navigate({ href: returnTo });
                }
              }}
            >
              <X size={16} aria-hidden="true" />
              返回
            </a>
          </Button>
        </header>
        <div className="flex min-h-0 min-w-0 flex-1 max-[840px]:flex-col" data-settings-section={section}>
          <SettingsNavigation
            value={section}
            onChange={name => {
              if (onSectionChange) onSectionChange(name);
              else setSection(name);
            }}
          />
          <section ref={content} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-8 py-5.5 max-[840px]:px-5">
            <div className="max-w-[640px]">
              <SettingsSectionHeader title={category.label} description={category.description} />
              {section === 'Agent' && personalAgentEnabled() && (
                <PersonalAgentSettings conversation={conversation} close={() => void navigate({ href: returnTo })} />
              )}
              {section === '连接与授权' && personalAgentEnabled() && (
                <ConnectionsSettings
                  conversation={conversation}
                  focusPermissions={agentTab === 'permissions'}
                  close={() => void navigate({ href: returnTo })}
                />
              )}
              {section === '通用' && <SettingsPreferences />}
              {section === '数据管理' && (
                <div className="settings-transfer-grid">
                  <section className="settings-card">
                    <div className="settings-transfer-main">
                      <Upload size={24} aria-hidden="true" className="text-kb-primary" />
                      <div>
                        <h3>导入 Markdown</h3>
                        <p>导入 Markdown 文件、目录或 DontsKb 导出包，提交前先预览。</p>
                      </div>
                      <Button
                        type="button"
                        className="min-h-11"
                        onClick={() => {
                          setTransferNotice('');
                          setImportOpen(true);
                        }}
                      >
                        选择要导入的内容
                      </Button>
                    </div>
                    <p className="settings-transfer-help">选择文件 → 检查预览 → 确认导入</p>
                  </section>
                  <section className="settings-card">
                    <div className="settings-transfer-main">
                      <Download size={24} aria-hidden="true" className="text-kb-primary" />
                      <div>
                        <h3>导出 Markdown 与附件</h3>
                        <p>选择页面并下载可迁移的 ZIP，附件与页面结构一并保留。</p>
                      </div>
                      <Button
                        type="button"
                        className="min-h-11"
                        onClick={() => {
                          setTransferNotice('');
                          setExportOpen(true);
                        }}
                      >
                        选择要导出的页面
                      </Button>
                    </div>
                    <p className="settings-transfer-help">导出用于内容迁移与离线阅读，不包含服务器完整备份。</p>
                  </section>
                  <p className="min-h-6 text-sm text-muted" role="status">
                    {transferNotice}
                  </p>
                </div>
              )}
              {section === '设备与会话' && <DeviceSessionsSection />}
              {blogVisited && (
                <div hidden={section !== '博客'}>
                  <BlogSettings />
                </div>
              )}
            </div>
          </section>
          {importOpen ? (
            <ImportDialog
              open
              onClose={() => setImportOpen(false)}
              onImported={documents => {
                setImportOpen(false);
                setTransferNotice(`已导入 ${documents.length} 个页面`);
                void cache.invalidateQueries({ queryKey: ['document-tree'] });
              }}
            />
          ) : null}
          {exportOpen ? (
            <ExportDialog
              treeApi={documentApi}
              onClose={() => setExportOpen(false)}
              onExported={count => {
                setExportOpen(false);
                setTransferNotice(`已导出 ${count} 个页面`);
              }}
            />
          ) : null}
        </div>
      </section>
    </WorkspaceAppFrame>
  );
}
