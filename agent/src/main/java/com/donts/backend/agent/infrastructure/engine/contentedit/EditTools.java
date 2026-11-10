package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.SchemaOnlyTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

@Component
@RequiredArgsConstructor
public class EditTools {
  /**
   * 准备不可变文章修改提案的工具名称，不执行正式保存。
   */
  public static final String PREPARE = "prepare_document_edit";

  /** 新建页面只准备提案，不执行正式保存。 */
  public static final String CREATE = "prepare_document_create";

  /**
   * 读取当前原生文章结构和修订号的工具名称。
   */
  public static final String READ = "read_document_structure";

  /**
   * JSON Schema类型字段名。
   */
  private static final String TYPE = "type";

  /**
   * 知识文章标识字段名。
   */
  private static final String DOCUMENT = "documentId";

  /**
   * JSON Schema字符串类型编码。
   */
  private static final String STRING = "string";

  /**
   * 文章修改基准修订号字段名。
   */
  private static final String REVISION = "baseRevision";

  /**
   * 语义修改操作JSON文本字段名。
   */
  private static final String OPERATIONS = "operationsJson";

  /** 标题字段名。 */
  private static final String TITLE = "title";

  /** 新建页面纯文本正文字段名。 */
  private static final String MARKDOWN = "markdown";

  /**
   * 知识模块公开API，提供当前原生文章快照。
   */
  private final KnowledgeApi knowledge;

  /**
   * 产品审批入口，提供不可变提案及权威处理结果。
   */
  private final ApprovalService approvals;

  /**
   * 隔离阻塞模型与工具调用的有界调度器。
   */
  private final Scheduler agentBlockingScheduler;

  private static Map<String, Object> schema(Map<String, Object> fields, List<String> required) {
    return Map.of(
        TYPE, "object", "properties", fields, "required", required, "additionalProperties", false);
  }

  private static String text(Map<String, Object> input, String key) {
    if (!(input.get(key) instanceof String s) || s.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return (String) input.get(key);
  }

  public Toolkit toolkit(ExecutionLease lease) {
    Toolkit toolkit = new Toolkit();
    ToolBase.Builder readDefinition =
        ToolBase.builder()
            .name(READ)
            .description("读取本人文章当前原生正文和修订，保留blockId。已冻结研究材料不能替代当前编辑基准。超过64KiB的原生文档明确拒绝，本阶段不截断。")
            .readOnly(true)
            .concurrencySafe(false)
            .inputSchema(schema(Map.of(DOCUMENT, Map.of(TYPE, STRING)), List.of(DOCUMENT)));
    toolkit.registerTool(
        new ToolBase(readDefinition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            return Mono.fromCallable(
                    () -> {
                      // 从本人当前文章读取完整原生结构，超过预算明确拒绝，不截断编辑基准。
                      DocumentSnapshot snapshot =
                          knowledge.readSnapshot(lease.ownerId(), text(param.getInput(), DOCUMENT));
                      String body = JsonUtils.toJson(snapshot);
                      if (body.getBytes(StandardCharsets.UTF_8).length > 65536) {
                        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
                      }
                      return ToolResultBlock.text(body)
                          .withIdAndName(param.getToolUseBlock().getId(), READ);
                    })
                .subscribeOn(agentBlockingScheduler);
          }
        });
    toolkit.registerTool(
        new SchemaOnlyTool(
            PREPARE,
            "准备不可变文章修改提案，等待用户确认。不能正式写入。先读当前原生正文取得baseRevision与blockId。operationsJson是语义操作JSON数组；支持replace_text(blockId,text,replacement,expectedOccurrences)、insert_blocks(parentBlockId,beforeBlockId,markdown)、delete_blocks(blockIds)等公开内容计划操作；只改标题时用[]。禁止改变blockId。操作判别字段为type。operationsJson 示例：[{\"type\":\"replace_text\",\"blockId\":\"已读blockId\",\"text\":\"原文\",\"replacement\":\"新文\",\"expectedOccurrences\":1}]",
            schema(
                Map.of(
                    DOCUMENT,
                    Map.of(TYPE, STRING),
                    REVISION,
                    Map.of(TYPE, "integer", "minimum", 1),
                    TITLE,
                    Map.of(TYPE, STRING),
                    OPERATIONS,
                    Map.of(TYPE, STRING)),
                List.of(DOCUMENT, REVISION, OPERATIONS))));
    if (TaskKind.AGENT.getCode().equals(lease.kind())) {
      toolkit.registerTool(
          new SchemaOnlyTool(
              CREATE,
              "准备新建页面提案，用户确认后才创建。title为1到200个字符；markdown为1到20000个字符纯文本，按空行分段，段内不解析格式。父级和位置由服务端决定。",
              schema(
                  Map.of(
                      TITLE,
                      Map.of(TYPE, STRING, "minLength", 1, "maxLength", 200),
                      MARKDOWN,
                      Map.of(TYPE, STRING, "minLength", 1, "maxLength", 20000)),
                  List.of(TITLE, MARKDOWN))));
    }
    return toolkit;
  }

  public void prepare(ExecutionLease lease, ToolUseBlock call) {
    if (CREATE.equals(call.getName())) {
      prepareCreate(lease, call);
      return;
    }
    // 1. 校验工具参数和原生修订，避免模型绕过正文版本与负载预算。
    if (!PREPARE.equals(call.getName())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Map<String, Object> input = call.getInput();
    Object revision = input.get(REVISION);
    if (!(revision instanceof Number n) || n.doubleValue() != n.longValue() || n.longValue() < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String operations = text(input, OPERATIONS);
    if (operations.getBytes(StandardCharsets.UTF_8).length > 65536) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    // 2. 用任务、目标修订和调用标识生成稳定操作ID，恢复时复用同一提案。
    String operation =
        UUID.nameUUIDFromBytes(
                (lease.taskId() + ":" + lease.goalRevision() + ":" + call.getId())
                    .getBytes(StandardCharsets.UTF_8))
            .toString();
    Object title = input.get(TITLE);
    if (title != null && !(title instanceof String)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<ContentEditOperation> edits =
        List.of(JsonUtils.fromJson(operations, ContentEditOperation[].class));
    ContentEditPlan plan = new ContentEditPlan(operation, n.longValue(), (String) title, edits);
    // 3. 只准备不可变修改提案；正式正文保存仍由产品审批事务负责。
    approvals.prepareEdit(lease, call.getId(), text(input, DOCUMENT), plan);
  }

  private void prepareCreate(ExecutionLease lease, ToolUseBlock call) {
    Map<String, Object> input = call.getInput();
    if (!TaskKind.AGENT.getCode().equals(lease.kind())
        || !input.keySet().equals(Set.of(TITLE, MARKDOWN))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String operation =
        UUID.nameUUIDFromBytes(
                (lease.taskId() + ":" + lease.goalRevision() + ":" + call.getId())
                    .getBytes(StandardCharsets.UTF_8))
            .toString();
    CreateProposalContent content =
        new CreateProposalContent(operation, text(input, TITLE), text(input, MARKDOWN));
    approvals.prepareCreate(lease, call.getId(), content);
  }
}
