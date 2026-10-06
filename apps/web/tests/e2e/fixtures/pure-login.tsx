import { createRoot } from 'react-dom/client';
import { LoginPage } from '../../../src/features/auth/login-page';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';

createRoot(document.getElementById('root')!).render(
  <LoginPage auth={{ signIn: async () => ({ error: '无法登录，请检查邮箱和密码后重试。' }) }} />,
);
