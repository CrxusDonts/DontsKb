/** Keeps the conversation footprint while its code or initial content is loading. */
export function AgentRouteLoading() {
  return (
    <div
      role="status"
      aria-label="正在载入对话"
      aria-busy="true"
      className="mx-auto flex min-h-0 w-full max-w-[680px] flex-1 flex-col px-4 py-5"
    >
      <span className="sr-only">正在载入对话</span>
      <div aria-hidden className="space-y-5 motion-safe:animate-pulse">
        <div className="ml-auto h-10 w-3/5 rounded-kb-card bg-kb-subtle" />
        <div className="space-y-3 pt-5">
          <div className="h-3 w-24 rounded-full bg-kb-subtle" />
          <div className="h-3 w-5/6 rounded-full bg-kb-subtle" />
          <div className="h-3 w-4/6 rounded-full bg-kb-subtle" />
        </div>
      </div>
      <div
        aria-hidden
        className="mt-auto h-24 shrink-0 rounded-kb-card border border-kb-line bg-kb-subtle motion-safe:animate-pulse"
      />
    </div>
  );
}
