import type { EditorDocument } from '@dontskb/editor';
import { type Dispatch, type RefObject, type SetStateAction, useLayoutEffect, useState } from 'react';
import { BlogApiError, type BlogMetadata, type createBlogApi } from './blog-api';
import { automaticPostSlug, metadataSuggestionInput, parseMetadataSuggestion } from './blog-metadata';
import { canonicalBlogTags } from './blog-tags';

type Article = { documentId: string; title: string; content: EditorDocument };
type Request = Article & { baseline: BlogMetadata; fixedAddress: boolean };

export function useMetadataSuggestion(
  api: ReturnType<typeof createBlogApi>,
  article: RefObject<Article>,
  setMetadata: Dispatch<SetStateAction<BlogMetadata>>,
) {
  const { documentId, title, content } = article.current;
  const [request, setRequest] = useState<Request | null>(null);
  const [notice, setNotice] = useState('');

  useLayoutEffect(() => {
    if (!request) return;
    if (request.documentId !== documentId || request.title !== title || request.content !== content) {
      setRequest(null);
      setNotice('文章已变化，可重新整理发布信息。');
      return;
    }
    const { input, excerpted } = metadataSuggestionInput(title, content);
    if (!input.text) {
      setRequest(null);
      setNotice('补充正文后可使用 AI 整理。');
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const { baseline, fixedAddress } = request;
    const excerptNote = excerpted ? '长文已选取开头、中段和结尾。' : '';
    setNotice(excerptNote + '正在整理发布信息…');
    void (async () => {
      try {
        const suggestion = parseMetadataSuggestion(await api.suggestMetadata(input, signal));
        signal.throwIfAborted();
        const tags = await canonicalBlogTags(suggestion.tags, baseline.tags, api.tags, signal);
        signal.throwIfAborted();
        setMetadata(current => ({
          ...current,
          title: current.title === baseline.title ? suggestion.title : current.title,
          summary: current.summary === baseline.summary ? suggestion.summary : current.summary,
          tags: current.tags === baseline.tags ? tags : current.tags,
          slug:
            !fixedAddress && current.slug === baseline.slug
              ? automaticPostSlug(suggestion.slug, current.slug)
              : current.slug,
        }));
        setNotice(excerptNote + 'AI 已整理，请检查发布信息。');
      } catch (error) {
        if (!signal.aborted) {
          const message =
            error instanceof BlogApiError && error.status === 503
              ? 'AI 模型暂不可用，请检查助手的模型设置。'
              : 'AI 整理失败，可重试。';
          setNotice(excerptNote + message + '你可以继续编辑和预览。');
        }
      } finally {
        if (!signal.aborted) setRequest(null);
      }
    })();
    return () => controller.abort();
  }, [api, documentId, title, content, request, setMetadata]);

  return {
    generating: request !== null,
    notice,
    generate: (baseline: BlogMetadata, fixedAddress: boolean) =>
      setRequest({ ...article.current, baseline, fixedAddress }),
    reset: () => {
      setRequest(null);
      setNotice('');
    },
  };
}
