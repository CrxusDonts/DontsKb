import { type SubmitEvent, useEffect, useRef, useState } from 'react';

import { getPlatform } from '../../platform/runtime';
import { loginPageAuth } from './auth-client';

export type LoginPageAuth = {
  signIn(email: string, password: string): Promise<{ error: string | null }>;
};

function isSiteAbsolutePath(value: string): boolean {
  return value.startsWith('/') && !value.startsWith('//') && !/[\\\u0000-\u001F\u007F]/.test(value);
}

function safeRedirectPath(redirectTo: string | undefined): string {
  if (redirectTo === undefined || !isSiteAbsolutePath(redirectTo)) {
    return '/';
  }

  try {
    const url = new URL(redirectTo, window.location.origin);
    if (url.origin !== window.location.origin) {
      return '/';
    }
    const destination = `${url.pathname}${url.search}${url.hash}`;
    return isSiteAbsolutePath(destination) ? destination : '/';
  } catch {
    return '/';
  }
}

export function LoginPage({
  auth = loginPageAuth,
  redirectTo,
  onAuthenticated,
}: {
  auth?: LoginPageAuth;
  redirectTo?: string;
  onAuthenticated?: (redirectTo: string) => void;
}) {
  const passwordInput = useRef<HTMLInputElement>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (error !== null && !isSubmitting) {
      passwordInput.current?.focus();
    }
  }, [error, isSubmitting]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '');
    const password = String(form.get('password') ?? '');

    setError(null);
    setIsSubmitting(true);
    try {
      const result = await auth.signIn(email, password);
      if (result.error !== null) {
        setError(result.error);
        return;
      }

      const destination = safeRedirectPath(redirectTo);
      if (onAuthenticated === undefined) {
        window.location.assign(destination);
      } else {
        onAuthenticated(destination);
      }
    } catch {
      setError('无法登录，请检查网络连接后重试。');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-panel" aria-labelledby="login-title">
        <p className="login-wordmark">DontsKb</p>
        {getPlatform().kind === 'desktop' ? <p className="login-server">连接 {getPlatform().apiOrigin}</p> : null}
        <h1 id="login-title">欢迎回来</h1>
        <p className="login-intro">登录以继续使用你的私人知识库。</p>
        <form className="login-form" onSubmit={event => void handleSubmit(event)}>
          <div className="login-field">
            <label htmlFor="login-email">邮箱</label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              autoFocus
              required
              disabled={isSubmitting}
            />
          </div>
          <div className="login-field">
            <label htmlFor="login-password">密码</label>
            <input
              ref={passwordInput}
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              aria-describedby={error === null ? undefined : 'login-error'}
              aria-invalid={error === null ? undefined : true}
              required
              disabled={isSubmitting}
            />
          </div>
          <p id="login-error" className="login-error" role={error === null ? undefined : 'alert'} aria-live="polite">
            {error}
          </p>
          <button type="submit" disabled={isSubmitting}>
            {isSubmitting ? '正在登录…' : '登录'}
          </button>
        </form>
      </section>
    </main>
  );
}
