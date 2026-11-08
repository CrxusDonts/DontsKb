import { ArrowLeftIcon, DownloadSimpleIcon, UploadSimpleIcon } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { personalAgentEnabled } from '../../app/capabilities';
import { Button } from '../../ui/button';
import { BlogSettings } from '../blog/blog-settings';
import { useDocumentApi } from '../documents/use-document';
import { ExportDialog } from '../exports/export-dialog';
import { ImportDialog } from '../imports/import-dialog';
import { PersonalAgentSettings } from '../personal-agent/agent-settings-page';
import { WorkspaceAppFrame } from '../workspace/workspace-app-frame';
import { DeviceSessionsSection } from './device-sessions';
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
  onAgentTabChange,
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
  const available = (value: SettingsSection) => (value === 'Agent' && !personalAgentEnabled() ? '通用' : value);
  const [section, setSection] = useState<SettingsSection>(available(initialSection));
  useEffect(() => setSection(available(initialSection)), [initialSection]);
  const [blogVisited, setBlogVisited] = useState(initialSection === '博客');
  useEffect(() => {
    if (section === '博客') setBlogVisited(true);
  }, [section]);
  const workspace = useRef<HTMLElement>(null);
  const [importOpen, setImportOpen] = useState(false),
    [exportOpen, setExportOpen] = useState(false),
    [transferNotice, setTransferNotice] = useState('');
  return (
    <WorkspaceAppFrame active="settings" onNavigate={href => void navigate({ href })}>
      <main className="settings-workspace" ref={workspace}>
        <header className="settings-topbar">
          <a
            className="settings-return"
            href={returnTo}
            onClick={event => {
              if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                event.preventDefault();
                void navigate({ href: returnTo });
              }
            }}
          >
            <ArrowLeftIcon size={18} aria-hidden="true" />
            {returnTo === '/agent' ? '返回 Agent' : '返回工作区'}
          </a>
          <span className="settings-topbar-location">
            设置与偏好 <span aria-hidden="true">/</span> <strong>{section}</strong>
          </span>
          <span className="settings-topbar-brand">DontsKb</span>
        </header>
        <div className="settings-page" data-settings-section={section}>
          <SettingsNavigation
            value={section}
            onChange={name => {
              if (onSectionChange) onSectionChange(name);
              else setSection(name);
              if (workspace.current) workspace.current.scrollTop = 0;
            }}
          />
          <section className="settings-main">
            <header className="settings-header">
              <div className="min-w-0">
                <h1 className="settings-section-title">{section === '通用' ? '外观与阅读' : section}</h1>
                <p className="settings-section-description">
                  {section === '通用'
                    ? '为阅读和写作，留出适合自己的空间。'
                    : section === 'Agent'
                      ? '管理记忆、服务连接与会话授权。'
                      : section === '数据管理'
                        ? '在工作区与文件之间迁移内容，提交前始终可以预览。'
                        : section === '连接与授权'
                          ? '查看并管理终端访问工作区的权限。'
                          : '从工作区到公开站点，管理每一次发布。'}
                </p>
              </div>
            </header>
            {section === 'Agent' && personalAgentEnabled() ? (
              <PersonalAgentSettings
                tab={agentTab}
                conversation={conversation}
                onTabChange={onAgentTabChange}
                close={() => void navigate({ href: returnTo })}
              />
            ) : null}
            {section === '通用' && <SettingsPreferences />}
            {section === '数据管理' && (
              <div className="settings-transfer-grid">
                <section className="settings-card">
                  <div className="settings-transfer-main">
                    <UploadSimpleIcon size={24} aria-hidden="true" className="text-accent" />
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
                    <DownloadSimpleIcon size={24} aria-hidden="true" className="text-accent" />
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
            {section === '连接与授权' && <DeviceSessionsSection />}
            {blogVisited && (
              <div hidden={section !== '博客'}>
                <BlogSettings />
              </div>
            )}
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
      </main>
    </WorkspaceAppFrame>
  );
}
