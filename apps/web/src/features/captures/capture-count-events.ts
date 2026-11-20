import { QueryClientContext, type QueryClient } from '@tanstack/react-query';
import { useContext, useEffect } from 'react';

export function invalidateCaptureCounts(client: QueryClient) {
  void client.invalidateQueries({ queryKey: ['captures', 'count'] });
  void client.invalidateQueries({ queryKey: ['captures', 'tags'] });
  void client.invalidateQueries({ queryKey: ['shell', 'capture-inbox-count'] });
}

// Sidebar and list consumers share one listener per QueryClient, including outside the inbox route.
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
