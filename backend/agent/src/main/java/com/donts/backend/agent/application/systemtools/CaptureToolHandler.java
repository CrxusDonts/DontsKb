package com.donts.backend.agent.application.systemtools;

import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optInt;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optString;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.reqString;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolActionSchema;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.capture.api.CaptureManageApi;
import com.donts.backend.capture.api.dto.CaptureDetail;
import com.donts.backend.capture.api.dto.ListCapturesQuery;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/** 收集箱统一管理工具（4 个只读查询 + 11 个可逆写操作；不暴露物理永久删除）。 */
@Component
public class CaptureToolHandler implements ToolHandler<Map<String, Object>, Object> {
  /** 只读操作：分页列出收集卡片。 */
  static final String ACTION_LIST = "list";

  /** 只读操作：统计各视图收集卡片数。 */
  static final String ACTION_STATS = "stats";

  /** 只读操作：读取单张收集卡片详情。 */
  static final String ACTION_GET = "get";

  /** 只读操作：列出收集箱标签及计数。 */
  static final String ACTION_LIST_TAGS = "list_tags";

  /** 写操作：新建收集卡片。 */
  static final String ACTION_CREATE = "create";

  /** 写操作：局部更新收集卡片。 */
  static final String ACTION_UPDATE = "update";

  /** 写操作：追加追记。 */
  static final String ACTION_ADD_ENTRY = "add_entry";

  /** 写操作：修改追记。 */
  static final String ACTION_UPDATE_ENTRY = "update_entry";

  /** 写操作：删除单条追记。 */
  static final String ACTION_DELETE_ENTRY = "delete_entry";

  /** 写操作：添加标签。 */
  static final String ACTION_ADD_TAG = "add_tag";

  /** 写操作：移除标签。 */
  static final String ACTION_REMOVE_TAG = "remove_tag";

  /** 写操作：移入回收站。 */
  static final String ACTION_TRASH = "trash";

  /** 写操作：从回收站恢复。 */
  static final String ACTION_RESTORE = "restore";

  /** 写操作：晋升为知识文档。 */
  static final String ACTION_PROMOTE = "promote";

  /** 写操作：刷新网页快照。 */
  static final String ACTION_REFRESH_SNAPSHOT = "refresh_snapshot";

  /** 动作参数表同时生成模型说明和执行前校验。 */
  private static final ToolActionSchema.Views SCHEMA =
      new ToolActionSchema()
          .action(
              ACTION_LIST,
              List.of(),
              SystemActionFields.VIEW,
              SystemActionFields.KIND,
              SystemActionFields.TAG,
              SystemActionFields.QUERY,
              SystemActionFields.CURSOR,
              SystemActionFields.LIMIT)
          .action(ACTION_STATS, List.of())
          .action(ACTION_GET, List.of(SystemActionFields.CAPTURE_ID))
          .action(ACTION_LIST_TAGS, List.of())
          .action(
              ACTION_CREATE,
              List.of(),
              SystemActionFields.RAW_TEXT,
              SystemActionFields.SOURCE_URL,
              SystemActionFields.TITLE,
              SystemActionFields.ENTRY,
              SystemActionFields.TAGS,
              SystemActionFields.ASSET_IDS)
          .action(
              ACTION_UPDATE,
              List.of(SystemActionFields.CAPTURE_ID),
              SystemActionFields.CLEAR_TITLE,
              SystemActionFields.TITLE,
              SystemActionFields.PINNED,
              SystemActionFields.ARCHIVED,
              SystemActionFields.BASE_REVISION)
          .action(ACTION_ADD_ENTRY, List.of(SystemActionFields.CAPTURE_ID, SystemActionFields.BODY))
          .action(
              ACTION_UPDATE_ENTRY,
              List.of(
                  SystemActionFields.CAPTURE_ID,
                  SystemActionFields.ENTRY_ID,
                  SystemActionFields.BODY))
          .action(
              ACTION_DELETE_ENTRY,
              List.of(SystemActionFields.CAPTURE_ID, SystemActionFields.ENTRY_ID))
          .action(
              ACTION_ADD_TAG, List.of(SystemActionFields.CAPTURE_ID, SystemActionFields.TAG_NAME))
          .action(
              ACTION_REMOVE_TAG,
              List.of(SystemActionFields.CAPTURE_ID, SystemActionFields.TAG_NAME))
          .action(ACTION_TRASH, List.of(SystemActionFields.CAPTURE_ID))
          .action(ACTION_RESTORE, List.of(SystemActionFields.CAPTURE_ID))
          .action(
              ACTION_PROMOTE,
              List.of(SystemActionFields.CAPTURE_ID),
              SystemActionFields.TITLE,
              SystemActionFields.PARENT_ID,
              SystemActionFields.POSITION)
          .action(ACTION_REFRESH_SNAPSHOT, List.of(SystemActionFields.CAPTURE_ID))
          .build(AgentToolNames.CAPTURE, buildFields());

  /** 收集箱跨模块管理公开接口。 */
  private final CaptureManageApi captures;

  /** 审批与提案准备服务。 */
  private final ApprovalService approvals;

  /** 可选注入的会话引用存储端口，用于登记并返回 {@code c<n>}/{@code d<n>} 会话短句柄。 */
  private final ObjectProvider<ConversationStore> conversations;

  @Autowired
  public CaptureToolHandler(
      CaptureManageApi captures,
      ApprovalService approvals,
      ObjectProvider<ConversationStore> conversations) {
    this.captures = captures;
    this.approvals = approvals;
    this.conversations = conversations;
  }

  public CaptureToolHandler(CaptureManageApi captures, ApprovalService approvals) {
    this(captures, approvals, null);
  }

  @Override
  public String name() {
    return AgentToolNames.CAPTURE;
  }

  @Override
  public String description() {
    return "查询和管理收集箱。create 至少提供 rawText 或 sourceUrl。不能永久删除。";
  }

  @Override
  public ToolInputSchema<Map<String, Object>> inputSchema(boolean readOnly) {
    return SCHEMA.select(readOnly);
  }

  @Override
  public ToolAccessMode accessMode() {
    return ToolAccessMode.APPROVAL_REQUIRED;
  }

  @Override
  public ToolOutcome<Object> invoke(Map<String, Object> args, ToolCall call) {
    String ownerId = call.lease().ownerId();
    String action = reqString(args, SystemActionFields.ACTION);
    return switch (action) {
      case ACTION_LIST -> readList(ownerId, args);
      case ACTION_STATS ->
          new ToolOutcome.Succeeded<>(captures.stats(ownerId), "已读取收集箱统计", List.of(), Map.of());
      case ACTION_GET -> readGet(call.lease(), args);
      case ACTION_LIST_TAGS ->
          new ToolOutcome.Succeeded<>(
              captures.listTags(ownerId), "已读取收集箱标签列表", List.of(), Map.of());
      default -> {
        SystemActionPayload payload = CaptureWritePayloads.build(captures, ownerId, action, args);
        ToolOutcome<Object> outcome = SystemActionToolSupport.submitWrite(approvals, call, payload);
        yield attachWriteHandle(call.lease(), action, payload, outcome);
      }
    };
  }

  private ToolOutcome<Object> readList(String ownerId, Map<String, Object> args) {
    ListCapturesQuery query =
        ListCapturesQuery.builder()
            .view(optString(args, SystemActionFields.VIEW))
            .kind(optString(args, SystemActionFields.KIND))
            .tag(optString(args, SystemActionFields.TAG))
            .query(optString(args, SystemActionFields.QUERY))
            .cursor(optString(args, SystemActionFields.CURSOR))
            .limit(optInt(args, SystemActionFields.LIMIT))
            .build();
    return new ToolOutcome.Succeeded<>(
        captures.list(ownerId, query), "已列出收集卡片", List.of(), Map.of());
  }

  private ToolOutcome<Object> readGet(RunLease lease, Map<String, Object> args) {
    String captureId = reqString(args, SystemActionFields.CAPTURE_ID);
    CaptureDetail detail = captures.get(lease.ownerId(), captureId);
    CaptureRef ref = new CaptureRef(detail.id(), Math.max(0L, detail.revision()));
    String handle =
        registerRefHandle(lease, ref, detail.displayTitle(), Math.max(0L, detail.revision()));
    Map<String, Object> metadata =
        StringUtils.isBlank(handle)
            ? Map.of()
            : Map.of(
                "handle", handle, "refLink", MaterialCitationCanonicalizer.REF_SCHEME + handle);
    return new ToolOutcome.Succeeded<>(
        detail, "已读取收集卡片：" + detail.displayTitle(), List.of(ref), metadata);
  }

  @SuppressWarnings("unchecked")
  private ToolOutcome<Object> attachWriteHandle(
      RunLease lease, String action, SystemActionPayload payload, ToolOutcome<Object> outcome) {
    if (!(outcome instanceof ToolOutcome.Succeeded<Object> ok)
        || !(ok.value() instanceof Map<?, ?> rawMap)
        || !(rawMap.get("receipt") instanceof OperationReceipt receipt)
        || StringUtils.isBlank(receipt.targetId())) {
      return outcome;
    }
    long revision = Math.max(0L, receipt.revision());
    WorkRef ref =
        ACTION_PROMOTE.equals(action)
            ? new DocumentRef(receipt.targetId(), Math.max(1L, revision))
            : new CaptureRef(receipt.targetId(), revision);
    String title = resolveWriteObjectTitle(action, payload, receipt.targetId());
    boolean preferExisting =
        !ACTION_CREATE.equals(action)
            && !ACTION_PROMOTE.equals(action)
            && !ACTION_UPDATE.equals(action);
    String handle = registerRefHandle(lease, ref, title, revision, preferExisting);
    if (StringUtils.isBlank(handle)) {
      return outcome;
    }
    Map<String, Object> enriched = new LinkedHashMap<>((Map<String, Object>) rawMap);
    enriched.put("handle", handle);
    enriched.put("refLink", MaterialCitationCanonicalizer.REF_SCHEME + handle);
    return new ToolOutcome.Succeeded<>(enriched, ok.summary(), ok.refs(), ok.metadata());
  }

  private static String resolveWriteObjectTitle(
      String action, SystemActionPayload payload, String fallback) {
    if (payload == null) {
      return fallback;
    }
    if (ACTION_PROMOTE.equals(action) || ACTION_UPDATE.equals(action)) {
      String explicitTitle = optString(payload.parameters(), SystemActionFields.TITLE);
      if (StringUtils.isNotBlank(explicitTitle)) {
        return explicitTitle;
      }
    }
    if (payload.detail() != null && StringUtils.isNotBlank(payload.detail().targetLabel())) {
      return payload.detail().targetLabel();
    }
    return fallback;
  }

  private String registerRefHandle(RunLease lease, WorkRef ref, String title, long revision) {
    return registerRefHandle(lease, ref, title, revision, false);
  }

  private String registerRefHandle(
      RunLease lease, WorkRef ref, String title, long revision, boolean preferExisting) {
    ConversationStore convStore = conversations == null ? null : conversations.getIfAvailable();
    if (convStore == null
        || lease == null
        || StringUtils.isBlank(lease.ownerId())
        || StringUtils.isBlank(lease.conversationId())
        || ref == null) {
      return null;
    }
    if (preferExisting) {
      Optional<String> existing =
          convStore.findReferenceHandle(
              lease.ownerId(), lease.conversationId(), ref.refType(), ref.objectKey());
      if (existing.isPresent() && StringUtils.isNotBlank(existing.get())) {
        return existing.get();
      }
    }
    WorkRefSummary summary =
        WorkRefSummary.builder()
            .ref(ref)
            .title(StringUtils.defaultIfBlank(StringUtils.stripToNull(title), ref.objectKey()))
            .versionLabel(revision > 0 ? "r" + revision : null)
            .sourceTaskId(lease.taskId())
            .goalRevision(lease.goalRevision())
            .touchedAt(Instant.now())
            .build();
    convStore.upsertReference(lease.ownerId(), lease.conversationId(), summary);
    return convStore
        .findReferenceHandle(
            lease.ownerId(), lease.conversationId(), ref.refType(), ref.objectKey())
        .orElse(null);
  }

  private static Map<String, Object> buildFields() {
    return Map.ofEntries(
        Map.entry(SystemActionFields.CAPTURE_ID, ToolSchemas.string()),
        Map.entry(
            SystemActionFields.VIEW,
            ToolSchemas.stringEnum(List.of("inbox", "pinned", "archived", "trashed", "all"))),
        Map.entry(
            SystemActionFields.KIND,
            ToolSchemas.stringEnum(List.of("note", "link", "quote", "image"))),
        Map.entry(SystemActionFields.TAG, ToolSchemas.string()),
        Map.entry(SystemActionFields.QUERY, ToolSchemas.string()),
        Map.entry(SystemActionFields.CURSOR, ToolSchemas.string()),
        Map.entry(SystemActionFields.LIMIT, ToolSchemas.integerRange(1, 50)),
        Map.entry(SystemActionFields.RAW_TEXT, ToolSchemas.string()),
        Map.entry(SystemActionFields.SOURCE_URL, ToolSchemas.string()),
        Map.entry(SystemActionFields.TITLE, ToolSchemas.string()),
        Map.entry(SystemActionFields.CLEAR_TITLE, ToolSchemas.bool()),
        Map.entry(SystemActionFields.ENTRY, ToolSchemas.described(ToolSchemas.string(), "初始追记")),
        Map.entry(SystemActionFields.TAGS, ToolSchemas.array(ToolSchemas.string(), 20)),
        Map.entry(SystemActionFields.ASSET_IDS, ToolSchemas.array(ToolSchemas.string(), 10)),
        Map.entry(SystemActionFields.PINNED, ToolSchemas.bool()),
        Map.entry(SystemActionFields.ARCHIVED, ToolSchemas.bool()),
        Map.entry(SystemActionFields.BASE_REVISION, ToolSchemas.integerMin(0)),
        Map.entry(SystemActionFields.ENTRY_ID, ToolSchemas.string()),
        Map.entry(SystemActionFields.BODY, ToolSchemas.described(ToolSchemas.string(), "追记正文")),
        Map.entry(SystemActionFields.TAG_NAME, ToolSchemas.string()),
        Map.entry(
            SystemActionFields.PARENT_ID,
            ToolSchemas.described(ToolSchemas.string(), "转为文档时的父文档 ID")),
        Map.entry(SystemActionFields.POSITION, ToolSchemas.integerRange(0, Integer.MAX_VALUE)));
  }
}
