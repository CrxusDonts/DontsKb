import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { Plus as PlusIcon, X as XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BlogMetadata } from './blog-api';
import { tagFromName } from './blog-metadata';

export function PublishTags({
  tags,
  suggestions,
  search,
  onChange,
  ...props
}: {
  tags: BlogMetadata['tags'];
  suggestions: BlogMetadata['tags'];
  search: (query: string) => Promise<BlogMetadata['tags']>;
  onChange: (tags: BlogMetadata['tags']) => void;
  id: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
}) {
  const [name, setName] = useState('');
  const [lookup, setLookup] = useState<{
    query: string;
    items: BlogMetadata['tags'];
    failed: boolean;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  const matches = lookup?.items ?? suggestions;
  const lookupReady = lookup?.query === name && !lookup.failed;
  const lookupFailed = lookup?.query === name && lookup.failed;
  const [error, setError] = useState('');
  const searchRef = useRef(search);
  searchRef.current = search;

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      void searchRef
        .current(name)
        .then(value => {
          if (current) {
            setLookup({ query: name, items: value, failed: false });
            setError('');
          }
        })
        .catch(() => {
          if (current) {
            setLookup({ query: name, items: [], failed: true });
            setError('无法读取已有标签，请重试添加。');
          }
        });
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [name, retry]);

  const add = () => {
    if (!lookupReady) {
      setError('正在读取已有标签，请稍后再添加。');
      if (lookupFailed) {
        setLookup(null);
        setRetry(value => value + 1);
      }
      return;
    }
    const tag =
      matches.find(
        value => value.name.normalize('NFKC').toLowerCase() === name.trim().normalize('NFKC').toLowerCase(),
      ) ?? tagFromName(name);
    if (!tag.name) return;
    if (tags.length >= 20) {
      setError('最多添加 20 个标签。');
      return;
    }
    if (tags.some(value => value.slug === tag.slug)) {
      setError('这个标签已经添加。');
      return;
    }
    onChange([...tags, tag]);
    setName('');
    setError('');
  };

  return (
    <div className="grid gap-2">
      {tags.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="文章标签">
          {tags.map(tag => (
            <li
              key={tag.slug}
              className="flex min-w-0 items-center gap-1 rounded-full border-0 bg-kb-subtle py-0.5 pr-1 pl-2.5 text-xs text-kb-fg-muted"
            >
              <span className="min-w-0 break-words">{tag.name}</span>
              <Button
                variant="ghost"
                size="sm"
                className="relative h-5 w-5 shrink-0 rounded-full px-0 py-0 text-kb-fg-faint hover:bg-kb-hover hover:text-kb-fg pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']"
                aria-label={`移除标签 ${tag.name}`}
                onClick={() => onChange(tags.filter(value => value.slug !== tag.slug))}
              >
                <XIcon size={12} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex min-w-0 gap-2">
        <Input
          {...props}
          value={name}
          maxLength={50}
          placeholder="输入标签，按 Enter 添加"
          onChange={event => {
            setName(event.target.value);
            setError('');
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              add();
            }
          }}
        />
        <Tooltip content="添加标签">
          <IconButton
            variant="secondary"
            label="添加标签"
            icon={<PlusIcon size={16} aria-hidden="true" />}
            disabled={!name.trim() || tags.length >= 20 || (!lookupReady && !lookupFailed)}
            onClick={add}
          />
        </Tooltip>
      </div>
      {tags.length < 20 && matches.some(value => !tags.some(tag => tag.slug === value.slug)) && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="已有标签建议">
          <span className="mr-1 text-xs text-kb-fg-muted">已有标签</span>
          {matches
            .filter(
              value =>
                !tags.some(tag => tag.slug === value.slug) &&
                value.name.toLocaleLowerCase().includes(name.trim().toLocaleLowerCase()),
            )
            .slice(0, 8)
            .map(tag => (
              <Button
                key={tag.slug}
                size="sm"
                variant="ghost"
                className="h-6 rounded-full border-0 bg-kb-subtle px-2.5 text-[11.5px] text-kb-fg-muted hover:bg-kb-well hover:text-kb-fg"
                aria-label={`使用已有标签 ${tag.name}`}
                onClick={() => {
                  onChange([...tags, tag]);
                  setName('');
                  setError('');
                }}
              >
                {tag.name}
              </Button>
            ))}
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 text-xs text-kb-danger">
          {error}
        </p>
      )}
    </div>
  );
}
