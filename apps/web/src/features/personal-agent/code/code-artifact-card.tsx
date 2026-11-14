import { Button } from '@dontskb/ui/kit/button';
import { FileText } from 'lucide-react';
import { useState } from 'react';
import type { CodeArtifact, CodeArtifactApi } from './code-artifact-api';
import { CodeSkillPublisher } from './code-skill-publisher';
import { CodeSourceViewer } from './code-source-viewer';

export type ReuseCodeArtifact = (artifact: CodeArtifact, mode: 'reuse' | 'modify') => void;
export function CodeArtifactCard({
  artifact,
  api,
  onReuse,
  scope,
}: {
  artifact: CodeArtifact;
  api: CodeArtifactApi;
  onReuse: ReuseCodeArtifact;
  scope?: string | undefined;
}) {
  const [publish, setPublish] = useState(false);
  const [source, setSource] = useState(false);
  return (
    <section
      aria-label={`代码作品 ${artifact.title}`}
      className="my-3 min-w-0 rounded-kb-control border border-kb-line bg-kb-surface p-3 text-sm"
    >
      <header className="flex min-w-0 items-start gap-2">
        <FileText aria-hidden className="mt-0.5 size-4 shrink-0 text-kb-primary" />
        <div className="min-w-0 flex-1">
          <h3 className="m-0 break-words text-sm font-medium">{artifact.title}</h3>
          <p className="m-0 mt-1 text-xs text-kb-fg-muted">已保存 · v{artifact.version}</p>
        </div>
        <span
          className="shrink-0 rounded-full bg-kb-subtle px-2 py-1 text-xs text-kb-fg-muted"
          title="命令退出状态；结果内容可通过文件查看核对。"
        >
          {artifact.executionStatus === 'succeeded'
            ? '已运行成功'
            : artifact.executionStatus === 'failed'
              ? '执行未成功'
              : '尚未运行'}
        </span>
      </header>
      <p className="my-2 break-all text-xs text-kb-fg-muted">
        {artifact.entrypoint} · {artifact.files.length} 个文件 · {artifact.runtime === 'python' ? 'Python' : 'Node'}
      </p>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="secondary" onClick={() => setSource(true)}>
          查看源码
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onReuse(artifact, 'modify')}>
          继续修改
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onReuse(artifact, 'reuse')}>
          再次使用
        </Button>
        {scope && (
          <Button size="sm" variant="ghost" onClick={() => setPublish(true)}>
            发布为技能
          </Button>
        )}
      </div>
      {publish && scope && (
        <CodeSkillPublisher artifact={artifact} api={api} scope={scope} close={() => setPublish(false)} />
      )}
      {source && <CodeSourceViewer artifact={artifact} api={api} close={() => setSource(false)} />}
    </section>
  );
}
