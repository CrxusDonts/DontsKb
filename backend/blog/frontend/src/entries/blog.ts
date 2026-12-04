import '../styles/site.css';
import { toggleReaderTheme } from '../lib/mermaid';
import { initializeMotion } from '../lib/motion';
import { initializeReader } from '../lib/reader';
import { initializeSearch } from '../lib/search-dialog';
import { enhanceSocialLinks } from '../lib/social-icons';
import { initializeStaticSearch } from '../lib/static-search';

enhanceSocialLinks();
initializeSearch();
initializeStaticSearch();
initializeMotion();
initializeReader();
document.querySelector('#theme-toggle')?.addEventListener('click', () => {
  const next = toggleReaderTheme();
  try {
    localStorage.setItem('blog-theme', next);
  } catch {
    /* 存储不可用时仍切换当前页面主题。 */
  }
});
