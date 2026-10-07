import { AgentCitations } from '@dontskb/ui/agent-citations';
import { Button } from '../../ui/button';
import { AgentCitation } from './agent-citation';
import { sourcesFrom } from './agent-source-view';
export function AgentSources({
  sources,
  onOpenDocument,
}: {
  sources: ReturnType<typeof sourcesFrom>;
  onOpenDocument?: ((id: string, blockId?: string) => void) | undefined;
}) {
  if (!sources.length) return null;
  return (
    <div className="agent-source-list my-2">
      <AgentCitations
        title={`参考了 ${sources.length} 个来源`}
        citations={sources.map(source => ({
          id: source.citation?.citationId ?? source.url ?? source.documentId,
          title: source.citation ? (
            <AgentCitation source={source.citation} />
          ) : source.url ? (
            source.title
          ) : (
            <Button variant="ghost" onClick={() => onOpenDocument?.(source.documentId)}>
              {source.title}
            </Button>
          ),
          ...(source.url && !source.citation ? { url: source.url } : {}),
        }))}
      />
    </div>
  );
}
