import { type QueryClient, QueryClientContext } from '@tanstack/react-query';
import { useContext, useEffect } from 'react';

/** 收集创建/变更后刷新标签计数与视图统计。 */
export function invalidateCaptureCounts(client: QueryClient) {
  void client.invalidateQueries({ queryKey: ['captures', 'stats'] });
  void client.invalidateQueries({ queryKey: ['captures', 'tags'] });
}

// 多个收集箱消费者共享同一个 QueryClient 事件监听。
const subscriptions = new WeakMap<QueryClient, { users: number; receive: () => void }>();
export function useCaptureCountEvents(eventName: string) {
  const client = useContext(QueryClientContext);
  useEffect(() => {
    if (!client) return;
    let subscription = subscriptions.get(client);
    if (!subscription) {
      subscription = { users: 0, receive: () => invalidateCaptureCounts(client) };
      subscriptions.set(client, subscription);
      window.addEventListener(eventName, subscription.receive);
    }
    subscription.users++;
    return () => {
      subscription.users--;
      if (subscription.users === 0) {
        window.removeEventListener(eventName, subscription.receive);
        subscriptions.delete(client);
      }
    };
  }, [client, eventName]);
}
