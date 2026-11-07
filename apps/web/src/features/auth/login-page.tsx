import { BookOpenTextIcon, EyeIcon, EyeSlashIcon } from '@phosphor-icons/react';
import { type SubmitEvent, useEffect, useRef, useState } from 'react';
import './login-page.css';

import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { loginPageAuth } from './auth-client';

export type LoginPageAuth = {
  signIn(username: string, password: string): Promise<{ error: string | null }>;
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
  const [passwordVisible, setPasswordVisible] = useState(false);

  useEffect(() => {
    if (error !== null && !isSubmitting) {
      passwordInput.current?.focus();
    }
  }, [error, isSubmitting]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const username = String(form.get('username') ?? '');
    const password = String(form.get('password') ?? '');

    setError(null);
    setIsSubmitting(true);
    try {
      const result = await auth.signIn(username, password);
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
    <main className="login-page grid min-h-dvh place-items-center px-5 py-12 text-foreground">
      <section
        className="login-panel w-full min-w-0 max-w-sm rounded-2xl border border-subtle bg-raised p-8 shadow-[var(--shadow-glass)] max-sm:p-4"
        aria-labelledby="login-title"
      >
        <div className="login-brand mb-8 flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-accent-contrast">
            <BookOpenTextIcon size={23} weight="duotone" aria-hidden="true" />
          </span>
          <div className="min-w-0 break-words">
            <p className="login-wordmark m-0 text-base font-semibold tracking-tight">DontsKb</p>
            <p className="m-0 mt-0.5 text-xs text-muted">个人知识工作区</p>
          </div>
        </div>
        {getPlatform().kind !== 'web' ? (
          <p className="login-server mb-4 break-all text-xs text-muted">连接 {getPlatform().apiOrigin}</p>
        ) : null}
        <h1 id="login-title" className="m-0 text-[clamp(1.625rem,2.5vw,2rem)] font-semibold tracking-tight">
          欢迎回来
        </h1>
        <p className="login-intro mt-3 mb-8 text-sm leading-7 text-muted">继续阅读、写作，整理你的想法。</p>
        <form className="login-form grid gap-5" onSubmit={event => void handleSubmit(event)}>
          <div className="login-field grid gap-2">
            <label className="text-sm font-medium" htmlFor="login-username">
              用户名
            </label>
            <Input
              id="login-username"
              name="username"
              type="text"
              autoComplete="username"
              autoFocus
              required
              disabled={isSubmitting}
            />
          </div>
          <div className="login-field grid gap-2">
            <label className="text-sm font-medium" htmlFor="login-password">
              密码
            </label>
            <div className="relative">
              <Input
                ref={passwordInput}
                id="login-password"
                name="password"
                type={passwordVisible ? 'text' : 'password'}
                className="pr-12"
                autoComplete="current-password"
                aria-describedby={error === null ? undefined : 'login-error'}
                aria-invalid={error === null ? undefined : true}
                required
                disabled={isSubmitting}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute inset-y-0 right-0"
                aria-label={passwordVisible ? '隐藏密码' : '显示密码'}
                aria-pressed={passwordVisible}
                disabled={isSubmitting}
                onClick={() => setPasswordVisible(visible => !visible)}
              >
                {passwordVisible ? (
                  <EyeSlashIcon size={18} aria-hidden="true" />
                ) : (
                  <EyeIcon size={18} aria-hidden="true" />
                )}
              </Button>
            </div>
          </div>
          <p
            id="login-error"
            className="login-error m-0 min-h-5 text-sm leading-6 text-danger"
            role={error === null ? undefined : 'alert'}
            aria-live="polite"
          >
            {error}
          </p>
          <Button className="min-h-11 w-full" variant="primary" type="submit" disabled={isSubmitting}>
            {isSubmitting ? '正在登录…' : '登录'}
          </Button>
        </form>
      </section>
    </main>
  );
}
