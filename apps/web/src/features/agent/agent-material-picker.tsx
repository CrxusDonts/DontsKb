import { useEffect, useState } from 'react';
import { Button } from '../../ui/button';
import { PagePicker } from '../../ui/page-picker';
import { pagePaths } from '../../ui/page-paths';
import type { AgentPanelController } from './use-agent-panel-controller';

/** Reads public pages only when requested; each material is frozen when selected. */
export function AgentMaterialPicker({ controller: c }: { controller: AgentPanelController }) {
  const [pages, setPages] = useState<{ id: string; title: string }[]>([]);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void c.agent.documentApi
      .listDocumentTree()
      .then(items => {
        if (current) setPages(pagePaths(items));
      })
      .catch(() => {
        if (current) setError('页面列表暂时无法读取，请重试。');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [attempt]);
  const add = async () => {
    if (!selected || busy) return;
    const owner = c.agent.selectionVersion.current;
    setBusy(true);
    setError('');
    try {
      if (selected === c.props.currentDocumentId) c.attachArticle();
      else {
        const page = await c.agent.documentApi.getDocument(selected);
        if (owner !== c.agent.selectionVersion.current) return;
        c.agent.addContext({
          kind: 'document',
          documentId: page.id,
          title: page.title,
          baseRevision: page.revision,
          content: page.content,
        });
      }
      setSelected('');
    } catch {
      setError('这篇页面暂时无法附加，已有材料和输入仍已保留。');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="agent-material-picker space-y-2" aria-label="选择参考页面">
      <p className="m-0 text-xs text-muted">逐篇选择，可加入多篇参考材料。</p>
      {loading ? (
        <p role="status" className="text-xs">
          正在读取页面…
        </p>
      ) : (
        <PagePicker
          aria-label="选择参考页面"
          value={selected}
          disabled={busy || c.contexts.length >= 12}
          onValueChange={setSelected}
        >
          <option value="">选择页面…</option>
          {pages.map(page => (
            <option key={page.id} value={page.id}>
              {page.title}
            </option>
          ))}
        </PagePicker>
      )}
      <Button
        size="sm"
        variant="secondary"
        disabled={!selected || busy || c.contexts.length >= 12}
        onClick={() => void add()}
      >
        {busy ? '正在附加…' : '加入材料'}
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
          <Button size="sm" variant="ghost" onClick={() => setAttempt(value => value + 1)}>
            重试读取页面
          </Button>
        </p>
      ) : null}
      <p className="m-0 text-xs text-muted">已选 {c.contexts.length} / 12 项；发送后保留本轮材料版本。</p>
    </section>
  );
}
