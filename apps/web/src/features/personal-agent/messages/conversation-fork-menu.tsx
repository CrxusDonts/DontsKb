import type { BackendComponents } from '@dontskb/api-client';
import { IconButton } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { GitFork, LoaderCircle, MoreHorizontal } from 'lucide-react';
import { createContext, useContext, useState } from 'react';

type Anchor = BackendComponents['schemas']['AgentConversationForkAnchor'];

export const ConversationForkContext = createContext<{
  fork: (anchor: Anchor) => Promise<void>;
  busy: boolean;
} | null>(null);

export function ConversationForkMenu({ anchor }: { anchor: Anchor }) {
  const context = useContext(ConversationForkContext);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const fork = context?.fork;
  if (!fork) return null;

  async function submit() {
    setPending(true);
    setError('');
    try {
      await fork?.(anchor);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '未能另开对话，请重试。');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            size="sm"
            className="size-7 text-kb-fg-muted pointer-coarse:min-h-10 pointer-coarse:min-w-10"
            label="消息操作"
            icon={
              pending ? (
                <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
              ) : (
                <MoreHorizontal aria-hidden />
              )
            }
            disabled={pending || context?.busy}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => void submit()}>
            <GitFork aria-hidden />
            从这里另开对话
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && (
        <span role="alert" className="text-xs text-kb-danger">
          {error}
        </span>
      )}
    </>
  );
}
