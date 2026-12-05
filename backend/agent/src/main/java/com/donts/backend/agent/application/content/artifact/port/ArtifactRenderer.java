package com.donts.backend.agent.application.content.artifact.port;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.List;

/**
 * 固定版本、受限进程中的真实渲染，不接受任意脚本。
 */
public interface ArtifactRenderer {
  List<RenderedPage> render(RunLease lease, ArtifactKind kind, ValidatedSource source);

  /**
   * 执行固定离线渲染并返回完整诊断结果；传入健康活跃沙箱会话时优先复用该实例避免重复冷启。
   *
   * @param lease 当前运行租约
   * @param kind 作品类型
   * @param source 已校验源码
   * @param activeSession 可选的活跃远端会话；为空或不健康时回落到独立临时渲染实例
   * @return 完整渲染结果（含页面列表、外链拦截标记与受控诊断错误）
   */
  default RenderOutcome renderOutcome(
      RunLease lease,
      ArtifactKind kind,
      ValidatedSource source,
      ActiveRenderSession activeSession) {
    return new RenderOutcome(render(lease, kind, source), false, List.of());
  }

  /** 当前任务是否具备远端 E2B 离线渲染能力（用于 HTML 视觉自检降级判定）。 */
  default boolean supportsHtmlRender(RunLease lease) {
    return false;
  }

  /** 当前账号/任务是否已配置 E2B 渲染环境（未配置时 Mermaid 软降级，内联 drawio/html 明确提示）。 */
  default boolean isConfigured(RunLease lease) {
    return supportsHtmlRender(lease);
  }
}
