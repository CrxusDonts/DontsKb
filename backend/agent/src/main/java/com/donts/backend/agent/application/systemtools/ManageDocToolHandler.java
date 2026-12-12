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
import com.donts.backend.agent.application.execution.tool.ToolActionSchema;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeManageApi;
import java.util.List;
import java.util.Map;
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

  /** 动作参数表同时生成模型说明和执行前校验。 */
  private static final ToolActionSchema.Views SCHEMA =
      new ToolActionSchema()
          .action(ACTION_TREE, List.of())
          .action(ACTION_TAGS_LIST, List.of(), SystemActionFields.LIMIT)
          .action(ACTION_DOC_TAGS, List.of(SystemActionFields.DOCUMENT_ID))
          .action(ACTION_LINKS, List.of(SystemActionFields.DOCUMENT_ID), SystemActionFields.LIMIT)
          .action(
              ACTION_VERSIONS,
              List.of(SystemActionFields.DOCUMENT_ID),
              SystemActionFields.LIMIT,
              SystemActionFields.CURSOR)
          .action(
              ACTION_VERSION_DETAIL,
              List.of(SystemActionFields.DOCUMENT_ID, SystemActionFields.REVISION))
          .action(ACTION_ATTACHMENTS_LIST, List.of(SystemActionFields.DOCUMENT_ID))
          .action(
              ACTION_TRASH_LIST, List.of(), SystemActionFields.PAGE, SystemActionFields.PAGE_SIZE)
          .action(
              ACTION_MOVE,
              List.of(SystemActionFields.DOCUMENT_ID),
              SystemActionFields.PARENT_ID,
              SystemActionFields.POSITION)
          .action(ACTION_CREATE_TAG, List.of(SystemActionFields.NAME))
          .action(ACTION_RENAME_TAG, List.of(SystemActionFields.TAG_ID, SystemActionFields.NAME))
          .action(
              ACTION_SET_TAGS, List.of(SystemActionFields.DOCUMENT_ID, SystemActionFields.TAG_IDS))
          .action(
              ACTION_CHECKPOINT,
              List.of(SystemActionFields.DOCUMENT_ID),
              SystemActionFields.BASE_REVISION,
              SystemActionFields.SUMMARY)
          .action(
              ACTION_RESTORE_VERSION,
              List.of(SystemActionFields.DOCUMENT_ID, SystemActionFields.REVISION),
              SystemActionFields.BASE_REVISION)
          .action(
              ACTION_FAVORITE, List.of(SystemActionFields.DOCUMENT_ID, SystemActionFields.FAVORITE))
          .action(
              ACTION_TRASH,
              List.of(SystemActionFields.DOCUMENT_ID),
              SystemActionFields.BASE_REVISION)
          .action(
              ACTION_RESTORE,
              List.of(SystemActionFields.DOCUMENT_ID, SystemActionFields.BASE_REVISION))
          .action(
              ACTION_ATTACH_ASSET,
              List.of(SystemActionFields.DOCUMENT_ID, SystemActionFields.ASSET_ID))
          .action(
              ACTION_DETACH_ASSET,
              List.of(SystemActionFields.DOCUMENT_ID, SystemActionFields.ASSET_ID))
          .build(AgentToolNames.MANAGE_DOC, buildFields());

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
    return "管理文档结构、标签、双链、版本、收藏、回收站和附件。不能永久删除。";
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
    return Map.ofEntries(
        Map.entry(SystemActionFields.DOCUMENT_ID, ToolSchemas.string()),
        Map.entry(
            SystemActionFields.PARENT_ID, ToolSchemas.described(ToolSchemas.string(), "省略移到根目录")),
        Map.entry(SystemActionFields.POSITION, ToolSchemas.integerRange(0, Integer.MAX_VALUE)),
        Map.entry(SystemActionFields.TAG_ID, ToolSchemas.string()),
        Map.entry(SystemActionFields.NAME, ToolSchemas.string()),
        Map.entry(
            SystemActionFields.TAG_IDS,
            ToolSchemas.described(ToolSchemas.array(ToolSchemas.string(), 50), "全量替换，空数组清空标签")),
        Map.entry(
            SystemActionFields.REVISION,
            ToolSchemas.described(ToolSchemas.integerMin(1), "目标历史版本")),
        Map.entry(
            SystemActionFields.BASE_REVISION,
            ToolSchemas.described(ToolSchemas.integerMin(1), "当前版本")),
        Map.entry(SystemActionFields.SUMMARY, ToolSchemas.string()),
        Map.entry(SystemActionFields.FAVORITE, ToolSchemas.bool()),
        Map.entry(SystemActionFields.ASSET_ID, ToolSchemas.string()),
        Map.entry(SystemActionFields.LIMIT, ToolSchemas.integerRange(1, 100)),
        Map.entry(SystemActionFields.CURSOR, ToolSchemas.string()),
        Map.entry(SystemActionFields.PAGE, ToolSchemas.integerRange(1, Integer.MAX_VALUE)),
        Map.entry(SystemActionFields.PAGE_SIZE, ToolSchemas.integerRange(1, 100)));
  }
}
