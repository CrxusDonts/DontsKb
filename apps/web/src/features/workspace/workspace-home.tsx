import {
  ArrowRightIcon,
  ClockCounterClockwiseIcon,
  FileTextIcon,
  FolderOpenIcon,
  NotePencilIcon,
  SquaresFourIcon,
  SunIcon,
  TrayIcon,
  UploadSimpleIcon,
} from '@phosphor-icons/react';
import type { RefObject } from 'react';
import { Button } from '../../ui/button';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { useAccountId } from '../auth/account-scope';
import { useDocumentDisplayTitle } from '../navigation/document-display-title';
import { type NavigationApi, useDocumentNavigation } from '../navigation/use-document-navigation';
import { documentAncestors } from './document-breadcrumbs';
import { type DocumentTreeItem, orderDocumentTreeSiblings } from './document-tree';

interface WorkspaceHomeProps {
  items: readonly DocumentTreeItem[];
  pending: boolean;
  error: Error | null;
  retry: () => void;
  creating: boolean;
  createError?: string | null | undefined;
  onCreate: () => void;
  onImport: () => void;
  importTrigger: RefObject<HTMLButtonElement | null>;
  onOpenDocument: (id: string) => void | Promise<void>;
  onOpenCaptures: () => void;
  navigationApi?: NavigationApi | undefined;
}

export function WorkspaceHome({
  items,
  pending,
  error,
  retry,
  creating,
  createError,
  onCreate,
  onImport,
  importTrigger,
  onOpenDocument,
  onOpenCaptures,
  navigationApi,
}: WorkspaceHomeProps) {
  const accountId = useAccountId();
  const workspaceId = accountId ?? items[0]?.ownerId ?? items[0]?.workspaceId;
  const displayTitle = useDocumentDisplayTitle();
  const navigation = useDocumentNavigation(workspaceId, true, navigationApi);
  const roots = orderDocumentTreeSiblings(items.filter(item => item.parentId === null));
  const activeIds = new Set(items.map(item => item.id));
  const recent = navigation.recent.filter(item => activeIds.has(item.documentId)).slice(0, 6);
  const empty = !pending && !error && items.length === 0;

  return (
    <div className="workspace-home-state">
      <div className="workspace-home-location">
        <span>
          <SquaresFourIcon size={15} aria-hidden="true" /> 工作区起始 <span aria-hidden="true">/</span> 个人空间
        </span>
      </div>
      <section className="workspace-home-intro" aria-labelledby="workspace-home-title">
        <div className="workspace-home-greeting">
          <div>
            <div className="workspace-home-eyebrow">
              <SunIcon size={15} aria-hidden="true" /> YOUR SPACE · YOUR IDEAS
            </div>
            <h1 id="workspace-home-title">今天想从哪里开始？</h1>
            <p>写下新的思考，继续已有的文章，或整理刚刚收集的素材。</p>
          </div>
          <span className="workspace-home-greeting-icon" aria-hidden="true">
            <NotePencilIcon size={26} />
          </span>
        </div>
        <div className="workspace-home-actions">
          <Button variant="primary" busy={creating} disabled={creating} onClick={onCreate}>
            <NotePencilIcon size={18} aria-hidden="true" />
            {creating ? '正在创建…' : empty ? '新建第一页' : '新建文章'}
          </Button>
          <Button ref={importTrigger} onClick={onImport}>
            <UploadSimpleIcon size={18} aria-hidden="true" /> 从 Markdown 导入
          </Button>
        </div>
        {createError && (
          <p role="alert" className="text-sm text-danger">
            {createError}
          </p>
        )}
        <a
          className="workspace-home-capture"
          href="/captures"
          onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onOpenCaptures();
          }}
        >
          <span className="workspace-home-capture-icon">
            <TrayIcon size={23} aria-hidden="true" />
          </span>
          <span>
            <strong>整理收集箱</strong>
            <span>把零散的链接、摘录和速记整理成文章。</span>
          </span>
          <span className="workspace-home-capture-action">
            进入整理 <ArrowRightIcon size={16} aria-hidden="true" />
          </span>
        </a>
      </section>

      {pending ? (
        <LoadingPlaceholder label="正在加载工作区页面" list compact />
      ) : error ? (
        <div role="alert" className="workspace-home-message">
          <p>工作区页面暂时无法加载。</p>
          <Button onClick={retry}>重试加载页面</Button>
        </div>
      ) : empty ? (
        <section className="workspace-home-message">
          <FolderOpenIcon size={28} aria-hidden="true" />
          <h2>你的知识库，从这里生长。</h2>
          <p>新建第一页，或导入已有 Markdown。文章会出现在左侧页面树中，之后可以用子页面和标签整理。</p>
        </section>
      ) : (
        <>
          <section className="workspace-home-section" aria-labelledby="workspace-recent-heading">
            <div className="workspace-home-section-heading">
              <h2 id="workspace-recent-heading">
                <ClockCounterClockwiseIcon size={20} aria-hidden="true" /> 最近访问
              </h2>
              <span>继续上次的阅读与写作</span>
            </div>
            {navigation.isLoading ? (
              <LoadingPlaceholder label="正在加载最近访问" list compact />
            ) : navigation.error ? (
              <div role="alert" className="workspace-home-inline-message">
                最近访问暂时无法加载。
                <Button variant="ghost" onClick={navigation.retry}>
                  重试最近访问
                </Button>
              </div>
            ) : recent.length === 0 ? (
              <p className="workspace-home-inline-message">打开一篇文章后，可以在这里继续。</p>
            ) : (
              <ul className="workspace-home-recent-grid">
                {recent.map(item => (
                  <li key={item.documentId}>
                    <button
                      type="button"
                      className="workspace-home-document"
                      onClick={() => void onOpenDocument(item.documentId)}
                    >
                      <span className="workspace-home-document-path">
                        <span aria-hidden="true" />
                        {documentAncestors(items, item.documentId)
                          .map(parent => displayTitle(parent.id, parent.title, parent.previewText ?? '', workspaceId))
                          .join(' / ') || '个人空间'}
                      </span>
                      <strong>{displayTitle(item.documentId, item.title, item.previewText ?? '', workspaceId)}</strong>
                      <p>{item.previewText || '打开文章，继续阅读与写作。'}</p>
                      <span className="workspace-home-document-footer">
                        <span>
                          <ClockCounterClockwiseIcon size={14} aria-hidden="true" />
                          更新于{' '}
                          <time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleDateString('zh-CN')}</time>
                        </span>
                        <ArrowRightIcon size={15} aria-hidden="true" />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="workspace-home-section" aria-labelledby="workspace-pages-heading">
            <div className="workspace-home-section-heading">
              <h2 id="workspace-pages-heading">
                <FolderOpenIcon size={20} aria-hidden="true" /> 工作区页面
              </h2>
              <span>{items.length} 篇文章</span>
            </div>
            <ul className="workspace-home-root-list">
              {roots.map(item => (
                <li key={item.id}>
                  <button type="button" onClick={() => void onOpenDocument(item.id)}>
                    <FileTextIcon size={19} aria-hidden="true" />
                    <span>
                      <strong>{displayTitle(item.id, item.title, item.previewText ?? '', item.workspaceId)}</strong>
                      <span>{item.previewText || '打开页面'}</span>
                    </span>
                    <ArrowRightIcon size={17} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
