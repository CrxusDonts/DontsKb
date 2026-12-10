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
import java.util.Set;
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

  /** 全部合法动作有序清单。 */
  private static final List<String> ALL_ACTIONS =
      List.of(
          ACTION_LIST,
          ACTION_STATS,
          ACTION_GET,
          ACTION_LIST_TAGS,
          ACTION_CREATE,
          ACTION_UPDATE,
          ACTION_ADD_ENTRY,
          ACTION_UPDATE_ENTRY,
          ACTION_DELETE_ENTRY,
          ACTION_ADD_TAG,
          ACTION_REMOVE_TAG,
          ACTION_TRASH,
          ACTION_RESTORE,
          ACTION_PROMOTE,
          ACTION_REFRESH_SNAPSHOT);

  /** 合法动作白名单集合。 */
  private static final Set<String> VALID_ACTIONS = Set.copyOf(ALL_ACTIONS);

  /** 工具 JSON Schema 属性映射。 */
  private static final Map<String, Object> FIELDS = buildFields();

  /** 参数解码与校验 Schema。 */
  private static final ToolInputSchema<Map<String, Object>> SCHEMA = new CaptureInputSchema();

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
    return "管理收集箱卡片：只读查询 list/stats/get/list_tags 直接返回；可逆写操作 create/update/add_entry/update_entry/delete_entry/add_tag/remove_tag/trash/restore/promote/refresh_snapshot 生成系统操作提案（默认模式需用户确认，Bypass 模式自动执行）。不支持永久物理删除。";
  }

  @Override
  public ToolInputSchema<Map<String, Object>> schema(boolean sandboxEnabled) {
    return SCHEMA;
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
    Map<String, Object> map = new LinkedHashMap<>();
    map.put(SystemActionFields.ACTION, ToolSchemas.stringEnum(ALL_ACTIONS));
    map.put(SystemActionFields.CAPTURE_ID, ToolSchemas.described(ToolSchemas.string(), "收集卡片 ID"));
    map.put(
        SystemActionFields.VIEW,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.of("inbox", "pinned", "archived", "trashed", "all")),
            "list 视图过滤"));
    map.put(
        SystemActionFields.KIND,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.of("note", "link", "quote", "image")), "list 类型过滤"));
    map.put(SystemActionFields.TAG, ToolSchemas.described(ToolSchemas.string(), "list 标签名过滤"));
    map.put(SystemActionFields.QUERY, ToolSchemas.described(ToolSchemas.string(), "list 关键字过滤"));
    map.put(SystemActionFields.CURSOR, ToolSchemas.described(ToolSchemas.string(), "list 游标"));
    map.put(
        SystemActionFields.LIMIT,
        ToolSchemas.described(ToolSchemas.integerRange(1, 50), "list 返回条数"));
    map.put(
        SystemActionFields.RAW_TEXT, ToolSchemas.described(ToolSchemas.string(), "create 原始正文"));
    map.put(
        SystemActionFields.SOURCE_URL,
        ToolSchemas.described(ToolSchemas.string(), "create 来源网页 URL"));
    map.put(
        SystemActionFields.TITLE,
        ToolSchemas.described(ToolSchemas.string(), "create/update/promote 标题"));
    map.put(
        SystemActionFields.CLEAR_TITLE,
        ToolSchemas.described(ToolSchemas.bool(), "update 是否清空自定义标题"));
    map.put(SystemActionFields.ENTRY, ToolSchemas.described(ToolSchemas.string(), "create 初始追记"));
    map.put(
        SystemActionFields.TAGS,
        ToolSchemas.described(ToolSchemas.array(ToolSchemas.string(), 20), "create 标签列表"));
    map.put(
        SystemActionFields.ASSET_IDS,
        ToolSchemas.described(ToolSchemas.array(ToolSchemas.string(), 10), "create 附件 ID 列表"));
    map.put(SystemActionFields.PINNED, ToolSchemas.described(ToolSchemas.bool(), "update 置顶状态"));
    map.put(SystemActionFields.ARCHIVED, ToolSchemas.described(ToolSchemas.bool(), "update 归档状态"));
    map.put(
        SystemActionFields.BASE_REVISION,
        ToolSchemas.described(ToolSchemas.integerMin(0), "update 可选乐观锁修订号"));
    map.put(
        SystemActionFields.ENTRY_ID,
        ToolSchemas.described(ToolSchemas.string(), "update_entry/delete_entry 追记 ID"));
    map.put(
        SystemActionFields.BODY,
        ToolSchemas.described(ToolSchemas.string(), "add_entry/update_entry 追记正文"));
    map.put(
        SystemActionFields.TAG_NAME,
        ToolSchemas.described(ToolSchemas.string(), "add_tag/remove_tag 标签名"));
    map.put(
        SystemActionFields.PARENT_ID,
        ToolSchemas.described(ToolSchemas.string(), "promote 目标父文档 ID"));
    map.put(
        SystemActionFields.POSITION,
        ToolSchemas.described(ToolSchemas.integerMin(0), "promote 目标位置"));
    return Map.copyOf(map);
  }

  private static final class CaptureInputSchema implements ToolInputSchema<Map<String, Object>> {
    @Override
    public Map<String, Object> jsonSchema() {
      return ToolSchemas.object(FIELDS, List.of(SystemActionFields.ACTION));
    }

    @Override
    public Map<String, Object> decode(Map<String, Object> args) {
      if (args == null || !FIELDS.keySet().containsAll(args.keySet())) {
        throw new IllegalArgumentException("capture 参数包含未知字段");
      }
      String action = reqString(args, SystemActionFields.ACTION);
      if (!VALID_ACTIONS.contains(action)) {
        throw new IllegalArgumentException("无效的 capture 操作：" + action);
      }
      return args;
    }
  }
}
