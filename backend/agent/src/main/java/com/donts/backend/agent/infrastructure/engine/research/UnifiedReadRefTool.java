package com.donts.backend.agent.infrastructure.engine.research;

import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.domain.task.service.TextPage;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

/**
 * 统一只读引用分页读取工具（{@code read_ref}）：支持按会话稳定短句柄 {@code handle}、{@code captureId} 或
 * {@code documentId} 读取，单页上限 32 KiB UTF-8 码点安全截断，并在元数据中保留 {@code sourceUrl}。
 */
@Component
@RequiredArgsConstructor
public class UnifiedReadRefTool
    implements ToolHandler<UnifiedReadRefTool.Input, OpenReferenceResult> {
  /** 参数名：会话工作集短句柄。 */
  private static final String FIELD_HANDLE = "handle";

  /** 参数名：收集卡片 ID。 */
  private static final String FIELD_CAPTURE_ID = "captureId";

  /** 参数名：知识文档 ID（读取当前修订）。 */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /** 参数名：起始字符偏移。 */
  private static final String FIELD_OFFSET = "offset";

  /** 参数名：单页最大 UTF-8 字节预算。 */
  private static final String FIELD_LIMIT = "limit";

  /** 不可用状态编码。 */
  private static final String STATUS_UNAVAILABLE = "unavailable";

  /** 统一入参模式定义。 */
  private static final ToolInputSchema<Input> SCHEMA =
      ToolInputSchema.object(
          Map.of(
              FIELD_HANDLE,
              ToolSchemas.string(),
              FIELD_CAPTURE_ID,
              ToolSchemas.string(),
              FIELD_DOCUMENT_ID,
              ToolSchemas.string(),
              FIELD_OFFSET,
              ToolSchemas.described(
                  ToolSchemas.integerRange(0, Integer.MAX_VALUE), "续读传 nextOffset（UTF-16）"),
              FIELD_LIMIT,
              ToolSchemas.described(
                  ToolSchemas.integerRange(TextPage.MIN_READ_BYTES, TextPage.MAX_READ_BYTES),
                  "每页 UTF-8 字节数，默认取上限")),
          List.of(),
          UnifiedReadRefTool::decodeInput);

  /** 会话工作集短句柄打开服务。 */
  private final OpenReference openReference;

  /** 材料冻结与正文读取服务。 */
  private final KnowledgeMaterials materials;

  /** 任务材料阅读进度回写端口。 */
  private final TaskMaterialStore materialStore;

  /** 冻结收集材料对应的会话短句柄。 */
  private final ConversationStore conversations;

  @Override
  public String name() {
    return AgentToolNames.READ_REF;
  }

  @Override
  public String description() {
    return "分页读材料、任务附件、卡片、文档、产物或提案。句柄 handle、captureId、documentId 三选一。需块大纲用 read_doc。";
  }

  @Override
  public ToolInputSchema<Input> inputSchema(boolean readOnly) {
    return SCHEMA;
  }

  @Override
  public ToolAccessMode accessMode() {
    return ToolAccessMode.READ_ONLY;
  }

  @Override
  public boolean concurrencySafe() {
    return true;
  }

  @Override
  public ToolOutcome<OpenReferenceResult> invoke(Input input, ToolCall call) {
    try {
      if (input.captureId() != null) {
        return readByCaptureId(input, call.lease());
      }
      OpenReferenceResult raw =
          input.handle() != null
              ? openReference.open(call.lease(), input.handle(), input.offset(), input.limit())
              : openReference.openCurrentDocument(
                  call.lease(),
                  UuidStrings.require(input.documentId()),
                  input.offset(),
                  input.limit());
      return result(raw);
    } catch (BusinessException failure) {
      return mapBusinessFailure(failure);
    }
  }

  private ToolOutcome<OpenReferenceResult> result(OpenReferenceResult raw) {
    if (STATUS_UNAVAILABLE.equals(raw.status())) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.NOT_FOUND,
          "reference_unavailable",
          StringUtils.defaultIfBlank(raw.diagnostic(), "引用对象不可用。"),
          false,
          "可调用 search 查找当前会话或知识库中的可用对象。");
    }
    return new ToolOutcome.Succeeded<>(
        raw,
        "已读取 " + StringUtils.defaultIfBlank(raw.handle(), raw.title()),
        raw.ref() == null ? List.of() : List.of(raw.ref()),
        Map.of());
  }

  private ToolOutcome<OpenReferenceResult> readByCaptureId(Input input, RunLease lease) {
    String captureId = UuidStrings.require(input.captureId());
    MaterialContent frozen = materials.freeze(lease, MaterialView.CAPTURE_PREFIX + captureId);
    String body = materials.content(lease.ownerId(), frozen);
    TextPage slice = TextPage.bytes(body, input.offset(), input.limit());
    int nextOffset = slice.nextOffset();
    if (materialStore != null && StringUtils.isNotBlank(slice.text())) {
      materialStore.recordRead(lease, frozen.metadata().id(), input.offset(), nextOffset);
    }
    MaterialView meta = frozen.metadata();
    CaptureRef ref = new CaptureRef(captureId, Math.max(0L, meta.revision()));
    String handle =
        conversations
            .findReferenceHandle(
                lease.ownerId(),
                lease.conversationId(),
                WorkRefType.MATERIAL.getCode(),
                lease.taskId() + ":" + meta.id())
            .orElse(null);
    OpenReferenceResult result =
        OpenReferenceResult.builder()
            .handle(handle)
            .ref(ref)
            .title(meta.title())
            .versionLabel("r" + meta.revision())
            .status("frozen")
            .sourceUrl(meta.sourceUrl())
            .content(slice.text())
            .offset(input.offset())
            .nextOffset(nextOffset)
            .hasMore(slice.hasMore())
            .stale(false)
            .build();
    return new ToolOutcome.Succeeded<>(
        result, "已读取收集卡片 " + meta.title(), List.of(ref), Map.of("materialId", meta.id()));
  }

  private static ToolOutcome<OpenReferenceResult> mapBusinessFailure(BusinessException failure) {
    if (failure.getCode() == ErrorCode.NOT_FOUND) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.NOT_FOUND,
          "reference_not_found",
          "目标引用、收集卡片或文档不存在或无权访问。",
          true,
          "使用 search 获取当前账号或会话中可用的对象标识与 handle。");
    }
    if (failure.getCode() == ErrorCode.INVALID_INPUT) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.INVALID_ARGUMENTS,
          "invalid_reference_arguments",
          "引用标识或分页偏移无效。",
          true,
          "确认 handle/captureId/documentId 合法，首次读取省略 offset。");
    }
    throw failure;
  }

  private static Input decodeInput(Map<String, Object> args) {
    String handle = StringUtils.stripToNull(ToolInputSchema.text(args, FIELD_HANDLE));
    String captureId = StringUtils.stripToNull(ToolInputSchema.text(args, FIELD_CAPTURE_ID));
    String documentId = StringUtils.stripToNull(ToolInputSchema.text(args, FIELD_DOCUMENT_ID));
    int supplied =
        (handle != null ? 1 : 0) + (captureId != null ? 1 : 0) + (documentId != null ? 1 : 0);
    if (supplied != 1) {
      throw new IllegalArgumentException("handle、captureId、documentId 必须且仅能提供其中一项");
    }
    int offset = ToolInputSchema.integer(args, FIELD_OFFSET, 0, 0, Integer.MAX_VALUE);
    int limit =
        ToolInputSchema.integer(
            args,
            FIELD_LIMIT,
            TextPage.MAX_READ_BYTES,
            TextPage.MIN_READ_BYTES,
            TextPage.MAX_READ_BYTES);
    return new Input(handle, captureId, documentId, offset, limit);
  }

  /**
   * 统一引用读取入参。
   *
   * @param handle 会话工作集短句柄（三选一）
   * @param captureId 收集卡片 ID（三选一）
   * @param documentId 知识文档 ID（三选一）
   * @param offset UTF-16 起始偏移
   * @param limit 单页 UTF-8 字节上限
   */
  public record Input(String handle, String captureId, String documentId, int offset, int limit) {}
}
