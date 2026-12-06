package com.donts.backend.agent.infrastructure.engine.research;

import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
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
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.google.common.base.Utf8;
import java.util.List;
import java.util.Map;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 统一只读引用分页读取工具（{@code read_ref}）：支持按会话稳定短句柄 {@code handle}、{@code captureId} 或
 * {@code documentId} 读取，单页上限 32 KiB UTF-8 码点安全截断，并在元数据中保留 {@code sourceUrl}。
 */
@Component
public class UnifiedReadRefTool
    implements ToolHandler<UnifiedReadRefTool.Input, OpenReferenceResult> {
  /** 参数名：会话工作集短句柄。 */
  private static final String FIELD_HANDLE = "handle";

  /** 参数名：收集卡片 ID。 */
  private static final String FIELD_CAPTURE_ID = "captureId";

  /** 参数名：知识文档 ID（透明兼容转发读取）。 */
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
              ToolSchemas.described(
                  ToolSchemas.string(),
                  "会话短句柄（如 m1、d2、o3，支持直接传入 web_search / web_fetch / 工作集返回的 handle）"),
              FIELD_CAPTURE_ID,
              ToolSchemas.described(ToolSchemas.string(), "本人收集卡片 UUID（直接冻结并分页读取卡片富上下文）"),
              FIELD_DOCUMENT_ID,
              ToolSchemas.described(
                  ToolSchemas.string(), "本人知识文档 UUID（透明按当前修订分页读取；如需块大纲请用 read_doc）"),
              FIELD_OFFSET,
              ToolSchemas.described(
                  ToolSchemas.integerRange(0, Integer.MAX_VALUE),
                  "起始 UTF-16 字符偏移（首次省略，续读传 nextOffset）"),
              FIELD_LIMIT,
              ToolSchemas.described(
                  ToolSchemas.integerRange(
                      OpenReference.MIN_PAGE_CHARS, BoundedToolOutput.MAX_MATERIAL_READ_BYTES),
                  "单页最大 UTF-8 字节预算（默认与上限 32768）")),
          List.of(),
          UnifiedReadRefTool::decodeInput);

  /** 会话工作集短句柄打开服务。 */
  private final OpenReference openReference;

  /** 材料冻结与正文读取服务。 */
  private final KnowledgeMaterials materials;

  /** 任务材料阅读进度回写端口。 */
  private final TaskMaterialStore materialStore;

  /** 知识库公开读取与渲染入口。 */
  private final KnowledgeApi knowledge;

  /** 文档阅读工作集登记服务。 */
  private final ConversationDocumentReads documentReads;

  /** 可选注入的会话存储端口，用于查询新冻结材料的永久短句柄。 */
  private final ObjectProvider<ConversationStore> conversations;

  @Autowired
  public UnifiedReadRefTool(
      OpenReference openReference,
      KnowledgeMaterials materials,
      TaskMaterialStore materialStore,
      KnowledgeApi knowledge,
      ConversationDocumentReads documentReads,
      ObjectProvider<ConversationStore> conversations) {
    this.openReference = openReference;
    this.materials = materials;
    this.materialStore = materialStore;
    this.knowledge = knowledge;
    this.documentReads = documentReads;
    this.conversations = conversations;
  }

  public UnifiedReadRefTool(
      OpenReference openReference,
      KnowledgeMaterials materials,
      TaskMaterialStore materialStore,
      KnowledgeApi knowledge,
      ConversationDocumentReads documentReads) {
    this(openReference, materials, materialStore, knowledge, documentReads, null);
  }

  @Override
  public String name() {
    return AgentToolNames.READ_REF;
  }

  @Override
  public String description() {
    return "按会话短句柄 handle、captureId 或 documentId 分页读取材料、收集卡片、文档、产物或提案内容；单页上限 32 KiB UTF-8，返回元数据包含 handle 与 sourceUrl（若有），hasMore 时用 nextOffset 续读。";
  }

  @Override
  public ToolInputSchema<Input> schema(boolean sandboxEnabled) {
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
      if (input.handle() != null) {
        return readByHandle(input, call.lease());
      }
      if (input.captureId() != null) {
        return readByCaptureId(input, call.lease());
      }
      return readByDocumentId(input, call.lease());
    } catch (BusinessException failure) {
      return mapBusinessFailure(failure);
    }
  }

  private ToolOutcome<OpenReferenceResult> readByHandle(Input input, RunLease lease) {
    OpenReferenceResult raw =
        openReference.open(lease, input.handle(), input.offset(), input.limit());
    if (STATUS_UNAVAILABLE.equals(raw.status())) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.NOT_FOUND,
          "reference_unavailable",
          StringUtils.defaultIfBlank(raw.diagnostic(), "引用对象不可用。"),
          false,
          "可调用 search 查找当前会话或知识库中的可用对象。");
    }
    OpenReferenceResult bounded = boundUtf8(raw, input.limit());
    return new ToolOutcome.Succeeded<>(
        bounded,
        "已读取 " + bounded.handle(),
        bounded.ref() == null ? List.of() : List.of(bounded.ref()),
        Map.of());
  }

  private ToolOutcome<OpenReferenceResult> readByCaptureId(Input input, RunLease lease) {
    String captureId = UuidStrings.require(input.captureId());
    MaterialContent frozen = materials.freeze(lease, MaterialView.CAPTURE_PREFIX + captureId);
    String body = materials.content(lease.ownerId(), frozen);
    BoundedToolOutput.TextSlice slice =
        BoundedToolOutput.readText(body, input.offset(), input.limit());
    int nextOffset =
        slice.nextOffset() == null ? input.offset() + slice.text().length() : slice.nextOffset();
    if (materialStore != null) {
      materialStore.recordRead(lease, frozen.metadata().id(), input.offset(), nextOffset);
    }
    MaterialView meta = frozen.metadata();
    CaptureRef ref = new CaptureRef(captureId, Math.max(0L, meta.revision()));
    String handle =
        lookupHandle(lease, WorkRefType.MATERIAL.getCode(), lease.taskId() + ":" + meta.id());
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
            .hasMore(slice.truncated())
            .stale(false)
            .build();
    return new ToolOutcome.Succeeded<>(
        result, "已读取收集卡片 " + meta.title(), List.of(ref), Map.of("materialId", meta.id()));
  }

  private ToolOutcome<OpenReferenceResult> readByDocumentId(Input input, RunLease lease) {
    String documentId = UuidStrings.require(input.documentId());
    KnowledgeApi.DocumentSnapshot snapshot = knowledge.readSnapshot(lease.ownerId(), documentId);
    String markdown = knowledge.renderMarkdown(snapshot.content()).markdown();
    if (documentReads != null) {
      documentReads.record(lease, snapshot.id(), snapshot.title(), snapshot.revision());
    }
    BoundedToolOutput.TextSlice slice =
        BoundedToolOutput.readText(markdown, input.offset(), input.limit());
    int nextOffset =
        slice.nextOffset() == null ? input.offset() + slice.text().length() : slice.nextOffset();
    DocumentRef ref = new DocumentRef(snapshot.id(), snapshot.revision());
    String handle = lookupHandle(lease, WorkRefType.DOCUMENT.getCode(), ref.objectKey());
    OpenReferenceResult result =
        OpenReferenceResult.builder()
            .handle(handle)
            .ref(ref)
            .title(snapshot.title())
            .versionLabel("r" + snapshot.revision())
            .status("current")
            .sourceUrl(null)
            .content(slice.text())
            .offset(input.offset())
            .nextOffset(nextOffset)
            .hasMore(slice.truncated())
            .stale(false)
            .build();
    return new ToolOutcome.Succeeded<>(result, "已读取文档 " + snapshot.title(), List.of(ref), Map.of());
  }

  private String lookupHandle(RunLease lease, String refType, String objectKey) {
    ConversationStore store = conversations == null ? null : conversations.getIfAvailable();
    if (store == null) {
      return null;
    }
    return store
        .findReferenceHandle(lease.ownerId(), lease.conversationId(), refType, objectKey)
        .orElse(null);
  }

  private static OpenReferenceResult boundUtf8(OpenReferenceResult raw, int maxBytes) {
    String content = raw.content();
    if (StringUtils.isEmpty(content) || Utf8.encodedLength(content) <= maxBytes) {
      return raw;
    }
    BoundedToolOutput.TextSlice slice = BoundedToolOutput.readText(content, 0, maxBytes);
    int nextOffset = raw.offset() + slice.text().length();
    return raw.toBuilder()
        .content(slice.text())
        .nextOffset(nextOffset)
        .hasMore(raw.hasMore() || slice.truncated())
        .build();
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
            BoundedToolOutput.MAX_MATERIAL_READ_BYTES,
            OpenReference.MIN_PAGE_CHARS,
            BoundedToolOutput.MAX_MATERIAL_READ_BYTES);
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
