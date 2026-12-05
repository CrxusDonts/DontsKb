package com.donts.backend.agent.application.approval;

import com.donts.backend.agent.application.approval.dto.AutoApplyDocumentResult;
import com.donts.backend.agent.application.approval.dto.CaptureNoteContent;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.DocumentCreateContent;
import com.donts.backend.agent.application.approval.dto.DocumentEditContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.McpAccessProposalContent;
import com.donts.backend.agent.application.approval.dto.McpActionDetail;
import com.donts.backend.agent.application.approval.dto.McpActionProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.PrepareProposalCommand;
import com.donts.backend.agent.application.approval.dto.PreparedProposalBody;
import com.donts.backend.agent.application.approval.dto.ProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalDetail;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.UserInputAnswer;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputDetail;
import com.donts.backend.agent.application.approval.dto.UserInputProposalContent;
import com.donts.backend.agent.application.approval.dto.UserInputProtocol;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.api.CaptureAgentApi.Note;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi.PreparedEdit;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;

/**
 * 审批与用户澄清提案的准备、大载荷卸载、只读详情投影与决断入口；
 * 正式业务写入编排统一委托给事务化的 {@link ProposalDecisions}。
 */
@Service
@RequiredArgsConstructor
public class ApprovalService {
  /** 收集条目提案无固定已有目标时的占位目标标识。 */
  private static final String TARGET_NEW_INBOX = "new-inbox";

  /** 大体积提案正文触发附件卸载的字节阈值（16 KiB）。 */
  private static final int OFFLOAD_THRESHOLD_BYTES = 16384;

  /** 提案正文允许的最大 UTF-8 字节预算（4 MiB）。 */
  private static final int MAX_BODY_BYTES = 4 * 1024 * 1024;

  /** 提案持久化端口。 */
  private final ApprovalStore approvals;

  /** 事务化审批与用户回复业务写入编排服务。 */
  private final ProposalDecisions decisions;

  /** 经用户批准的外部操作准备与核实端口。 */
  private final ExternalActionStore external;

  /** 知识模块公开的快照读取与正文呈现入口。 */
  private final KnowledgeApi knowledge;

  /** 收集模块公开条目校验入口。 */
  private final CaptureAgentApi captures;

  /** 任务租约围栏端口。 */
  private final TaskFence fence;

  /** 可选的幂等附件上传入口，用于卸载超过内联预算的正文。 */
  private final ObjectProvider<AssetUploadApi> uploads;

  private static String excerpt(String text, int limit) {
    int end = Math.min(text.length(), limit);
    if (end > 0 && Character.isHighSurrogate(text.charAt(end - 1))) {
      end--;
    }
    return text.substring(0, end);
  }

  private static String uuid(String value) {
    return UuidStrings.require(value);
  }

  private static String encodePayload(ProposalContent content) {
    return switch (content) {
      case DocumentCreateContent create -> JsonUtils.toJson(create.payload());
      case DocumentEditContent edit -> JsonUtils.toJson(edit.payload());
      case CaptureNoteContent capture -> JsonUtils.toJson(capture.note());
      case McpActionProposalContent mcp -> JsonUtils.toCanonicalJson(mcp.action());
      case UserInputProposalContent userInput -> JsonUtils.toJson(userInput.prompt());
      case McpAccessProposalContent access -> JsonUtils.toCanonicalJson(access.access());
    };
  }

  private ProposalSummary offload(RunLease lease, ProposalSummary proposal) {
    // 大正文以稳定提案身份幂等卸载，失去租约时不生成另一份提案副本。
    String body = approvals.body(lease.ownerId(), proposal.id());
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    if (bytes.length > OFFLOAD_THRESHOLD_BYTES) {
      AssetUploadApi api = uploads.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      AssetView asset =
          api.uploadOnce(
              lease.ownerId(),
              proposal.id(),
              "agent-proposal.json",
              MediaType.APPLICATION_JSON_VALUE,
              bytes);
      approvals.offload(lease, proposal.id(), asset.id());
    }
    return proposal;
  }

  /**
   * 通用强类型提案准备入口（支持可选绑定 deliveryId）。
   *
   * @param command 命名提案准备命令
   * @return 创建或命中的提案摘要
   */
  public ProposalSummary prepare(PrepareProposalCommand command) {
    return approvals.prepare(command);
  }

  /**
   * 候选已由产品校验；仅冻结新建页面 PG 提案，调用方可与候选状态同事务提交。
   *
   * @param lease 当前运行租约
   * @param call 工具调用标识
   * @param content 新建页面提案内容
   * @return 冻结后的提案摘要
   */
  public ProposalSummary freezeCreate(RunLease lease, String call, CreateProposalContent content) {
    content.content();
    PrepareProposalCommand command =
        PrepareProposalCommand.builder()
            .lease(lease)
            .callId(call)
            .targetId(content.operationId())
            .baseRevision(0L)
            .summary("新建页面：" + content.title())
            .content(new DocumentCreateContent(content))
            .build();
    return approvals.prepare(command);
  }

  /**
   * 冻结此前检查的确切编辑候选，不重新解释操作或调用预览。
   *
   * @param lease 当前运行租约
   * @param call 工具调用标识
   * @param document 目标文档标识
   * @param content 编辑提案内容
   * @return 冻结后的提案摘要
   */
  public ProposalSummary freezeEdit(
      RunLease lease, String call, String document, EditProposalContent content) {
    String article = "修改文章：" + content.prepared().before().title();
    String summary =
        content.segment() == null
            ? article
            : excerpt(article, 125) + " · " + content.segment().label();
    PrepareProposalCommand command =
        PrepareProposalCommand.builder()
            .lease(lease)
            .callId(call)
            .targetId(document)
            .baseRevision(content.plan().baseRevision())
            .summary(summary)
            .content(new DocumentEditContent(document, content))
            .build();
    return approvals.prepare(command);
  }

  /**
   * 事务外执行大体积提案正文附件卸载，不把外部对象存储 I/O 放进 JDBC 事务。
   *
   * @param lease 当前运行租约
   * @param proposal 已提交的提案摘要
   * @return 提案摘要
   */
  public ProposalSummary offloadProposal(RunLease lease, ProposalSummary proposal) {
    fence.fenced(lease, () -> true);
    return offload(lease, proposal);
  }

  /**
   * Bypass 模式下单事务创建自动批准的新建文档提案并立即落盘至知识库。
   *
   * @param lease 当前运行租约
   * @param callId 工具调用标识
   * @param content 新建文档提案内容
   * @return 权威落盘回执
   */
  public OperationReceipt createAutoApprovedCreate(
      RunLease lease, String callId, CreateProposalContent content) {
    return decisions.createAutoApprovedCreate(lease, callId, content);
  }

  /**
   * Bypass 模式下单事务创建自动批准的文档编辑提案并立即 CAS 落盘；基准修订漂移时返回空且零写入。
   *
   * @param lease 当前运行租约
   * @param callId 工具调用标识
   * @param documentId 目标文档标识
   * @param content 文档编辑提案内容
   * @return 权威落盘回执，基准修订已漂移时为空
   */
  public Optional<OperationReceipt> createAutoApprovedEdit(
      RunLease lease, String callId, String documentId, EditProposalContent content) {
    return decisions.createAutoApprovedEdit(lease, callId, documentId, content);
  }

  /**
   * 在事务外预编码工作流强类型提案正文并按需上传私有附件。
   *
   * @param lease 当前运行租约
   * @param id 稳定提案标识
   * @param content 强类型提案内容
   * @return 预计算摘要与附件引用
   */
  public PreparedProposalBody stageWorkflowBody(
      RunLease lease, String id, ProposalContent content) {
    fence.fenced(lease, () -> true);
    String json = encodePayload(content);
    byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
    if (bytes.length > MAX_BODY_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    String assetId = null;
    if (bytes.length > OFFLOAD_THRESHOLD_BYTES) {
      AssetUploadApi api = uploads.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      assetId =
          api.uploadOnce(
                  lease.ownerId(),
                  id,
                  "agent-proposal.json",
                  MediaType.APPLICATION_JSON_VALUE,
                  bytes)
              .id();
    }
    return new PreparedProposalBody(id, ContentDigests.sha256(json), assetId);
  }

  /**
   * 冻结固定文档工作流产出的强类型审批提案。
   *
   * @param lease 当前运行租约
   * @param target 目标资源标识
   * @param content 强类型提案内容
   * @param body 预计算正文摘要与附件引用
   * @return 冻结后的提案摘要
   */
  public ProposalSummary freezeWorkflow(
      RunLease lease, String target, ProposalContent content, PreparedProposalBody body) {
    long baseRevision =
        content instanceof DocumentEditContent edit ? edit.payload().plan().baseRevision() : 0L;
    String summary =
        switch (content) {
          case DocumentCreateContent create -> "新建页面：" + create.payload().title();
          case DocumentEditContent edit -> "修改文章：" + edit.payload().prepared().before().title();
          case CaptureNoteContent capture ->
              "新建收集条目：" + (capture.note().title() == null ? "文字条目" : capture.note().title());
          case McpActionProposalContent mcp ->
              "服务操作：" + mcp.action().connectionName() + " / " + mcp.action().tool();
          case UserInputProposalContent userInput -> "向用户确认：" + userInput.prompt().title();
          case McpAccessProposalContent ignored -> "批准连接访问";
        };
    PrepareProposalCommand command =
        PrepareProposalCommand.builder()
            .lease(lease)
            .callId(body.id())
            .targetId(target)
            .baseRevision(baseRevision)
            .summary(summary)
            .content(content)
            .body(body)
            .build();
    return approvals.prepare(command);
  }

  /**
   * 准备外部 MCP 操作提案（不派发远程请求）。
   *
   * @param lease 当前运行租约
   * @param call 工具调用标识
   * @param content MCP 操作内容
   * @return 待审批提案摘要
   */
  public ProposalSummary prepareAction(RunLease lease, String call, McpActionContent content) {
    return external.prepare(lease, call, content);
  }

  /**
   * 准备收集条目新建提案。
   *
   * @param lease 当前运行租约
   * @param call 工具调用标识
   * @param note 待校验的收集条目
   * @return 待审批提案摘要
   */
  public ProposalSummary prepareCapture(RunLease lease, String call, Note note) {
    Note checked = captures.validateNote(note.title(), note.text());
    String summary = "新建收集条目：" + (checked.title() == null ? "文字条目" : checked.title());
    PrepareProposalCommand command =
        PrepareProposalCommand.builder()
            .lease(lease)
            .callId(call)
            .targetId(TARGET_NEW_INBOX)
            .baseRevision(0L)
            .summary(summary)
            .content(new CaptureNoteContent(checked))
            .build();
    return approvals.prepare(command);
  }

  /**
   * 准备向用户确认的结构化交互提案。
   *
   * @param lease 当前运行租约
   * @param call 工具调用标识
   * @param content 结构化问题定义
   * @return 待回复提案摘要
   */
  public ProposalSummary prepareUserInput(RunLease lease, String call, UserInputContent content) {
    UserInputContent normalized;
    try {
      normalized = UserInputProtocol.normalizeContent(content);
    } catch (IllegalArgumentException error) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    PrepareProposalCommand command =
        PrepareProposalCommand.builder()
            .lease(lease)
            .callId(call)
            .baseRevision(0L)
            .summary("向用户确认：" + normalized.title())
            .content(new UserInputProposalContent(normalized))
            .build();
    return approvals.prepare(command);
  }

  /**
   * 尝试自动应用收集提案（Bypass 模式跳过收集授权，默认模式仍要求本设备有效收集授权）。
   *
   * @param lease 当前运行租约
   * @param id 收集提案标识
   * @param bypass 是否为 Bypass 模式
   * @return 自动应用成功返回 true
   */
  public boolean tryAutoCapture(RunLease lease, String id, boolean bypass) {
    return decisions.autoCapture(lease, id, bypass);
  }

  /**
   * Bypass 模式下自动应用文档新建/编辑提案。
   *
   * @param lease 当前运行租约
   * @param id 文档提案标识
   * @return 自动应用结果（已应用或修订冲突）
   */
  public AutoApplyDocumentResult tryAutoApplyDocument(RunLease lease, String id) {
    return decisions.autoApplyDocument(lease, id);
  }

  /**
   * 读取单个提案摘要。
   *
   * @param owner 可信账号标识
   * @param id 提案标识
   * @return 提案摘要
   */
  public ProposalSummary inspect(String owner, String id) {
    return approvals.inspect(owner, id);
  }

  /**
   * 按可信账号归属读取强类型冻结提案内容并投影为完整待审批详情，不接受客户端重拼命令。
   *
   * @param owner 可信账号标识
   * @param id 提案标识
   * @return 提案完整详情
   */
  public ProposalDetail detail(String owner, String id) {
    ProposalSummary proposal = inspect(owner, id);
    ProposalContent content = approvals.readContent(owner, id);
    return switch (content) {
      case McpActionProposalContent mcp -> {
        McpActionContent action = mcp.action();
        String arguments = JsonUtils.toCanonicalJson(action.arguments());
        McpActionDetail actionDetail =
            new McpActionDetail(
                action.connectionName(), action.tool(), action.risk(), action.arguments());
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle(action.connectionName() + " / " + action.tool())
            .beforeMarkdown("风险：" + action.risk())
            .afterTitle("批准后的完整参数")
            .afterMarkdown(arguments)
            .beforeContent(null)
            .afterContent(null)
            .changedBlockIds(List.of())
            .warnings(List.of())
            .artifacts(List.of())
            .mcpAction(actionDetail)
            .build();
      }
      case CaptureNoteContent capture -> {
        Note note = capture.note();
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle("新建条目")
            .beforeMarkdown("")
            .afterTitle(note.title())
            .afterMarkdown(note.text())
            .beforeContent(null)
            .afterContent(null)
            .changedBlockIds(List.of())
            .warnings(List.of())
            .artifacts(List.of())
            .build();
      }
      case McpAccessProposalContent access ->
          ProposalDetail.builder()
              .proposal(proposal)
              .mcpAccess(access.access())
              .changedBlockIds(List.of())
              .warnings(List.of())
              .artifacts(List.of())
              .build();
      case UserInputProposalContent ignored -> {
        UserInputDetail userInput = approvals.userInput(owner, id);
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle(userInput.title())
            .beforeMarkdown("")
            .afterMarkdown("")
            .userInput(userInput)
            .changedBlockIds(List.of())
            .warnings(List.of())
            .artifacts(List.of())
            .build();
      }
      case DocumentCreateContent createContent -> {
        CreateProposalContent create = createContent.payload();
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle("新建页面")
            .beforeMarkdown("")
            .afterTitle(create.title())
            .afterMarkdown(create.markdown())
            .beforeContent(null)
            .afterContent(create.content())
            .changedBlockIds(
                create.content().editor().children().stream().map(n -> n.blockId()).toList())
            .warnings(List.of())
            .artifacts(List.of())
            .build();
      }
      case DocumentEditContent editContent -> {
        PreparedEdit prepared = editContent.payload().prepared();
        String beforeMarkdown = knowledge.renderMarkdown(prepared.before().content()).markdown();
        String afterMarkdown = knowledge.renderMarkdown(prepared.candidate().content()).markdown();
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle(prepared.before().title())
            .beforeMarkdown(beforeMarkdown)
            .afterTitle(prepared.candidate().title())
            .afterMarkdown(afterMarkdown)
            .beforeContent(prepared.before().content())
            .afterContent(prepared.candidate().content())
            .changedBlockIds(prepared.preview().changedBlockIds())
            .warnings(prepared.preview().warnings())
            .artifacts(List.of())
            .build();
      }
    };
  }

  /**
   * 仅输出本次目标修订已有权威回执的提案证据，直接按任务查询提案，不再拉取整份会话快照。
   *
   * @param lease 当前运行租约
   * @return 权威完成证据列表
   */
  public List<Object> evidence(RunLease lease) {
    List<ProposalSummary> taskProposals = approvals.listForTask(lease.ownerId(), lease.taskId());
    return taskProposals.stream()
        .filter(
            p ->
                p.goalRevision() == lease.goalRevision()
                    && p.receipt() != null
                    && !ProposalKind.USER_INPUT.getCode().equals(p.kind())
                    && !ProposalKind.MCP_ACCESS.getCode().equals(p.kind()))
        .map(p -> completionEvidence(lease.ownerId(), p))
        .toList();
  }

  public List<ProposalSummary> editProposals(RunLease lease) {
    return approvals.listForTask(lease.ownerId(), lease.taskId()).stream()
        .filter(
            p ->
                p.goalRevision() == lease.goalRevision()
                    && ProposalKind.DOCUMENT_EDIT.getCode().equals(p.kind()))
        .toList();
  }

  private Object completionEvidence(String owner, ProposalSummary proposal) {
    // 1. 从已冻结提案读取变更，块身份列表遵循独立的序列化预算。
    ProposalContent content = approvals.readContent(owner, proposal.id());
    String change =
        content instanceof DocumentEditContent edit
            ? JsonUtils.toJson(edit.payload().plan())
            : approvals.body(owner, proposal.id());
    ArrayList<String> ids = new ArrayList<String>();
    for (String id : proposal.receipt().changedBlockIds()) {
      ids.add(id);
      if (JsonUtils.toJson(ids).length() > 1024) {
        ids.removeLast();
        break;
      }
    }
    // 2. 摘要逐步收缩以满足整体预算，并显式声明截断及未做全文验证的限制。
    int limit = 1000;
    Map<String, Object> evidence;
    do {
      evidence =
          Map.of(
              "proposalId",
              proposal.id(),
              "kind",
              proposal.kind(),
              "summary",
              excerpt(proposal.summary(), 256),
              "changedBlockIds",
              List.copyOf(ids),
              "approvedChangeExcerpt",
              excerpt(change, limit),
              "limitations",
              List.of(
                  "仅提供已批准变更的摘要与变化身份；完整结果以独立权威回执为准，未复核整篇原生正文。",
                  change.length() > limit
                          || ids.size() < proposal.receipt().changedBlockIds().size()
                      ? "变更摘要或身份列表已截断，不能据此声称全文语义正确。"
                      : "变更计划摘要未截断。"));
      limit /= 2;
    } while (JsonUtils.toJson(evidence).length() > 4000 && limit > 0);
    return evidence;
  }

  /**
   * 批准指定提案（委托事务化 ProposalDecisions）。
   *
   * @param session 可信设备会话
   * @param id 提案标识
   * @param operation 幂等操作标识
   * @param digest 提案摘要
   * @return 决断后的提案摘要
   */
  public ProposalSummary confirm(
      SessionReference session, String id, String operation, String digest) {
    return decisions.confirm(session, id, uuid(operation), digest);
  }

  /**
   * 拒绝指定提案（委托事务化 ProposalDecisions）。
   *
   * @param session 可信设备会话
   * @param id 提案标识
   * @param operation 幂等操作标识
   * @param digest 提案摘要
   * @return 决断后的提案摘要
   */
  public ProposalSummary reject(
      SessionReference session, String id, String operation, String digest) {
    return decisions.reject(session, id, uuid(operation), digest);
  }

  /**
   * 提交用户对澄清提案的答复（委托事务化 ProposalDecisions）。
   *
   * @param session 可信设备会话
   * @param id 提案标识
   * @param operation 幂等操作标识
   * @param digest 提案摘要
   * @param skipped 是否跳过
   * @param answers 回答列表
   * @return 更新后的提案摘要
   */
  public ProposalSummary respond(
      SessionReference session,
      String id,
      String operation,
      String digest,
      boolean skipped,
      List<UserInputAnswer> answers) {
    return decisions.respond(session, id, uuid(operation), digest, skipped, answers);
  }

  /**
   * 按幂等操作标识查询历史上已提交决策对应的提案摘要。
   *
   * @param owner 可信账号标识
   * @param operation 决策操作标识
   * @return 对应提案摘要
   */
  public ProposalSummary operation(String owner, String operation) {
    return approvals.operation(owner, uuid(operation));
  }
}
