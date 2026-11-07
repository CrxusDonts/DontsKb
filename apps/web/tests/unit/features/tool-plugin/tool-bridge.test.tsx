import { createBackendClient } from '@dontskb/api-client';
import { act, render, waitFor } from '@testing-library/react';
import { StrictMode, useEffect } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ToolBridge } from '../../../../src/features/tool-plugin/tool-bridge';
import { registerDesktopDeparture } from '../../../../src/platform/desktop-lifecycle';

vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => client }));
const client = createBackendClient('http://localhost', async () => new Response('{}'));
const session = { hasSession: async () => false };
afterEach(() => {
  vi.restoreAllMocks();
  delete (window as unknown as { webkit?: unknown }).webkit;
  document.documentElement.removeAttribute('data-theme');
});

it('keeps native close guards registered through StrictMode replay and waits for their veto', async () => {
  let finish: ((value: boolean) => void) | undefined;
  const check = vi.fn(
    () =>
      new Promise<boolean>(resolve => {
        finish = resolve;
      }),
  );
  function Draft() {
    useEffect(() => registerDesktopDeparture(check), []);
    return <p>Draft</p>;
  }
  render(
    <StrictMode>
      <ToolBridge session={session}>
        <Draft />
      </ToolBridge>
    </StrictMode>,
  );
  let close: Promise<object> | undefined;
  await act(async () => {
    close = window.dontsToolPlugin!.request({ type: 'prepareClose' });
  });
  expect(check).toHaveBeenCalledOnce();
  expect(document.querySelector('[inert]')).not.toBeNull();
  await act(async () => finish?.(false));
  expect(await close).toEqual({ canClose: false });
  expect(document.querySelector('[inert]')).toBeNull();
});

it('returns ready and credential-free authChanged events on the host handler', async () => {
  const messages: unknown[] = [];
  Object.assign(window, {
    webkit: { messageHandlers: { dontsTool: { postMessage: (message: unknown) => messages.push(message) } } },
  });
  let event: ((value: 'signed-out' | 'signed-in') => void) | undefined;
  render(
    <ToolBridge
      session={{
        ...session,
        subscribe: callback => {
          event = callback;
          return () => {};
        },
      }}
    >
      <p>Login</p>
    </ToolBridge>,
  );
  await waitFor(() => expect(messages).toContainEqual({ type: 'ready', version: 1 }));
  event?.('signed-in');
  event?.('signed-out');
  expect(messages.filter(message => (message as { type: string }).type !== 'appearance')).toEqual([
    { type: 'ready', version: 1 },
    { type: 'authChanged' },
    { type: 'authChanged' },
  ]);
  delete (window as unknown as { webkit?: unknown }).webkit;
});

it('locks the whole document only after quit guards accept and resumes on a later window veto', async () => {
  let allowed = true;
  function Draft() {
    useEffect(() => registerDesktopDeparture(async () => allowed), []);
    return <p>Draft</p>;
  }
  render(
    <ToolBridge session={session}>
      <Draft />
    </ToolBridge>,
  );
  expect(await window.dontsToolPlugin!.request({ type: 'prepareClose', lock: true })).toEqual({ canClose: true });
  expect(document.documentElement.hasAttribute('inert')).toBe(true);
  expect(await window.dontsToolPlugin!.request({ type: 'resumeInteraction' })).toEqual({ resumed: true });
  expect(document.documentElement.hasAttribute('inert')).toBe(false);
  allowed = false;
  expect(await window.dontsToolPlugin!.request({ type: 'prepareClose', lock: true })).toEqual({ canClose: false });
  expect(document.documentElement.hasAttribute('inert')).toBe(false);
});

it('resume invalidates a held close so its late result cannot lock or thaw a newer transaction', async () => {
  const held: ((value: boolean) => void)[] = [];
  function Draft() {
    useEffect(() => registerDesktopDeparture(() => new Promise<boolean>(resolve => held.push(resolve))), []);
    return <p>Draft</p>;
  }
  render(
    <ToolBridge session={session}>
      <Draft />
    </ToolBridge>,
  );
  const old = window.dontsToolPlugin!.request({ type: 'prepareClose', lock: true });
  await window.dontsToolPlugin!.request({ type: 'resumeInteraction' });
  const current = window.dontsToolPlugin!.request({ type: 'prepareClose', lock: true });
  held[0]!(true);
  expect(await old).toEqual({ canClose: false });
  expect(document.querySelector('.tool-plugin-root')).toHaveAttribute('inert');
  held[1]!(true);
  expect(await current).toEqual({ canClose: true });
  expect(document.documentElement).toHaveAttribute('inert');
  await window.dontsToolPlugin!.request({ type: 'resumeInteraction' });
  expect(document.documentElement).not.toHaveAttribute('inert');
});

it('reports the actual document appearance after ready and when the theme token changes', async () => {
  const messages: unknown[] = [];
  document.documentElement.dataset.theme = 'dark';
  Object.assign(window, {
    webkit: { messageHandlers: { dontsTool: { postMessage: (message: unknown) => messages.push(message) } } },
  });
  const view = render(
    <ToolBridge session={session}>
      <p>Tool</p>
    </ToolBridge>,
  );
  await waitFor(() =>
    expect(messages).toEqual([
      { type: 'ready', version: 1 },
      { type: 'appearance', scheme: 'dark' },
    ]),
  );
  document.documentElement.dataset.theme = 'light';
  await waitFor(() => expect(messages).toContainEqual({ type: 'appearance', scheme: 'light' }));
  const count = messages.length;
  document.documentElement.dataset.theme = 'light';
  await act(async () => {});
  expect(messages).toHaveLength(count);
  view.unmount();
  document.documentElement.dataset.theme = 'dark';
  await act(async () => {});
  expect(messages).toHaveLength(count);
});
