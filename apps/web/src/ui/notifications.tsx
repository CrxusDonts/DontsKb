import { Button } from '@dontskb/ui/kit/button';
import { ToastStack } from '@dontskb/ui/kit/toast-stack';
import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { toastViewport } from './toast-notice';

export interface NotificationInput {
  topic: string;
  message: string;
  tone: 'success' | 'error' | 'info';
  onRetry?: (() => void | Promise<void>) | undefined;
  retryLabel?: string | undefined;
}
interface Notification extends NotificationInput {
  id: string;
  busy: boolean;
}
const emptyNotifications: readonly Notification[] = [];
let notifications: readonly Notification[] = emptyNotifications;
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
function emit() {
  for (const listener of listeners) listener();
}
function stopTimer(topic: string) {
  const timer = timers.get(topic);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(topic);
}
export function dismissNotification(topic: string, id?: string): void {
  const current = notifications.find(item => item.topic === topic);
  if (!current || (id !== undefined && current.id !== id)) return;
  stopTimer(topic);
  notifications = notifications.filter(item => item !== current);
  emit();
}
/** Same-topic feedback replaces only ordinary notifications. Undo receipts never enter this store. */
export function notify(input: NotificationInput): string {
  stopTimer(input.topic);
  const notification = { ...input, id: crypto.randomUUID(), busy: false };
  const previous = notifications.findIndex(item => item.topic === input.topic);
  notifications =
    previous < 0
      ? [...notifications, notification]
      : notifications.map((item, index) => (index === previous ? notification : item));
  if (input.tone === 'success' || input.tone === 'info')
    timers.set(
      input.topic,
      setTimeout(() => dismissNotification(input.topic, notification.id), input.tone === 'info' ? 4000 : 2800),
    );
  emit();
  return notification.id;
}
/** Drop callbacks owned by a closed form without silently dropping its error. */
export function detachNotificationRetry(topic: string, id: string): void {
  notifications = notifications.map(item =>
    item.topic === topic && item.id === id ? { ...item, onRetry: undefined, retryLabel: undefined } : item,
  );
  emit();
}
export function clearNotifications(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  notifications = emptyNotifications;
  emit();
}
function patch(notification: Notification, change: Partial<Notification>): void {
  notifications = notifications.map(item => (item.id === notification.id ? { ...item, ...change } : item));
  emit();
}
async function retry(notification: Notification): Promise<void> {
  const current = notifications.find(item => item.id === notification.id);
  if (!current || current.busy || !current.onRetry) return;
  patch(current, { busy: true });
  try {
    await current.onRetry();
  } catch (caught) {
    patch(current, { tone: 'error', message: caught instanceof Error ? caught.message : '操作仍未完成，请重试。' });
  } finally {
    patch(current, { busy: false });
  }
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => notifications;
const serverSnapshot = () => emptyNotifications;
/** Mount once beside the root Outlet so settings and dialogs share the same notification surface. */
export function NotificationViewport() {
  const items = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return createPortal(
    <ToastStack
      items={items.map(item => ({
        id: item.id,
        tone: item.tone === 'error' ? 'error' : 'success',
        content: item.message,
        action: item.onRetry ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-auto rounded-full px-2 py-0.5 text-inherit underline hover:bg-kb-hover"
            busy={item.busy}
            onClick={() => void retry(item)}
          >
            {item.retryLabel ?? '重试'}
          </Button>
        ) : undefined,
      }))}
      onDismiss={id => {
        const item = items.find(value => value.id === id);
        if (item) dismissNotification(item.topic, id);
      }}
    />,
    toastViewport(),
  );
}
