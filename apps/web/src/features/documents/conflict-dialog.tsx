interface ConflictDialogProps {
  busy?: boolean;
  onKeepCopy: () => void;
  onUseServer: () => void;
  onLater: () => void;
}

export function ConflictDialog({ busy = false, onKeepCopy, onUseServer, onLater }: ConflictDialogProps) {
  return (
    <div className="document-dialog-backdrop">
      <section className="document-dialog" role="dialog" aria-modal="true" aria-labelledby="conflict-dialog-title">
        <div className="document-dialog-kicker">需要选择版本</div>
        <h2 id="conflict-dialog-title">保存冲突</h2>
        <p>服务器上的内容已发生变化。本地草稿会保留，DontsKb 不会自动合并结构化内容。</p>
        <div className="document-dialog-actions">
          <button type="button" disabled={busy} onClick={onKeepCopy} autoFocus>保留为副本</button>
          <button type="button" disabled={busy} onClick={onUseServer}>使用服务器版本</button>
          <button type="button" disabled={busy} onClick={onLater}>稍后处理</button>
        </div>
      </section>
    </div>
  );
}
