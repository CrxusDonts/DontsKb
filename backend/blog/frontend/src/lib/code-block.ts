/** Java snapshots use data-language; imported static code may use a language class. */
export function codeBlockLanguage(code: HTMLElement): string | undefined {
  const language =
    code.dataset.language?.trim() || [...code.classList].find(name => /^language-/i.test(name))?.slice(9);
  return language?.toLowerCase();
}

/** 增强代码块外观时，把布局属性留在完整的外层容器上。 */
export function transferMediaPresentation(source: HTMLElement, target: HTMLElement) {
  if (!source.hasAttribute('data-width-percent') && !source.hasAttribute('data-block-height')) return;
  for (const name of ['data-width-percent', 'data-alignment', 'data-block-height', 'style']) {
    const value = source.getAttribute(name);
    if (value !== null) target.setAttribute(name, value);
    source.removeAttribute(name);
  }
}

/** 语法高亮会改动 DOM；后续处理仍以捕获的原文为准。 */
export function enhanceCodeBlock(
  code: HTMLElement,
  source: string,
  language?: string,
  copyCode: CopyCode = source => navigator.clipboard.writeText(source),
) {
  const pre = code.parentElement!;
  const block = document.createElement('div');
  block.className = 'code-block';
  transferMediaPresentation(pre, block);
  const toolbar = document.createElement('div');
  toolbar.className = 'code-block-toolbar';
  const label = document.createElement('span');
  label.className = 'code-block-language';
  label.textContent = language ?? '文本';
  const button = document.createElement('button');
  button.className = 'code-copy-button';
  button.type = 'button';
  button.setAttribute('aria-label', '复制代码');
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', '1.7');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M8 8h12v12H8zM16 8V4H4v12h4');
  icon.append(path);
  const text = document.createElement('span');
  text.textContent = '复制';
  button.append(icon, text);
  const status = document.createElement('span');
  status.className = 'code-copy-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  toolbar.append(label, button, status);
  pre.before(block);
  block.append(toolbar, pre);
  let reset: number | undefined;
  button.addEventListener('click', async event => {
    if (reset !== undefined) window.clearTimeout(reset);
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    status.textContent = '';
    try {
      await copyCode(source, event);
      text.textContent = '已复制';
      button.setAttribute('aria-label', '已复制代码');
      status.textContent = '代码已复制。';
      reset = window.setTimeout(() => {
        text.textContent = '复制';
        button.setAttribute('aria-label', '复制代码');
        status.textContent = '';
      }, 2000);
    } catch {
      text.textContent = '重试复制';
      button.setAttribute('aria-label', '重试复制代码');
      status.textContent = '复制失败，请重试或选择代码手动复制。';
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
}

export type CopyCode = (source: string, event: MouseEvent) => Promise<void>;
