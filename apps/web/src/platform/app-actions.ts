export type PlatformAppAction =
  | { type: 'navigate'; href: string; onError?: () => void }
  | { type: 'back'; fallback?: () => void }
  | { type: 'quick-capture'; onError?: () => void };

type Handler = (action: PlatformAppAction) => void;
type Delivery = (deliver: () => void) => void | Promise<void>;

/** 原生事件可能早于 React 注册处理器到达，按顺序保留。 */
export function createPlatformAppActions() {
  let handler: Handler | undefined;
  const pending: { action: PlatformAppAction; delivery?: Delivery }[] = [];
  let delivering = false;
  const flush = () => {
    if (delivering) return;
    while (handler && pending.length) {
      const item = pending.shift()!;
      const deliver = () => {
        if (handler) handler(item.action);
        else pending.unshift(item);
      };
      if (item.delivery) {
        delivering = true;
        Promise.resolve(item.delivery(deliver)).finally(() => {
          delivering = false;
          flush();
        });
        return;
      }
      deliver();
    }
  };
  return {
    dispatch(action: PlatformAppAction, delivery?: Delivery) {
      pending.push({ action, ...(delivery ? { delivery } : {}) });
      flush();
    },
    register(next: Handler) {
      handler = next;
      flush();
      return () => {
        if (handler === next) handler = undefined;
      };
    },
  };
}
export const platformAppActions = createPlatformAppActions();
