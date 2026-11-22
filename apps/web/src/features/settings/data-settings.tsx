import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { Toaster, toast } from '@dontskb/ui/kit/toaster';
import { useQueryClient } from '@tanstack/react-query';
import { Download, FileText, FolderArchive, ShieldAlert, Upload } from 'lucide-react';
import { useState } from 'react';
import { useDocumentApi } from '../documents/use-document';
import { ExportDialog } from '../exports/export-dialog';
import { ImportDialog } from '../imports/import-dialog';
import { SettingsGroup, SettingsRow } from './settings-layout';

export function DataSettings() {
  const cache = useQueryClient();
  const documentApi = useDocumentApi();
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  return (
    <>
      <Toaster />
      <div className="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <SettingsGroup
          title="导入"
          icon={<Upload size={15} />}
          className="mb-0 flex flex-col"
          footer={
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="neutral">Markdown</Badge>
              <Badge tone="neutral">HTML</Badge>
              <Badge tone="neutral">ZIP 目录包</Badge>
            </div>
          }
        >
          <SettingsRow
            label="导入 Markdown"
            description="导入 Markdown 文件、目录或 DontsKb 导出包，提交前先预览。"
            control={
              <Button size="sm" variant="primary" onClick={() => setImportOpen(true)}>
                <Upload size={15} aria-hidden="true" />
                导入…
              </Button>
            }
          >
            <div className="flex items-center gap-1.5 text-[11.5px] text-kb-fg-faint">
              <FileText size={13} aria-hidden="true" />
              <span>支持保留现有页面树层级结构与附件</span>
            </div>
          </SettingsRow>
        </SettingsGroup>
        <SettingsGroup
          title="导出"
          icon={<Download size={15} />}
          className="mb-0 flex flex-col"
          footer={
            <div className="flex items-center gap-1.5 text-[11.5px] text-kb-fg-faint">
              <ShieldAlert size={13} className="shrink-0" aria-hidden="true" />
              <span>仅用于内容迁移；服务器完整备份请使用运维备份流程。</span>
            </div>
          }
        >
          <SettingsRow
            label="导出 Markdown 与附件"
            description="选择页面并下载可迁移的 ZIP，附件与页面结构一并保留。导出不包含服务器完整备份。"
            control={
              <Button size="sm" onClick={() => setExportOpen(true)}>
                <Download size={15} aria-hidden="true" />
                导出…
              </Button>
            }
          >
            <div className="flex items-center gap-1.5 text-[11.5px] text-kb-fg-faint">
              <FolderArchive size={13} aria-hidden="true" />
              <span>自动打包关联图片与文件资源</span>
            </div>
          </SettingsRow>
        </SettingsGroup>
      </div>
      {importOpen && (
        <ImportDialog
          open
          onClose={() => setImportOpen(false)}
          onImported={() => {
            setImportOpen(false);
            void cache.invalidateQueries({ queryKey: ['document-tree'] });
          }}
        />
      )}
      {exportOpen && (
        <ExportDialog
          treeApi={documentApi}
          onClose={() => setExportOpen(false)}
          onExported={count => {
            setExportOpen(false);
            toast.success(`已导出 ${count} 个页面`);
          }}
        />
      )}
    </>
  );
}
