import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { LoginPage, type LoginPageAuth } from '../../../../src/features/auth/login-page';

it('labels the credentials and focuses the username field on entry', () => {
  const auth: LoginPageAuth = { signIn: vi.fn() };
  render(<LoginPage auth={auth} />);

  expect(screen.getByLabelText('用户名')).toHaveAttribute('autocomplete', 'username');
  expect(screen.getByLabelText('用户名')).toHaveFocus();
  expect(screen.getByLabelText('密码')).toHaveAttribute('autocomplete', 'current-password');
});

it('reveals and conceals the password without changing credentials or submitting the form', async () => {
  const user = userEvent.setup();
  const auth: LoginPageAuth = { signIn: vi.fn(async () => ({ error: null })) };
  const onAuthenticated = vi.fn();
  render(<LoginPage auth={auth} onAuthenticated={onAuthenticated} />);
  await user.type(screen.getByLabelText('用户名'), 'alice');
  await user.type(screen.getByLabelText('密码'), 'private-password');

  await user.click(screen.getByRole('button', { name: '显示密码' }));
  expect(screen.getByLabelText('密码')).toHaveAttribute('type', 'text');
  expect(screen.getByLabelText('密码')).toHaveValue('private-password');
  expect(auth.signIn).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '隐藏密码' }));
  expect(screen.getByLabelText('密码')).toHaveAttribute('type', 'password');
  await user.click(screen.getByRole('button', { name: '登录' }));
  expect(auth.signIn).toHaveBeenCalledWith('alice', 'private-password');
  expect(onAuthenticated).toHaveBeenCalledWith('/');
});

it('shows a loading state while the credentials are submitted', async () => {
  const user = userEvent.setup();
  let finishSignIn: ((result: { error: string | null }) => void) | undefined;
  const auth: LoginPageAuth = {
    signIn: vi.fn(
      () =>
        new Promise<{ error: string | null }>(resolve => {
          finishSignIn = resolve;
        }),
    ),
  };
  const onAuthenticated = vi.fn();
  render(<LoginPage auth={auth} redirectTo="/documents/private-page" onAuthenticated={onAuthenticated} />);

  await user.type(screen.getByLabelText('用户名'), 'alice');
  await user.type(screen.getByLabelText('密码'), 'correct horse battery staple');
  await user.click(screen.getByRole('button', { name: '登录' }));

  expect(screen.getByRole('button', { name: '正在登录…' })).toBeDisabled();
  finishSignIn?.({ error: null });
  expect(await screen.findByRole('button', { name: '登录' })).toBeEnabled();
  expect(onAuthenticated).toHaveBeenCalledWith('/documents/private-page');
});

it('announces a sign-in error and returns focus to the password', async () => {
  const user = userEvent.setup();
  const auth: LoginPageAuth = {
    signIn: vi.fn(async () => ({ error: '用户名或密码不正确。' })),
  };
  render(<LoginPage auth={auth} />);

  await user.type(screen.getByLabelText('用户名'), 'alice');
  await user.type(screen.getByLabelText('密码'), 'wrong-password');
  await user.click(screen.getByRole('button', { name: '登录' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('用户名或密码不正确。');
  expect(screen.getByLabelText('密码')).toHaveFocus();
});

it.each([
  { name: 'backslash authority', redirectTo: '/\\evil.example' },
  { name: 'embedded control character', redirectTo: '/documents/\u0000private' },
  { name: 'newline before an authority', redirectTo: '/\n\\evil.example' },
  { name: 'authority exposed by path normalization', redirectTo: '/safe/..//evil.example' },
])('rejects a hostile $name redirect after sign-in', async ({ redirectTo }) => {
  const user = userEvent.setup();
  const onAuthenticated = vi.fn();
  const auth: LoginPageAuth = {
    signIn: vi.fn(async () => ({ error: null })),
  };
  render(<LoginPage auth={auth} redirectTo={redirectTo} onAuthenticated={onAuthenticated} />);

  await user.type(screen.getByLabelText('用户名'), 'alice');
  await user.type(screen.getByLabelText('密码'), 'correct horse battery staple');
  await user.click(screen.getByRole('button', { name: '登录' }));

  expect(onAuthenticated).toHaveBeenCalledWith('/');
});

it('normalizes an internal redirect to its path, query, and hash', async () => {
  const user = userEvent.setup();
  const onAuthenticated = vi.fn();
  const auth: LoginPageAuth = {
    signIn: vi.fn(async () => ({ error: null })),
  };
  render(
    <LoginPage
      auth={auth}
      redirectTo="/documents/archive/../private-page?view=edit#selection"
      onAuthenticated={onAuthenticated}
    />,
  );

  await user.type(screen.getByLabelText('用户名'), 'alice');
  await user.type(screen.getByLabelText('密码'), 'correct horse battery staple');
  await user.click(screen.getByRole('button', { name: '登录' }));

  expect(onAuthenticated).toHaveBeenCalledWith('/documents/private-page?view=edit#selection');
});

it('does not submit while composing, then submits credentials with Enter', async () => {
  const auth: LoginPageAuth = { signIn: vi.fn(async () => ({ error: null })) };
  render(<LoginPage auth={auth} onAuthenticated={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'owner' } });
  const password = screen.getByLabelText('密码');
  fireEvent.change(password, { target: { value: 'test-only' } });
  fireEvent.compositionStart(password);
  fireEvent.submit(password.closest('form')!);
  expect(auth.signIn).not.toHaveBeenCalled();
  fireEvent.compositionEnd(password);
  await userEvent.type(password, '{Enter}');
  expect(auth.signIn).toHaveBeenCalledWith('owner', 'test-only');
});
