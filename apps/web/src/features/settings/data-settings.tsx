import { Button } from '@dontskb/ui/kit/button';
import { Toaster, toast } from '@dontskb/ui/kit/toaster';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Upload } from 'lucide-react';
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
      <SettingsGroup title="导入">
        <SettingsRow
          label="导入 Markdown"
          description="导入 Markdown 文件、目录或 DontsKb 导出包，提交前先预览。"
          control={
            <Button size="sm" onClick={() => setImportOpen(true)}>
              <Upload size={16} aria-hidden="true" />
              导入…
            </Button>
          }
        />
      </SettingsGroup>
      <SettingsGroup title="导出">
        <SettingsRow
          label="导出 Markdown 与附件"
          description="选择页面并下载可迁移的 ZIP，附件与页面结构一并保留。导出不包含服务器完整备份。"
          control={
            <Button size="sm" onClick={() => setExportOpen(true)}>
              <Download size={16} aria-hidden="true" />
              导出…
            </Button>
          }
        />
      </SettingsGroup>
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
