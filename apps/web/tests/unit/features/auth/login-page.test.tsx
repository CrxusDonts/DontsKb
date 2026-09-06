import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { LoginPage, type LoginPageAuth } from '../../../../src/features/auth/login-page';

it('labels the credentials and focuses the email field on entry', () => {
  const auth: LoginPageAuth = { signIn: vi.fn() };
  render(<LoginPage auth={auth} />);

  expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'email');
  expect(screen.getByLabelText('Email')).toHaveFocus();
  expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
});

it('shows a loading state while the credentials are submitted', async () => {
  const user = userEvent.setup();
  let finishSignIn: ((result: { error: string | null }) => void) | undefined;
  const auth: LoginPageAuth = {
    signIn: vi.fn(() => new Promise<{ error: string | null }>((resolve) => {
      finishSignIn = resolve;
    })),
  };
  const onAuthenticated = vi.fn();
  render(
    <LoginPage
      auth={auth}
      redirectTo="/documents/private-page"
      onAuthenticated={onAuthenticated}
    />,
  );

  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct horse battery staple');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(screen.getByRole('button', { name: 'Signing in…' })).toBeDisabled();
  finishSignIn?.({ error: null });
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeEnabled();
  expect(onAuthenticated).toHaveBeenCalledWith('/documents/private-page');
});

it('announces a sign-in error and returns focus to the password', async () => {
  const user = userEvent.setup();
  const auth: LoginPageAuth = {
    signIn: vi.fn(async () => ({ error: 'Email or password is incorrect.' })),
  };
  render(<LoginPage auth={auth} />);

  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'wrong-password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
  expect(screen.getByLabelText('Password')).toHaveFocus();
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
  render(
    <LoginPage
      auth={auth}
      redirectTo={redirectTo}
      onAuthenticated={onAuthenticated}
    />,
  );

  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct horse battery staple');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));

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

  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct horse battery staple');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(onAuthenticated).toHaveBeenCalledWith('/documents/private-page?view=edit#selection');
});
