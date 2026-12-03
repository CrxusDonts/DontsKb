import { isImeComposing } from '@dontskb/editor/browser/ime';
import { BookOpenText as BookOpenTextIcon, Eye as EyeIcon, EyeOff as EyeSlashIcon } from 'lucide-react';
import { type SubmitEvent, useEffect, useRef, useState } from 'react';

import { getPlatform } from '../../platform/runtime';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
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
  const composing = useRef(false);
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
    if (composing.current || isSubmitting) return;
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
    <main className="grid min-h-dvh place-items-center bg-kb-paper px-4 py-10 font-kb-ui text-kb-fg">
      <section
        className="w-full min-w-0 max-w-[380px] rounded-[20px] border-0 bg-kb-surface p-8 shadow-kb-composer max-sm:p-6"
        aria-labelledby="login-title"
      >
        <div className="mb-7 flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-kb-accent text-white shadow-xs">
            <BookOpenTextIcon size={19} aria-hidden="true" />
          </span>
          <div className="min-w-0 break-words">
            <p className="login-wordmark m-0 font-kb-serif text-[18px] font-[650] tracking-[-0.015em] text-kb-fg">
              DontsKb
            </p>
            <p className="m-0 mt-0.5 text-xs text-kb-fg-muted">个人知识工作区</p>
          </div>
        </div>
        {getPlatform().kind !== 'web' ? (
          <p className="login-server mb-4 break-all font-kb-mono text-xs text-kb-fg-muted">
            连接 {getPlatform().apiOrigin}
          </p>
        ) : null}
        <h1
          id="login-title"
          className="m-0 font-kb-serif text-[clamp(1.625rem,2.5vw,1.875rem)] font-[650] tracking-[-0.02em] text-kb-fg"
        >
          欢迎回来
        </h1>
        <p className="login-intro mt-2.5 mb-7 text-sm leading-7 text-kb-fg-muted">继续阅读、写作，整理你的想法。</p>
        <form
          className="grid gap-5"
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && (composing.current || isImeComposing(event))) event.preventDefault();
          }}
          onSubmit={event => void handleSubmit(event)}
        >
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
                className="absolute inset-y-0 right-0 h-full w-11 px-0"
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
          <Button
            className="min-h-11 w-full"
            variant="primary"
            type="submit"
            busy={isSubmitting}
            aria-label={isSubmitting ? '正在登录…' : undefined}
          >
            登录
          </Button>
          <p
            id="login-error"
            className="login-error m-0 min-h-5 text-sm leading-6 text-kb-danger"
            role={error === null ? undefined : 'alert'}
            aria-live="polite"
          >
            {error}
          </p>
        </form>
      </section>
    </main>
  );
}
