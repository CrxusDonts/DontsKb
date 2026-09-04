import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({ basePath: '/api/auth' });

export const loginPageAuth = {
  async signIn(email: string, password: string): Promise<{ error: string | null }> {
    const result = await authClient.signIn.email({ email, password });
    return {
      error: result.error === null ? null : 'Email or password is incorrect.',
    };
  },
};

export async function hasAuthenticatedSession(): Promise<boolean> {
  const result = await authClient.getSession();
  return result.data !== null;
}
