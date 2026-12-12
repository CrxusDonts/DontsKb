package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.ConversationReadMaterial;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;

/**
 * 统一的会话短句柄引用解析器：为流式输出与交付评估提供一致的 {@code m<n>}/{@code d<n>}/{@code c<n>} 到权威材料 UUID
 * 解析能力。对文档（{@code d<n>}）与收集卡片（{@code c<n>}）严格核验会话/任务阅读或创作证据后复用或懒冻结材料，
 * 绝不为未读对象伪造阅读证据，且对非引用句柄（{@code o<n>}/{@code p<n>}/{@code t<n>}）恒返回空。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class CitationHandleResolver {
  /** 会话级引用索引存储端口。 */
  private final ConversationStore conversations;

  /** 会话级工作集事实（文档阅读与历史提案）存储端口。 */
  private final ConversationWorkingSetStore workingSets;

  /** 任务冻结材料与阅读溯源存储端口。 */
  private final TaskMaterialStore materialStore;

  /** 任务审批提案与正式回执查询端口。 */
  private final ApprovalStore approvals;

  /** 知识文档与收集卡片的归属核验与材料冻结服务。 */
  private final KnowledgeMaterials knowledgeMaterials;

  /**
   * 构造绑定当前运行租约的实时短句柄解析器。
   *
   * @param lease 当前运行可信租约
   * @return 线程安全的短句柄到权威材料 UUID 解析函数
   */
  public Function<String, String> liveResolver(RunLease lease) {
    return liveResolver(lease, List.of());
  }

  /**
   * 构造绑定当前运行租约与冻结工作集可见引用的实时短句柄解析器。
   *
   * @param lease 当前运行可信租约
   * @param visibleRefs 当前任务冻结的可见工作引用列表，可为空
   * @return 线程安全的短句柄到权威材料 UUID 解析函数
   */
  public Function<String, String> liveResolver(RunLease lease, List<VisibleWorkRef> visibleRefs) {
    if (lease == null
        || StringUtils.isBlank(lease.ownerId())
        || StringUtils.isBlank(lease.conversationId())) {
      return handle -> null;
    }
    List<VisibleWorkRef> safeVisible = visibleRefs == null ? List.of() : visibleRefs;
    Map<String, String> cache = new ConcurrentHashMap<>();
    seedMaterialCache(lease, cache);
    Object resolveLock = new Object();
    return rawHandle -> resolveHandle(lease, safeVisible, cache, resolveLock, rawHandle);
  }

  /**
   * 构造绑定当前运行租约的实时行内对象短句柄解析器（支持 {@code o<n>}/{@code d<n>}/{@code c<n>}）。
   *
   * @param lease 当前运行可信租约
   * @return 线程安全的短句柄到行内对象规范 URI 目标段解析函数
   */
  public Function<String, String> liveInlineRefResolver(RunLease lease) {
    return liveInlineRefResolver(lease, List.of());
  }

  /**
   * 构造绑定当前运行租约与冻结工作集可见引用的实时行内对象短句柄解析器（支持 {@code o<n>}/{@code d<n>}/{@code c<n>}）。
   *
   * <p>优先实时查询会话引用索引，保证本轮刚由 {@code publish_output}/{@code write_doc}/{@code capture} 新登记的句柄可立即展开；
   * 对未登记、归属不合法或属于 {@code m<n>}/{@code p<n>}/{@code t<n>} 的句柄恒返回空。
   *
   * @param lease 当前运行可信租约
   * @param visibleRefs 当前任务冻结的可见工作引用列表，可为空
   * @return 线程安全的短句柄到行内对象规范 URI 目标段解析函数
   */
  public Function<String, String> liveInlineRefResolver(
      RunLease lease, List<VisibleWorkRef> visibleRefs) {
    if (lease == null
        || StringUtils.isBlank(lease.ownerId())
        || StringUtils.isBlank(lease.conversationId())) {
      return handle -> null;
    }
    return MaterialCitationCanonicalizer.liveInlineRefResolver(
        conversations, lease.ownerId(), lease.conversationId(), visibleRefs);
  }

  private void seedMaterialCache(RunLease lease, Map<String, String> cache) {
    if (conversations == null) {
      return;
    }
    Map<String, String> initial =
        conversations.findMaterialHandleMap(lease.ownerId(), lease.conversationId());
    if (initial != null && !initial.isEmpty()) {
      cache.putAll(initial);
    }
  }

  private String resolveHandle(
      RunLease lease,
      List<VisibleWorkRef> visibleRefs,
      Map<String, String> cache,
      Object resolveLock,
      String rawHandle) {
    if (StringUtils.isBlank(rawHandle)) {
      return null;
    }
    String key = rawHandle.strip().toLowerCase(Locale.ROOT);
    Optional<WorkRefType> refType = WorkRefType.fromHandle(key);
    if (refType.isEmpty() || !refType.get().isCitableAsMaterial()) {
      return null;
    }
    String cached = cache.get(key);
    if (cached != null) {
      return cached;
    }
    synchronized (resolveLock) {
      String rechecked = cache.get(key);
      if (rechecked != null) {
        return rechecked;
      }
      String resolved =
          switch (refType.get()) {
            case MATERIAL -> refreshMaterialHandle(lease, cache, key);
            case DOCUMENT -> resolveDocumentHandle(lease, visibleRefs, key);
            case CAPTURE -> resolveCaptureHandle(lease, visibleRefs, key);
            case OUTPUT, PROPOSAL, TASK -> null;
          };
      if (StringUtils.isNotBlank(resolved)) {
        cache.put(key, resolved);
      }
      return resolved;
    }
  }

  private String refreshMaterialHandle(RunLease lease, Map<String, String> cache, String key) {
    if (conversations == null) {
      return null;
    }
    Map<String, String> refreshed =
        conversations.findMaterialHandleMap(lease.ownerId(), lease.conversationId());
    if (refreshed != null && !refreshed.isEmpty()) {
      cache.putAll(refreshed);
    }
    return cache.get(key);
  }

  private String resolveDocumentHandle(
      RunLease lease, List<VisibleWorkRef> visibleRefs, String key) {
    WorkRef found = lookupWorkRef(lease, visibleRefs, key);
    if (!(found instanceof DocumentRef docRef)) {
      return null;
    }
    String docId = docRef.documentId();
    try {
      Optional<MaterialContent> taskMaterial =
          findTaskMaterial(lease, docId, docRef.revision())
              .filter(m -> matchesRevision(docRef.revision(), m.metadata().revision()));
      if (taskMaterial.isPresent()
          && readMaterialIds(lease).contains(taskMaterial.get().metadata().id())) {
        return taskMaterial.get().metadata().id();
      }
      boolean readInTaskMaterial =
          taskMaterial.isPresent() && taskMaterial.get().metadata().readCharacters() > 0;
      boolean readInConversation = hasConversationDocumentRead(lease, docRef);
      boolean authored = hasDocumentAuthoringEvidence(lease, docRef);
      Optional<ConversationReadMaterial> conversationMaterial =
          findConversationReadMaterial(lease, docId, docRef.revision())
              .filter(m -> matchesRevision(docRef.revision(), m.revision()));
      if (!readInTaskMaterial
          && !readInConversation
          && !authored
          && conversationMaterial.isEmpty()) {
        return null;
      }
      return materializeVerifiedDocument(
          lease, docRef, taskMaterial, conversationMaterial, authored);
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.AGENT_LEASE_LOST) {
        throw failure;
      }
      log.warn(
          "按文档短句柄展开引用失败：taskId={}, handle={}, code={}",
          lease.taskId(),
          key,
          failure.getCode().getCode());
      return null;
    }
  }

  private String materializeVerifiedDocument(
      RunLease lease,
      DocumentRef docRef,
      Optional<MaterialContent> taskMaterial,
      Optional<ConversationReadMaterial> conversationMaterial,
      boolean authored) {
    if (taskMaterial.isPresent()) {
      return recordReadOnExistingTaskMaterial(lease, taskMaterial.get());
    }
    if (!authored
        && conversationMaterial.isPresent()
        && canReuseCrossTaskMaterial(lease, conversationMaterial.get(), docRef.revision())) {
      return recordCrossTaskReuse(lease, conversationMaterial.get());
    }
    return freezeForCitation(lease, docRef);
  }

  private String resolveCaptureHandle(
      RunLease lease, List<VisibleWorkRef> visibleRefs, String key) {
    WorkRef found = lookupWorkRef(lease, visibleRefs, key);
    if (!(found instanceof CaptureRef capRef)) {
      return null;
    }
    String capId = capRef.captureId();
    String sourceId = MaterialView.CAPTURE_PREFIX + capId;
    try {
      Optional<MaterialContent> taskMaterial =
          findTaskMaterial(lease, sourceId, capRef.revision())
              .filter(m -> matchesRevision(capRef.revision(), m.metadata().revision()));
      if (taskMaterial.isPresent()
          && readMaterialIds(lease).contains(taskMaterial.get().metadata().id())) {
        return taskMaterial.get().metadata().id();
      }
      boolean readInTaskMaterial =
          taskMaterial.isPresent() && taskMaterial.get().metadata().readCharacters() > 0;
      Optional<ConversationReadMaterial> conversationMaterial =
          findConversationReadMaterial(lease, sourceId, capRef.revision())
              .filter(m -> matchesRevision(capRef.revision(), m.revision()));
      boolean authored = hasCaptureAuthoringEvidence(lease, capRef);
      if (!readInTaskMaterial && conversationMaterial.isEmpty() && !authored) {
        return null;
      }
      if (taskMaterial.isPresent()) {
        return recordReadOnExistingTaskMaterial(lease, taskMaterial.get());
      }
      if (conversationMaterial.isPresent()
          && canReuseCrossTaskMaterial(lease, conversationMaterial.get(), capRef.revision())) {
        return recordCrossTaskReuse(lease, conversationMaterial.get());
      }
      return freezeForCitation(lease, capRef);
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.AGENT_LEASE_LOST) {
        throw failure;
      }
      log.warn(
          "按收集卡片短句柄展开引用失败：taskId={}, handle={}, code={}",
          lease.taskId(),
          key,
          failure.getCode().getCode());
      return null;
    }
  }

  private WorkRef lookupWorkRef(RunLease lease, List<VisibleWorkRef> visibleRefs, String key) {
    if (conversations != null) {
      Optional<IndexedWorkRef> indexed =
          conversations.findReferenceByHandle(lease.ownerId(), lease.conversationId(), key);
      if (indexed.isPresent() && indexed.get().summary() != null) {
        return indexed.get().summary().ref();
      }
    }
    for (VisibleWorkRef visible : visibleRefs) {
      if (visible != null
          && StringUtils.isNotBlank(visible.handle())
          && key.equals(visible.handle().strip().toLowerCase(Locale.ROOT))) {
        return visible.ref();
      }
    }
    return null;
  }

  private Optional<MaterialContent> findTaskMaterial(
      RunLease lease, String sourceId, long revision) {
    if (materialStore == null || StringUtils.isBlank(sourceId)) {
      return Optional.empty();
    }
    Optional<MaterialContent> found = materialStore.material(lease, sourceId, revision);
    return found == null ? Optional.empty() : found;
  }

  private Set<String> readMaterialIds(RunLease lease) {
    if (materialStore == null) {
      return Set.of();
    }
    Set<String> ids =
        materialStore.readMaterialIds(lease.ownerId(), lease.taskId(), lease.goalRevision());
    return ids == null ? Set.of() : ids;
  }

  private Optional<ConversationReadMaterial> findConversationReadMaterial(
      RunLease lease, String sourceId, long revision) {
    if (materialStore == null) {
      return Optional.empty();
    }
    Optional<ConversationReadMaterial> found =
        materialStore.findConversationReadMaterial(
            lease.ownerId(), lease.conversationId(), sourceId, revision);
    return found == null ? Optional.empty() : found;
  }

  private boolean hasConversationDocumentRead(RunLease lease, DocumentRef expected) {
    if (workingSets == null) {
      return false;
    }
    List<WorkRefSummary> reads = workingSets.documentReads(lease.ownerId(), lease.conversationId());
    if (reads == null) {
      return false;
    }
    for (WorkRefSummary read : reads) {
      if (read != null
          && read.ref() instanceof DocumentRef ref
          && expected.documentId().equals(ref.documentId())
          && matchesRevision(expected.revision(), ref.revision())) {
        return true;
      }
    }
    return false;
  }

  private boolean hasDocumentAuthoringEvidence(RunLease lease, DocumentRef expected) {
    if (approvals != null) {
      List<ProposalSummary> taskProposals = approvals.listForTask(lease.ownerId(), lease.taskId());
      if (taskProposals != null) {
        for (ProposalSummary proposal : taskProposals) {
          if (isAppliedDocumentProposal(proposal, expected)) {
            return true;
          }
        }
      }
    }
    if (expected.revision() == 0 && workingSets != null) {
      List<WorkRefSummary> products =
          workingSets.productFacts(lease.ownerId(), lease.conversationId());
      if (products != null) {
        for (WorkRefSummary product : products) {
          if (product != null
              && ProposalStatus.APPLIED.getCode().equals(product.status())
              && product.ref() instanceof ProposalRef propRef
              && ProposalKind.DOCUMENT_EDIT.getCode().equals(propRef.proposalKind())
              && expected.documentId().equals(propRef.targetId())) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private static boolean isAppliedDocumentProposal(ProposalSummary proposal, DocumentRef expected) {
    if (proposal == null || !ProposalStatus.APPLIED.getCode().equals(proposal.status())) {
      return false;
    }
    String kind = proposal.kind();
    boolean isCreate = ProposalKind.DOCUMENT_CREATE.getCode().equals(kind);
    boolean isEdit = ProposalKind.DOCUMENT_EDIT.getCode().equals(kind);
    if (!isCreate && !isEdit) {
      return false;
    }
    if (proposal.receipt() != null && expected.documentId().equals(proposal.receipt().targetId())) {
      return matchesRevision(expected.revision(), proposal.receipt().revision());
    }
    return expected.revision() == 0 && isEdit && expected.documentId().equals(proposal.targetId());
  }

  private boolean hasCaptureAuthoringEvidence(RunLease lease, CaptureRef expected) {
    if (approvals == null) {
      return false;
    }
    List<ProposalSummary> taskProposals = approvals.listForTask(lease.ownerId(), lease.taskId());
    if (taskProposals == null) {
      return false;
    }
    for (ProposalSummary proposal : taskProposals) {
      if (proposal != null
          && ProposalStatus.APPLIED.getCode().equals(proposal.status())
          && ProposalKind.CAPTURE_NOTE.getCode().equals(proposal.kind())
          && proposal.receipt() != null
          && expected.captureId().equals(proposal.receipt().targetId())
          && matchesRevision(expected.revision(), proposal.receipt().revision())) {
        return true;
      }
    }
    return false;
  }

  private static boolean canReuseCrossTaskMaterial(
      RunLease lease, ConversationReadMaterial existing, long requiredRevision) {
    if (existing == null || existing.ref() == null) {
      return false;
    }
    if (lease.taskId().equals(existing.ref().sourceTaskId())) {
      return false;
    }
    return matchesRevision(requiredRevision, existing.revision());
  }

  private static boolean matchesRevision(long expected, long observed) {
    return expected == 0 || expected == observed;
  }

  private String recordReadOnExistingTaskMaterial(RunLease lease, MaterialContent existing) {
    MaterialView meta = existing.metadata();
    if (meta == null || meta.characters() <= 0 || materialStore == null) {
      return null;
    }
    materialStore.recordRead(lease, meta.id(), 0, meta.characters());
    return meta.id();
  }

  private String recordCrossTaskReuse(RunLease lease, ConversationReadMaterial existing) {
    if (materialStore == null) {
      return null;
    }
    materialStore.recordCrossTaskRead(
        lease, existing.ref(), Math.max(1, existing.readCharacters()));
    return existing.ref().materialId();
  }

  private String freezeForCitation(RunLease lease, WorkRef ref) {
    if (knowledgeMaterials == null) {
      return null;
    }
    MaterialContent frozen = knowledgeMaterials.freezeForCitation(lease, ref);
    if (frozen == null || frozen.metadata() == null || frozen.metadata().characters() <= 0) {
      return null;
    }
    return frozen.metadata().id();
  }
}
