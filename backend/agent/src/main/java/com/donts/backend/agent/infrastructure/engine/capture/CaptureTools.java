package com.donts.backend.agent.infrastructure.engine.capture;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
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
import java.util.Optional;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

@Component
@RequiredArgsConstructor
public class CaptureTools {
  /**
   * 读取本人收集卡片并冻结为材料的工具名称。
   */
  public static final String READ = AgentToolNames.READ_CAPTURE;

  /**
   * 创建收集条目提案的工具名称，执行仍由产品授权控制。
   */
  public static final String CREATE = AgentToolNames.CREATE_CAPTURE_NOTE;

  /**
   * 收集卡片标识字段名。
   */
  private static final String CAPTURE_ID = "captureId";

  /**
   * 材料分页起始偏移字段名，单位为字符。
   */
  private static final String OFFSET = "offset";

  /**
   * 新建收集条目的标题字段名。
   */
  private static final String TITLE = "title";

  /**
   * 新建收集条目的正文文本字段名。
   */
  private static final String TEXT = "text";

  /**
   * 收集模块公开API，校验新建纯文字条目的业务规则。
   */
  private final CaptureAgentApi captures;

  /**
   * 任务材料服务，负责冻结读取证据与有界内容。
   */
  private final KnowledgeMaterials materials;

  /**
   * 创建不可变提案并读取审批结果。
   */
  private final ApprovalService approvals;

  /**
   * 隔离阻塞模型与工具调用的有界调度器。
   */
  private final Scheduler agentBlockingScheduler;

  private static String text(Map<String, Object> input, String key) {
    if (!(input.get(key) instanceof String s) || s.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return (String) input.get(key);
  }

  public Toolkit toolkit(RunLease lease) {
    return toolkit(lease, ApprovalMode.DEFAULT);
  }

  public Toolkit toolkit(RunLease lease, ApprovalMode approvalMode) {
    Toolkit toolkit = new Toolkit();
    ToolInputSchema<Map<String, Object>> schema =
        ToolInputSchema.object(
            Map.of(
                CAPTURE_ID,
                ToolSchemas.string(),
                OFFSET,
                ToolSchemas.integerRange(0, Integer.MAX_VALUE)),
            List.of(CAPTURE_ID),
            Function.identity());
    ToolBase.Builder readDefinition =
        ToolBase.builder()
            .name(READ)
            .description(
                "读取本人已保存收集卡片（含原始内容、AI摘要、图片OCR说明、网页正文快照、标签与追记）并冻结为材料；不能修改现有卡片。首次省略 offset，有下一页时传回 nextOffset（UTF-16 单元），每页最多12000。")
            .readOnly(true)
            .concurrencySafe(false)
            .inputSchema(schema.jsonSchema());
    toolkit.registerTool(
        new ToolBase(readDefinition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam p) {
            return Mono.fromCallable(
                    () -> {
                      String captureId;
                      int offset;
                      try {
                        Map<String, Object> input = schema.decode(p.getInput());
                        captureId = ToolInputSchema.text(input, CAPTURE_ID);
                        offset = ToolInputSchema.integer(input, OFFSET, 0, 0, Integer.MAX_VALUE);
                      } catch (IllegalArgumentException invalid) {
                        return ToolResultBlock.error(
                                "invalid_tool_arguments: " + invalid.getMessage())
                            .withIdAndName(p.getToolUseBlock().getId(), READ);
                      }
                      MaterialPage material =
                          materials.read(lease, MaterialView.CAPTURE_PREFIX + captureId, offset);
                      return ToolResultBlock.text(JsonUtils.toJson(material))
                          .withIdAndName(p.getToolUseBlock().getId(), READ);
                    })
                .subscribeOn(agentBlockingScheduler);
          }
        });
    ToolBase.Builder createDefinition =
        ToolBase.builder()
            .name(CREATE)
            .description("新建未发布纯文字收集条目。只能创建新条目，不能覆盖、归档、发布或添加附件。Bypass 或命中授权时直接写入，否则暂停供用户审阅。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    Map.of(TITLE, ToolSchemas.string(), TEXT, ToolSchemas.string()),
                    List.of(TEXT)));
    toolkit.registerTool(
        new ToolBase(createDefinition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam p) {
            return Mono.fromCallable(() -> invokeCreate(lease, p.getToolUseBlock(), approvalMode))
                .subscribeOn(agentBlockingScheduler);
          }
        });
    return toolkit;
  }

  private ToolResultBlock invokeCreate(RunLease lease, ToolUseBlock call, ApprovalMode mode) {
    Object title = call.getInput() == null ? null : call.getInput().get(TITLE);
    if (title != null && !(title instanceof String)) {
      return ToolResultBlock.error("invalid_argument: title 必须为字符串")
          .withIdAndName(call.getId(), CREATE);
    }
    String text;
    try {
      text = text(call.getInput() == null ? Map.of() : call.getInput(), TEXT);
    } catch (BusinessException invalid) {
      return ToolResultBlock.error("invalid_argument: text 不能为空")
          .withIdAndName(call.getId(), CREATE);
    }
    ProposalSummary proposal =
        approvals.prepareCapture(lease, call.getId(), captures.validateNote((String) title, text));
    boolean applied = approvals.tryAutoCapture(lease, proposal.id(), mode == ApprovalMode.BYPASS);
    if (applied) {
      ProposalSummary resolved = approvals.inspect(lease.ownerId(), proposal.id());
      Map<String, Object> body =
          resolved != null && resolved.receipt() != null
              ? Map.of("status", "applied", "receipt", resolved.receipt())
              : Map.of("status", "applied", "proposalId", proposal.id());
      return ToolResultBlock.text(JsonUtils.toJson(body))
          .withState(ToolResultState.SUCCESS)
          .withIdAndName(call.getId(), CREATE);
    }
    throw new ToolSuspendException("awaiting_approval");
  }

  /** 准备收集提案并按审批模式尝试自动应用；Bypass 模式下自动应用（核验设备有效），否则需命中设备收集授权。 */
  public Optional<ProposalSummary> prepareForDecision(
      RunLease l, ToolUseBlock call, ApprovalMode mode) {
    if (!CREATE.equals(call.getName())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Object title = call.getInput().get(TITLE);
    if (title != null && !(title instanceof String)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ProposalSummary p =
        approvals.prepareCapture(
            l, call.getId(), captures.validateNote((String) title, text(call.getInput(), TEXT)));
    return approvals.tryAutoCapture(l, p.id(), mode == ApprovalMode.BYPASS)
        ? Optional.empty()
        : Optional.of(p);
  }
}
