import '../styles/site.css';
import type { CopyCode } from '../lib/code-block';
import { initializeMotion } from '../lib/motion';
import { type PreviewContent, initializePreviewNavigation, renderPreviewContent } from '../lib/preview-content';
import { initializeReader } from '../lib/reader';

const root = document.querySelector<HTMLElement>('#preview-root')!;
const copyCode: CopyCode = async (source, event) => {
  const bridge = (
    window as Window & {
      webkit?: { messageHandlers?: { copyBlogPreviewCode?: { postMessage: (source: string) => Promise<boolean> } } };
    }
  ).webkit?.messageHandlers?.copyBlogPreviewCode;
  if (!event.isTrusted || !bridge || (await bridge.postMessage(source)) !== true) {
    throw new Error('Clipboard write failed.');
  }
};
const footer = document.querySelector('footer span');
if (footer) footer.textContent = `© ${new Date().getFullYear()} 博客预览`;
initializeMotion();
initializeReader();
initializePreviewNavigation();
document.querySelector('#theme-toggle')?.addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme;
  const dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'light' : 'dark';
});
// Installed only in the macOS preview's isolated content world.
Object.assign(globalThis, {
  async renderDontsKbBlogPreview(content: PreviewContent, html: string) {
    await renderPreviewContent(root, content, html, source => source, copyCode);
    const images = [...root.querySelectorAll<HTMLImageElement>('img')].filter(image =>
      image.getAttribute('src')?.startsWith('dontskb-blog-media://preview/'),
    );
    await Promise.all(images.map(image => image.decode()));
    return true;
  },
});
