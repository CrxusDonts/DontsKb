package com.donts.backend.agent.application.systemtools;

import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optInt;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optLong;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optString;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.reqString;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeManageApi;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 文档结构、标签、链接、版本、收藏、回收站与附件管理工具（不暴露物理永久删除或清空回收站）。 */
@Component
@RequiredArgsConstructor
public class ManageDocToolHandler implements ToolHandler<Map<String, Object>, Object> {
  /** 只读操作：读取文档层级树。 */
  static final String ACTION_TREE = "tree";

  /** 只读操作：列出知识库标签。 */
  static final String ACTION_TAGS_LIST = "tags_list";

  /** 只读操作：读取指定文档标签。 */
  static final String ACTION_DOC_TAGS = "doc_tags";

  /** 只读操作：查询文档双向链接。 */
  static final String ACTION_LINKS = "links";

  /** 只读操作：分页读取历史版本。 */
  static final String ACTION_VERSIONS = "versions";

  /** 只读操作：读取指定历史修订详情。 */
  static final String ACTION_VERSION_DETAIL = "version_detail";

  /** 只读操作：列出文档附件。 */
  static final String ACTION_ATTACHMENTS_LIST = "attachments_list";

  /** 只读操作：分页读取回收站文档列表。 */
  static final String ACTION_TRASH_LIST = "trash_list";

  /** 写操作：移动文档树位置。 */
  static final String ACTION_MOVE = "move";

  /** 写操作：新建知识库标签。 */
  static final String ACTION_CREATE_TAG = "create_tag";

  /** 写操作：重命名知识库标签。 */
  static final String ACTION_RENAME_TAG = "rename_tag";

  /** 写操作：全量设置文档标签。 */
  static final String ACTION_SET_TAGS = "set_tags";

  /** 写操作：创建版本里程碑。 */
  static final String ACTION_CHECKPOINT = "checkpoint";

  /** 写操作：恢复历史版本。 */
  static final String ACTION_RESTORE_VERSION = "restore_version";

  /** 写操作：设置或取消收藏。 */
  static final String ACTION_FAVORITE = "favorite";

  /** 写操作：移入回收站。 */
  static final String ACTION_TRASH = "trash";

  /** 写操作：从回收站恢复。 */
  static final String ACTION_RESTORE = "restore";

  /** 写操作：关联附件。 */
  static final String ACTION_ATTACH_ASSET = "attach_asset";

  /** 写操作：解除附件关联。 */
  static final String ACTION_DETACH_ASSET = "detach_asset";

  /** 全部合法动作有序清单。 */
  private static final List<String> ALL_ACTIONS =
      List.of(
          ACTION_TREE,
          ACTION_TAGS_LIST,
          ACTION_DOC_TAGS,
          ACTION_LINKS,
          ACTION_VERSIONS,
          ACTION_VERSION_DETAIL,
          ACTION_ATTACHMENTS_LIST,
          ACTION_TRASH_LIST,
          ACTION_MOVE,
          ACTION_CREATE_TAG,
          ACTION_RENAME_TAG,
          ACTION_SET_TAGS,
          ACTION_CHECKPOINT,
          ACTION_RESTORE_VERSION,
          ACTION_FAVORITE,
          ACTION_TRASH,
          ACTION_RESTORE,
          ACTION_ATTACH_ASSET,
          ACTION_DETACH_ASSET);

  /** 合法动作白名单集合。 */
  private static final Set<String> VALID_ACTIONS = Set.copyOf(ALL_ACTIONS);

  /** 工具 JSON Schema 属性映射。 */
  private static final Map<String, Object> FIELDS = buildFields();

  /** 参数解码与校验 Schema。 */
  private static final ToolInputSchema<Map<String, Object>> SCHEMA = new ManageDocInputSchema();

  /** 知识库跨模块管理公开接口。 */
  private final KnowledgeManageApi knowledgeManage;

  /** 知识文档快照读取公开接口。 */
  private final KnowledgeApi knowledge;

  /** 审批与提案准备服务。 */
  private final ApprovalService approvals;

  @Override
  public String name() {
    return AgentToolNames.MANAGE_DOC;
  }

  @Override
  public String description() {
    return "管理知识文档结构、标签、双向链接、历史版本、收藏、回收站与附件：只读查询 tree/tags_list/doc_tags/links/versions/version_detail/attachments_list/trash_list 直接返回；可逆写操作 move/create_tag/rename_tag/set_tags/checkpoint/restore_version/favorite/trash/restore/attach_asset/detach_asset 生成系统操作提案。不支持永久删除文档或清空回收站。";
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
      case ACTION_TREE ->
          new ToolOutcome.Succeeded<>(
              knowledgeManage.tree(ownerId), "已读取知识库文档树", List.of(), Map.of());
      case ACTION_TAGS_LIST ->
          new ToolOutcome.Succeeded<>(
              knowledgeManage.listTags(
                  ownerId, defaultInt(optInt(args, SystemActionFields.LIMIT), 50)),
              "已读取知识库标签列表",
              List.of(),
              Map.of());
      case ACTION_DOC_TAGS ->
          new ToolOutcome.Succeeded<>(
              knowledgeManage.documentTags(
                  ownerId, reqString(args, SystemActionFields.DOCUMENT_ID)),
              "已读取文档标签",
              List.of(),
              Map.of());
      case ACTION_LINKS -> {
        String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
        int limit = defaultInt(optInt(args, SystemActionFields.LIMIT), 50);
        Map<String, Object> data =
            Map.of(
                "backlinks", knowledgeManage.backlinks(ownerId, documentId, limit),
                "outboundLinks", knowledgeManage.outboundLinks(ownerId, documentId));
        yield new ToolOutcome.Succeeded<>(data, "已读取文档双向链接", List.of(), Map.of());
      }
      case ACTION_VERSIONS ->
          new ToolOutcome.Succeeded<>(
              knowledgeManage.versions(
                  ownerId,
                  reqString(args, SystemActionFields.DOCUMENT_ID),
                  defaultInt(optInt(args, SystemActionFields.LIMIT), 20),
                  optString(args, SystemActionFields.CURSOR)),
              "已读取文档历史版本列表",
              List.of(),
              Map.of());
      case ACTION_VERSION_DETAIL -> {
        String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
        Long revision = optLong(args, SystemActionFields.REVISION);
        if (revision == null || revision < 1) {
          throw new IllegalArgumentException("version_detail 必须提供 >= 1 的 revision");
        }
        yield new ToolOutcome.Succeeded<>(
            knowledgeManage.versionDetail(ownerId, documentId, revision),
            "已读取文档历史版本详情",
            List.of(),
            Map.of());
      }
      case ACTION_ATTACHMENTS_LIST ->
          new ToolOutcome.Succeeded<>(
              knowledgeManage.listAttachments(
                  ownerId, reqString(args, SystemActionFields.DOCUMENT_ID)),
              "已读取文档附件列表",
              List.of(),
              Map.of());
      case ACTION_TRASH_LIST ->
          new ToolOutcome.Succeeded<>(
              knowledgeManage.listTrash(
                  ownerId,
                  defaultInt(optInt(args, SystemActionFields.PAGE), 1),
                  defaultInt(optInt(args, SystemActionFields.PAGE_SIZE), 20)),
              "已读取回收站文档列表",
              List.of(),
              Map.of());
      default -> {
        SystemActionPayload payload = DocumentWritePayloads.build(knowledge, ownerId, action, args);
        yield SystemActionToolSupport.submitWrite(approvals, call, payload);
      }
    };
  }

  private static int defaultInt(Integer value, int fallback) {
    return value == null ? fallback : value;
  }

  private static Map<String, Object> buildFields() {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put(SystemActionFields.ACTION, ToolSchemas.stringEnum(ALL_ACTIONS));
    map.put(
        SystemActionFields.DOCUMENT_ID, ToolSchemas.described(ToolSchemas.string(), "目标知识文档 ID"));
    map.put(
        SystemActionFields.PARENT_ID,
        ToolSchemas.described(ToolSchemas.string(), "move 目标父文档 ID（省略移到根目录）"));
    map.put(
        SystemActionFields.POSITION,
        ToolSchemas.described(ToolSchemas.integerMin(0), "move 目标排序位置"));
    map.put(
        SystemActionFields.TAG_ID, ToolSchemas.described(ToolSchemas.string(), "rename_tag 标签 ID"));
    map.put(
        SystemActionFields.NAME,
        ToolSchemas.described(ToolSchemas.string(), "create_tag/rename_tag 标签名称"));
    map.put(
        SystemActionFields.TAG_IDS,
        ToolSchemas.described(ToolSchemas.array(ToolSchemas.string(), 50), "set_tags 完整标签 ID 列表"));
    map.put(
        SystemActionFields.REVISION,
        ToolSchemas.described(ToolSchemas.integerMin(1), "version_detail/restore_version 目标历史修订号"));
    map.put(
        SystemActionFields.BASE_REVISION,
        ToolSchemas.described(
            ToolSchemas.integerMin(1), "checkpoint/restore_version/trash/restore 乐观锁当前修订号"));
    map.put(
        SystemActionFields.SUMMARY,
        ToolSchemas.described(ToolSchemas.string(), "checkpoint 版本里程碑说明"));
    map.put(
        SystemActionFields.FAVORITE, ToolSchemas.described(ToolSchemas.bool(), "favorite 是否收藏"));
    map.put(
        SystemActionFields.ASSET_ID,
        ToolSchemas.described(ToolSchemas.string(), "attach_asset/detach_asset 附件 ID"));
    map.put(
        SystemActionFields.LIMIT,
        ToolSchemas.described(ToolSchemas.integerRange(1, 100), "列表返回数量上限"));
    map.put(SystemActionFields.CURSOR, ToolSchemas.described(ToolSchemas.string(), "versions 游标"));
    map.put(
        SystemActionFields.PAGE, ToolSchemas.described(ToolSchemas.integerMin(1), "trash_list 页码"));
    map.put(
        SystemActionFields.PAGE_SIZE,
        ToolSchemas.described(ToolSchemas.integerRange(1, 100), "trash_list 每页条数"));
    return Map.copyOf(map);
  }

  private static final class ManageDocInputSchema implements ToolInputSchema<Map<String, Object>> {
    @Override
    public Map<String, Object> jsonSchema() {
      return ToolSchemas.object(FIELDS, List.of(SystemActionFields.ACTION));
    }

    @Override
    public Map<String, Object> decode(Map<String, Object> args) {
      if (args == null || !FIELDS.keySet().containsAll(args.keySet())) {
        throw new IllegalArgumentException("manage_doc 参数包含未知字段");
      }
      String action = reqString(args, SystemActionFields.ACTION);
      if (!VALID_ACTIONS.contains(action)) {
        throw new IllegalArgumentException("无效的 manage_doc 操作：" + action);
      }
      return args;
    }
  }
}
