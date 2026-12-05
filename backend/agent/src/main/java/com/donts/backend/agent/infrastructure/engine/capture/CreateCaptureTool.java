package com.donts.backend.agent.infrastructure.engine.capture;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
import io.agentscope.core.tool.Toolkit;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/** 面向 AgentScope 的纯文字收集箱创建工具（{@code create_capture}）：Bypass 或持有授权时直写，否则冻结提案单跳挂起。 */
@Component
@RequiredArgsConstructor
public class CreateCaptureTool {
  /** 审批挂起原因编码。 */
  private static final String SUSPEND_REASON = "awaiting_approval";

  /** 参数名：可选标题。 */
  private static final String FIELD_TITLE = "title";

  /** 参数名：必填正文。 */
  private static final String FIELD_TEXT = "text";

  /** 响应字段：状态。 */
  private static final String FIELD_STATUS = "status";

  /** 响应状态：已落地应用。 */
  private static final String STATUS_APPLIED = "applied";

  /** 收集模块公开校验入口。 */
  private final CaptureAgentApi captures;

  /** 不可变审批提案与自动收集写入服务。 */
  private final ApprovalService approvals;

  /** 隔离阻塞 I/O 的有界调度器。 */
  private final Scheduler agentBlockingScheduler;

  /**
   * 构造只含 {@code create_capture} 的工具箱。
   *
   * @param lease 当前运行可信租约
   * @param approvalMode 当前任务审批模式
   * @return 装配好的 Toolkit
   */
  public Toolkit toolkit(RunLease lease, ApprovalMode approvalMode) {
    Toolkit toolkit = new Toolkit();
    Map<String, Object> schema =
        ToolSchemas.object(
            Map.of(
                FIELD_TITLE,
                ToolSchemas.described(ToolSchemas.string(), "可选卡片标题"),
                FIELD_TEXT,
                ToolSchemas.described(ToolSchemas.string(), "必填纯文字正文内容（禁止仅传裸 URL）")),
            List.of(FIELD_TEXT));
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentToolNames.CREATE_CAPTURE)
            .description("新建未发布纯文字收集卡片。仅创建新条目，不可覆盖、归档或添加附件；Bypass 或已授权时直写，否则暂停等待用户确认。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(schema);
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            return Mono.fromCallable(
                    () -> invokeCreate(lease, param.getToolUseBlock(), approvalMode))
                .subscribeOn(agentBlockingScheduler);
          }
        });
    return toolkit;
  }

  private ToolResultBlock invokeCreate(RunLease lease, ToolUseBlock call, ApprovalMode mode) {
    Map<String, Object> input = call.getInput() == null ? Map.of() : call.getInput();
    Object rawTitle = input.get(FIELD_TITLE);
    if (rawTitle != null && !(rawTitle instanceof String)) {
      return ToolResultBlock.error("invalid_argument: title 必须为字符串")
          .withIdAndName(call.getId(), AgentToolNames.CREATE_CAPTURE);
    }
    if (!(input.get(FIELD_TEXT) instanceof String text) || StringUtils.isBlank(text)) {
      return ToolResultBlock.error("invalid_argument: text 不能为空")
          .withIdAndName(call.getId(), AgentToolNames.CREATE_CAPTURE);
    }
    CaptureAgentApi.Note validated;
    try {
      validated = captures.validateNote((String) rawTitle, text);
    } catch (BusinessException invalid) {
      return ToolResultBlock.error("invalid_argument: " + invalid.getCode().getDesc())
          .withIdAndName(call.getId(), AgentToolNames.CREATE_CAPTURE);
    }
    ProposalSummary proposal = approvals.prepareCapture(lease, call.getId(), validated);
    boolean applied = approvals.tryAutoCapture(lease, proposal.id(), mode == ApprovalMode.BYPASS);
    if (applied) {
      ProposalSummary resolved = approvals.inspect(lease.ownerId(), proposal.id());
      Map<String, Object> body =
          resolved != null && resolved.receipt() != null
              ? Map.of(FIELD_STATUS, STATUS_APPLIED, "receipt", resolved.receipt())
              : Map.of(FIELD_STATUS, STATUS_APPLIED, "proposalId", proposal.id());
      return ToolResultBlock.text(JsonUtils.toJson(body))
          .withState(ToolResultState.SUCCESS)
          .withIdAndName(call.getId(), AgentToolNames.CREATE_CAPTURE);
    }
    throw new ToolSuspendException(SUSPEND_REASON);
  }
}
