import { type QueryClient, QueryClientContext } from '@tanstack/react-query';
import { useContext, useEffect } from 'react';
import { queryKeys } from '../../app/query-keys';

/** 收集创建/变更后刷新标签计数与视图统计。 */
export function invalidateCaptureCounts(client: QueryClient) {
  void client.invalidateQueries({ queryKey: queryKeys.captures.stats });
  void client.invalidateQueries({ queryKey: queryKeys.captures.tags });
}

// 多个收集箱消费者按 (QueryClient, eventName) 共享事件监听。
const subscriptions = new WeakMap<QueryClient, Map<string, { users: number; receive: () => void }>>();
export function useCaptureCountEvents(eventName: string) {
  const client = useContext(QueryClientContext);
  useEffect(() => {
    if (!client) return;
    let byEvent = subscriptions.get(client);
    if (!byEvent) {
      byEvent = new Map();
      subscriptions.set(client, byEvent);
    }
    let subscription = byEvent.get(eventName);
    if (!subscription) {
      subscription = {
        users: 0,
        receive: () => {
          invalidateCaptureCounts(client);
          void client.invalidateQueries({ queryKey: queryKeys.captures.recentRoot });
          void client.invalidateQueries({ queryKey: queryKeys.workspaceActivity.root });
          // 收集箱未挂载时，首页也可以新增卡片。再次进入时重新读取列表。
          void client.invalidateQueries({
            queryKey: queryKeys.captures.listRoot,
            type: 'inactive',
            refetchType: 'none',
          });
        },
      };
      byEvent.set(eventName, subscription);
      window.addEventListener(eventName, subscription.receive);
    }
    subscription.users++;
    return () => {
      subscription.users--;
      if (subscription.users === 0) {
        window.removeEventListener(eventName, subscription.receive);
        byEvent.delete(eventName);
        if (byEvent.size === 0) subscriptions.delete(client);
      }
    };
  }, [client, eventName]);
}
