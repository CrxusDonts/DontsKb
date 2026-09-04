import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { LoginPage, type LoginPageAuth } from './login-page';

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
