import '../styles/site.css';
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
  const current = document.documentElement.dataset.theme;
  const dark = current === 'dark' || (current !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  const next = dark ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem('blog-theme', next);
  } catch {
    /* 存储不可用时仍切换当前页面主题。 */
  }
});
