package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 会话级可引用工作对象的检索、归属核验与摘要解析服务，支撑长会话搜索与修改目标关联。
 */
@Service
@RequiredArgsConstructor
public class ConversationReferences {
  /** 单次会话引用查询默认返回上限。 */
  private static final int DEFAULT_LIMIT = 50;

  /** 单次会话引用查询最大允许返回上限。 */
  private static final int MAX_LIMIT = 100;

  /** 版本修订标签前缀。 */
  private static final String REVISION_PREFIX = "r";

  /** 产物版本标签前缀。 */
  private static final String VERSION_PREFIX = "v";

  /** 会话引用索引持久化端口。 */
  private final ConversationStore conversations;

  /** 任务快照查询端口。 */
  private final TaskStore tasks;

  /** 冻结材料读取端口。 */
  private final TaskMaterialStore materials;

  /** 审批提案查询服务。 */
  private final ApprovalService approvals;

  /** 工作区产物读取服务。 */
  private final WorkspaceOutputs workspaceOutputs;

  /** 知识库公开快照读取入口。 */
  private final KnowledgeApi knowledge;

  /** 收集卡片精确修订读取入口。 */
  private final KnowledgeMaterials knowledgeMaterials;

  /**
   * 在本人会话范围内按可选关键词与类型有界检索可引用对象摘要。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param query 可选标题或键模糊匹配词
   * @param type 可选工作对象类型过滤
   * @param limit 返回上限，自动收敛至 1..100
   * @return 按最近触达倒序排列的引用摘要列表
   */
  public List<WorkRefSummary> search(
      String ownerId, String conversationId, String query, WorkRefType type, int limit) {
    int bounded = limit <= 0 ? DEFAULT_LIMIT : Math.min(limit, MAX_LIMIT);
    return conversations.listReferences(ownerId, conversationId, query, type, bounded);
  }

  /**
   * 批量向会话引用索引登记或刷新工作对象摘要。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param summaries 待登记的引用摘要列表
   */
  public void recordAll(String ownerId, String conversationId, List<WorkRefSummary> summaries) {
    if (summaries == null || summaries.isEmpty()) {
      return;
    }
    for (WorkRefSummary summary : summaries) {
      if (summary != null) {
        conversations.upsertReference(ownerId, conversationId, summary);
      }
    }
  }

  /**
   * 核验客户端显式提交的强类型工作引用归属，并解析出权威标题与版本摘要（用于目标徽章与上下文登记）。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 当前会话标识
   * @param ref 客户端提交的工作引用
   * @return 经服务端核验后的权威工作引用摘要
   */
  public WorkRefSummary verifyAndSummarize(String ownerId, String conversationId, WorkRef ref) {
    if (ref == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 1. 优先对会话专属对象核对所属会话与账号归属；对跨会话业务资源实时调用公开模块 API 校验。
    return switch (ref) {
      case MaterialRef mat -> summarizeMaterial(ownerId, conversationId, mat);
      case DocumentRef doc -> summarizeDocument(ownerId, doc);
      case CaptureRef cap -> summarizeCapture(ownerId, cap);
      case OutputRef out -> summarizeOutput(ownerId, conversationId, out);
      case ProposalRef prop -> summarizeProposal(ownerId, conversationId, prop);
      case TaskRef taskRef -> summarizeTask(ownerId, conversationId, taskRef);
    };
  }

  private WorkRefSummary summarizeMaterial(String ownerId, String conversationId, MaterialRef ref) {
    requireConversationTask(ownerId, conversationId, ref.sourceTaskId());
    MaterialContent material = materials.readMaterialByRef(ownerId, ref);
    String title = fallbackTitle(material.metadata().title(), ref.materialId());
    MaterialRef canonical =
        new MaterialRef(ref.sourceTaskId(), ref.materialId(), material.metadata().sha256());
    return WorkRefSummary.builder()
        .ref(canonical)
        .title(title)
        .versionLabel(REVISION_PREFIX + material.metadata().revision())
        .sourceTaskId(ref.sourceTaskId())
        .goalRevision(0L)
        .touchedAt(Instant.now())
        .build();
  }

  private WorkRefSummary summarizeDocument(String ownerId, DocumentRef ref) {
    return documentSummary(knowledge.readRevision(ownerId, ref.documentId(), ref.revision()));
  }

  private static WorkRefSummary documentSummary(KnowledgeApi.DocumentRevisionSnapshot snapshot) {
    DocumentRef canonical = new DocumentRef(snapshot.id(), snapshot.revision());
    return WorkRefSummary.builder()
        .ref(canonical)
        .title(fallbackTitle(snapshot.title(), snapshot.id()))
        .versionLabel(REVISION_PREFIX + snapshot.revision())
        .goalRevision(0L)
        .touchedAt(Instant.now())
        .build();
  }

  private WorkRefSummary summarizeCapture(String ownerId, CaptureRef ref) {
    CaptureAgentApi.Snapshot snapshot = knowledgeMaterials.captureSnapshot(ownerId, ref);
    CaptureRef canonical = new CaptureRef(snapshot.id(), snapshot.revision());
    return WorkRefSummary.builder()
        .ref(canonical)
        .title(fallbackTitle(snapshot.title(), snapshot.id()))
        .versionLabel(REVISION_PREFIX + snapshot.revision())
        .goalRevision(0L)
        .touchedAt(Instant.now())
        .build();
  }

  private WorkspaceOutputView requireOutput(String ownerId, OutputRef ref) {
    return workspaceOutputs
        .findByRef(ownerId, ref)
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  WorkRefSummary verifyDraftTarget(String ownerId, DocumentRef target) {
    KnowledgeApi.DocumentRevisionSnapshot current =
        knowledge.readRevision(ownerId, target.documentId(), 0);
    if (current.revision() != target.revision()) {
      throw new BusinessException(ErrorCode.DOCUMENT_REVISION_CONFLICT);
    }
    return documentSummary(current);
  }

  private WorkRefSummary summarizeOutput(String ownerId, String conversationId, OutputRef ref) {
    TaskView task = requireConversationTask(ownerId, conversationId, ref.sourceTaskId());
    WorkspaceOutputView output = requireOutput(ownerId, ref);
    int effectiveVersion = Math.max(1, output.version());
    OutputRef canonical =
        new OutputRef(
            ref.sourceTaskId(),
            output.id(),
            effectiveVersion,
            output.sha256(),
            output.relativePath());
    return WorkRefSummary.builder()
        .ref(canonical)
        .title(fallbackTitle(output.fileName(), output.relativePath()))
        .versionLabel(VERSION_PREFIX + effectiveVersion)
        .status(output.role())
        .sourceTaskId(task.id())
        .goalRevision(task.goalRevision())
        .touchedAt(output.updatedAt() == null ? Instant.now() : output.updatedAt())
        .build();
  }

  private WorkRefSummary summarizeProposal(String ownerId, String conversationId, ProposalRef ref) {
    ProposalSummary summary = approvals.inspect(ownerId, ref.proposalId());
    requireConversationTask(ownerId, conversationId, summary.taskId());
    ProposalRef canonical = new ProposalRef(summary.id(), summary.kind(), summary.targetId());
    return WorkRefSummary.builder()
        .ref(canonical)
        .title(fallbackTitle(summary.summary(), summary.id()))
        .versionLabel(REVISION_PREFIX + summary.goalRevision())
        .status(summary.status())
        .sourceTaskId(summary.taskId())
        .goalRevision(summary.goalRevision())
        .touchedAt(Instant.now())
        .build();
  }

  private WorkRefSummary summarizeTask(String ownerId, String conversationId, TaskRef ref) {
    TaskView task = requireConversationTask(ownerId, conversationId, ref.taskId());
    long revision = Math.max(1L, Math.min(ref.goalRevision(), task.goalRevision()));
    return WorkRefSummary.builder()
        .ref(new TaskRef(task.id(), revision))
        .title(fallbackTitle(task.goal(), task.id()))
        .versionLabel(REVISION_PREFIX + revision)
        .status(task.status())
        .sourceTaskId(task.id())
        .goalRevision(revision)
        .touchedAt(task.updatedAt() == null ? Instant.now() : task.updatedAt())
        .build();
  }

  private TaskView requireConversationTask(String ownerId, String conversationId, String taskId) {
    Optional<TaskView> found = tasks.findView(ownerId, taskId);
    if (found.isEmpty() || !conversationId.equals(found.get().conversationId())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return found.get();
  }

  private static String fallbackTitle(String candidate, String fallback) {
    if (candidate == null || candidate.isBlank()) {
      return fallback;
    }
    String trimmed = candidate.strip();
    return trimmed.length() > 160 ? trimmed.substring(0, 160) : trimmed;
  }
}
