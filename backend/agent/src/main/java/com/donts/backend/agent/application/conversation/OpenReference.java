package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalDetail;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot;
import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputPage;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.domain.task.service.TextPage;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;

/**
 * 统一只读引用打开与会话内检索用例：模型仅凭服务端签发的短句柄请求打开对象，裸 UUID 不授予读取权限。
 * 通过穷尽 switch(WorkRef) 分派到各模块既有权威读取入口并实时校验账号与会话归属。
 */
@Service
@RequiredArgsConstructor
public class OpenReference {
  /** 会话历史引用搜索默认条目上限。 */
  public static final int DEFAULT_SEARCH_LIMIT = 10;

  /** 会话历史引用搜索最大条目上限。 */
  public static final int MAX_SEARCH_LIMIT = 20;

  /** 修订号前缀。 */
  private static final String REVISION_PREFIX = "r";

  /** 产物版本号前缀。 */
  private static final String VERSION_PREFIX = "v";

  /** 对象已删除或不可访问时的状态编码。 */
  private static final String STATUS_UNAVAILABLE = "unavailable";

  /** 历史句柄带有与冻结窗口短句柄区分的前缀。 */
  private static final String HISTORICAL_HANDLE_PREFIX = "h-";

  /** 历史句柄携带持久化会话引用行的 UUID。 */
  private static final Pattern HISTORICAL_HANDLE =
      Pattern.compile(HISTORICAL_HANDLE_PREFIX + "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}");

  /** 冻结工作集上下文读取端口。 */
  private final ConversationWorkingSetStore workingSets;

  /** 会话级引用索引持久化端口。 */
  private final ConversationStore conversations;

  /** 冻结材料校验、分页与跨任务阅读溯源服务。 */
  private final MaterialContentReader materialReader;

  /** 收集与知识材料正文格式化服务。 */
  private final KnowledgeMaterials knowledgeMaterials;

  /** 文档授权阅读记录组件。 */
  private final ConversationDocumentReads documentReads;

  /** 知识库公开读取与渲染入口。 */
  private final KnowledgeApi knowledge;

  /** 工作区产物精确版本读取服务。 */
  private final WorkspaceOutputs workspaceOutputs;

  /** 审批提案只读详情服务。 */
  private final ApprovalService approvals;

  /** 任务快照只读查询端口。 */
  private final TaskStore tasks;

  /**
   * 按服务端签发的可见短句柄只读打开会话中的工作对象并分页返回内容。
   *
   * @param lease 当前运行持有的可信租约
   * @param handle 服务端签发的短句柄（冻结句柄如 m1/d2，或 search 返回的历史句柄）
   * @param offset 起始 UTF-16 字符偏移，为空时默认 0
   * @param limit 单页 UTF-8 字节上限，默认为 32 KiB
   * @return 含版本号、分页游标、过期标志与诊断说明的打开结果
   */
  public OpenReferenceResult open(RunLease lease, String handle, Integer offset, Integer limit) {
    // 1. 校验租约与分页参数，不允许空句柄或负偏移。
    if (lease == null || handle == null || handle.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    int resolvedOffset = offset == null ? 0 : offset;
    int resolvedLimit =
        limit == null ? TextPage.MAX_READ_BYTES : Math.min(limit, TextPage.MAX_READ_BYTES);
    if (resolvedOffset < 0 || resolvedLimit < TextPage.MIN_READ_BYTES) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (handle.startsWith("input:")) {
      return workspaceOutputs.readInput(lease, handle, resolvedOffset, resolvedLimit);
    }
    // 2. 仅在当前任务冻结可见集或本会话已登记历史引用中解析句柄，裸 UUID 直接拒绝。
    VisibleWorkRef resolved =
        resolveHandle(lease, handle.strip())
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    // 3. 对封闭引用族执行穷尽 switch 分派，在每个分支实时校验归属并读取权威内容。
    return switch (resolved.ref()) {
      case MaterialRef mat -> openMaterial(lease, resolved, mat, resolvedOffset, resolvedLimit);
      case DocumentRef doc -> openDocument(lease, resolved, doc, resolvedOffset, resolvedLimit);
      case CaptureRef cap -> openCapture(lease, resolved, cap, resolvedOffset, resolvedLimit);
      case OutputRef out -> openOutput(lease, resolved, out, resolvedOffset, resolvedLimit);
      case ProposalRef prop -> openProposal(lease, resolved, prop, resolvedOffset, resolvedLimit);
      case TaskRef taskRef -> openTask(lease, resolved, taskRef, resolvedOffset, resolvedLimit);
    };
  }

  /**
   * 在当前会话授权范围内按标题关键词与可选类型检索历史工作对象，并签发可交给 open() 的确定性短句柄。
   *
   * @param lease 当前运行持有的可信租约
   * @param query 可选标题关键词
   * @param refType 可选对象类型过滤
   * @param limit 返回上限（收敛至 1..20）
   * @return 带服务端可解析短句柄的候选引用列表
   */
  public List<VisibleWorkRef> search(RunLease lease, String query, WorkRefType refType, int limit) {
    if (lease == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    int bounded = limit <= 0 ? DEFAULT_SEARCH_LIMIT : Math.min(limit, MAX_SEARCH_LIMIT);
    // 1. 先加载本轮已冻结的可见短引用映射，保证命中热窗口对象时沿用原有短句柄。
    Map<String, VisibleWorkRef> frozenByKey = new LinkedHashMap<>();
    for (VisibleWorkRef visible : loadFrozenRefs(lease)) {
      frozenByKey.put(refIdentityKey(visible.ref()), visible);
    }
    List<IndexedWorkRef> matches =
        conversations.listIndexedReferences(
            lease.ownerId(), lease.conversationId(), query, refType, bounded);
    List<VisibleWorkRef> results = new ArrayList<>(matches.size());
    for (IndexedWorkRef match : matches) {
      WorkRefSummary summary = match.summary();
      String key = refIdentityKey(summary.ref());
      VisibleWorkRef existing = frozenByKey.get(key);
      if (existing != null) {
        results.add(existing);
      } else {
        String handle =
            StringUtils.isNotBlank(match.handle())
                ? match.handle()
                : HISTORICAL_HANDLE_PREFIX + match.id();
        VisibleWorkRef historical = toHistoricalVisible(handle, summary);
        results.add(historical);
      }
    }
    return List.copyOf(results);
  }

  private OpenReferenceResult openMaterial(
      RunLease lease, VisibleWorkRef visible, MaterialRef ref, int offset, int limit) {
    try {
      // 跨任务回读原冻结版本并在当前租约内登记阅读溯源，防止引用失真。
      MaterialPage page = materialReader.readByRef(lease, ref, offset, limit);
      int next = page.nextOffset() == null ? offset + page.text().length() : page.nextOffset();
      return OpenReferenceResult.builder()
          .handle(visible.handle())
          .ref(ref)
          .title(page.material().title())
          .versionLabel(REVISION_PREFIX + page.material().revision())
          .status("frozen")
          .sourceUrl(page.material().sourceUrl())
          .content(page.text())
          .offset(page.offset())
          .nextOffset(next)
          .hasMore(page.nextOffset() != null)
          .stale(false)
          .diagnostic(null)
          .build();
    } catch (BusinessException failure) {
      return unavailableResult(
          failure, visible, offset, "冻结材料已不可访问或内容摘要已变化：" + failure.getCode().getDesc());
    }
  }

  private OpenReferenceResult openDocument(
      RunLease lease, VisibleWorkRef visible, DocumentRef ref, int offset, int limit) {
    try {
      return readDocument(lease, ref, offset, limit).toBuilder().handle(visible.handle()).build();
    } catch (BusinessException failure) {
      return unavailableResult(failure, visible, offset, "知识文档的指定修订不存在或当前账号无权访问。");
    }
  }

  /** 已知文档 ID 与短句柄走同一分页、授权和修订登记路径。 */
  public OpenReferenceResult openCurrentDocument(RunLease lease, String id, int offset, int limit) {
    if (offset < 0 || limit < TextPage.MIN_READ_BYTES) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return readDocument(
        lease, new DocumentRef(id, 0), offset, Math.min(limit, TextPage.MAX_READ_BYTES));
  }

  private OpenReferenceResult readDocument(RunLease lease, DocumentRef ref, int offset, int limit) {
    KnowledgeApi.DocumentRevisionSnapshot snapshot =
        knowledge.readRevision(lease.ownerId(), ref.documentId(), ref.revision());
    String markdown = knowledge.renderMarkdown(snapshot.content()).markdown();
    TextPage slice = TextPage.bytes(markdown, offset, limit);
    String handle =
        StringUtils.isBlank(slice.text())
            ? null
            : documentReads.record(lease, snapshot.id(), snapshot.title(), snapshot.revision());
    DocumentRef currentRef = new DocumentRef(snapshot.id(), snapshot.revision());
    return OpenReferenceResult.builder()
        .handle(handle)
        .ref(currentRef)
        .title(snapshot.title())
        .versionLabel(REVISION_PREFIX + snapshot.revision())
        .status(ref.revision() > 0 ? "frozen" : "current")
        .content(slice.text())
        .offset(offset)
        .nextOffset(slice.nextOffset())
        .hasMore(slice.hasMore())
        .stale(false)
        .build();
  }

  private OpenReferenceResult openCapture(
      RunLease lease, VisibleWorkRef visible, CaptureRef ref, int offset, int limit) {
    try {
      MaterialContent formatted = knowledgeMaterials.freezeReference(lease.ownerId(), ref);
      MaterialView snapshot = formatted.metadata();
      TextPage slice = TextPage.bytes(formatted.body(), offset, limit);
      if (StringUtils.isNotBlank(slice.text())) {
        knowledgeMaterials.recordOpenedCapture(lease, formatted, slice.nextOffset());
      }
      CaptureRef currentRef = new CaptureRef(snapshot.captureId(), snapshot.revision());
      return OpenReferenceResult.builder()
          .handle(visible.handle())
          .ref(currentRef)
          .title(snapshot.title())
          .versionLabel(REVISION_PREFIX + snapshot.revision())
          .status("current")
          .sourceUrl(snapshot.sourceUrl())
          .content(slice.text())
          .offset(offset)
          .nextOffset(slice.nextOffset())
          .hasMore(slice.hasMore())
          .stale(false)
          .build();
    } catch (BusinessException failure) {
      String diagnostic =
          failure.getCode() == ErrorCode.REVISION_CONFLICT
              ? "收集卡片已更新，无法读取原引用修订。"
              : "收集卡片已删除或当前账号无权访问。";
      return unavailableResult(failure, visible, offset, diagnostic);
    }
  }

  private OpenReferenceResult openOutput(
      RunLease lease, VisibleWorkRef visible, OutputRef ref, int offset, int limit) {
    try {
      // 通过工作区产物服务按精确版本读取并校验摘要与归属。
      WorkspaceOutputPage page = workspaceOutputs.readContent(lease.ownerId(), ref, offset, limit);
      WorkspaceOutputView output = page.output();
      int effectiveVersion = Math.max(1, output.version());
      return OpenReferenceResult.builder()
          .handle(visible.handle())
          .ref(ref)
          .title(output.fileName())
          .versionLabel(VERSION_PREFIX + effectiveVersion)
          .status(output.role())
          .content(page.content() == null ? "" : page.content())
          .offset(page.offset())
          .nextOffset(page.nextOffset())
          .hasMore(page.hasMore())
          .stale(false)
          .image(page.image())
          .diagnostic(page.diagnostic())
          .build();
    } catch (BusinessException failure) {
      return unavailableResult(
          failure, visible, offset, "工作区产物不可访问或摘要校验失败：" + failure.getCode().getDesc());
    }
  }

  private OpenReferenceResult openProposal(
      RunLease lease, VisibleWorkRef visible, ProposalRef ref, int offset, int limit) {
    try {
      // 提案仅支持只读检视状态、回执与允许的后续动作，查看绝不替代用户审批。
      ProposalDetail detail = approvals.detail(lease.ownerId(), ref.proposalId());
      ProposalSummary proposal = detail.proposal();
      String summaryText = formatProposalSummary(detail);
      TextPage slice = TextPage.bytes(summaryText, offset, limit);
      boolean stale =
          ProposalStatus.EXPIRED.getCode().equals(proposal.status())
              || ProposalStatus.CONFLICTED.getCode().equals(proposal.status())
              || ProposalStatus.CANCELLED.getCode().equals(proposal.status());
      return OpenReferenceResult.builder()
          .handle(visible.handle())
          .ref(ref)
          .title(proposal.summary())
          .versionLabel(REVISION_PREFIX + proposal.goalRevision())
          .status(proposal.status())
          .content(slice.text())
          .offset(offset)
          .nextOffset(slice.nextOffset())
          .hasMore(slice.hasMore())
          .stale(stale)
          .diagnostic(stale ? "该提案已失效或存在冲突，不能直接确认。" : null)
          .build();
    } catch (BusinessException failure) {
      return unavailableResult(failure, visible, offset, "审批提案不存在或当前账号无权访问。");
    }
  }

  private OpenReferenceResult openTask(
      RunLease lease, VisibleWorkRef visible, TaskRef ref, int offset, int limit) {
    Optional<TaskView> found = tasks.findView(lease.ownerId(), ref.taskId());
    if (found.isEmpty() || !lease.conversationId().equals(found.get().conversationId())) {
      return unavailableResult(visible, offset, "目标任务不存在或不属于当前会话。");
    }
    TaskView task = found.get();
    boolean stale = task.goalRevision() != ref.goalRevision();
    String summaryText = formatTaskSummary(task);
    TextPage slice = TextPage.bytes(summaryText, offset, limit);
    return OpenReferenceResult.builder()
        .handle(visible.handle())
        .ref(new TaskRef(task.id(), Math.max(1L, task.goalRevision())))
        .title(visible.title())
        .versionLabel(REVISION_PREFIX + task.goalRevision())
        .status(task.status())
        .content(slice.text())
        .offset(offset)
        .nextOffset(slice.nextOffset())
        .hasMore(slice.hasMore())
        .stale(stale)
        .diagnostic(stale ? "任务目标已推进至第 " + task.goalRevision() + " 版。" : null)
        .build();
  }

  private Optional<VisibleWorkRef> resolveHandle(RunLease lease, String rawHandle) {
    String handle = stripMaterialScheme(rawHandle);
    // 1. 优先匹配当前任务目标修订冻结的短句柄集合。
    for (VisibleWorkRef ref : loadFrozenRefs(lease)) {
      if (handle.equals(ref.handle())) {
        return Optional.of(ref);
      }
    }
    // 2. 再按本会话永久短句柄实时查找（覆盖本轮刚通过 web_search / web_fetch 冻结的新材料）。
    Optional<IndexedWorkRef> byHandle =
        conversations.findReferenceByHandle(lease.ownerId(), lease.conversationId(), handle);
    if (byHandle.isPresent()) {
      IndexedWorkRef found = byHandle.get();
      String resolvedHandle = StringUtils.defaultIfBlank(found.handle(), handle);
      return Optional.of(toHistoricalVisible(resolvedHandle, found.summary()));
    }
    // 3. 兼容历史消息或旧工具返回的材料 UUID（仅允许打开当前会话已登记材料，裸未知 UUID 仍拒绝）。
    if (UuidStrings.isUuid(handle)) {
      Optional<IndexedWorkRef> byMaterial =
          conversations.findReferenceByMaterialId(lease.ownerId(), lease.conversationId(), handle);
      if (byMaterial.isPresent()) {
        IndexedWorkRef found = byMaterial.get();
        String resolvedHandle = StringUtils.defaultIfBlank(found.handle(), handle);
        return Optional.of(toHistoricalVisible(resolvedHandle, found.summary()));
      }
      return Optional.empty();
    }
    // 4. 兼容早期会话产生的 h-<rowId> 历史句柄。
    if (!HISTORICAL_HANDLE.matcher(handle).matches()) {
      return Optional.empty();
    }
    String id = handle.substring(HISTORICAL_HANDLE_PREFIX.length());
    return conversations
        .findIndexedReference(lease.ownerId(), lease.conversationId(), id)
        .map(summary -> toHistoricalVisible(handle, summary));
  }

  private static String stripMaterialScheme(String rawHandle) {
    String prefix = MaterialCitationCanonicalizer.MATERIAL_SCHEME;
    if (rawHandle.regionMatches(true, 0, prefix, 0, prefix.length())) {
      return rawHandle.substring(prefix.length()).strip();
    }
    return rawHandle;
  }

  private List<VisibleWorkRef> loadFrozenRefs(RunLease lease) {
    return workingSets
        .frozen(lease.ownerId(), lease.taskId(), lease.goalRevision())
        .map(FrozenConversationContext::workingSet)
        .map(ConversationContextSnapshot::refs)
        .orElse(List.of());
  }

  private static VisibleWorkRef toHistoricalVisible(String handle, WorkRefSummary summary) {
    return VisibleWorkRef.builder()
        .handle(handle)
        .ref(summary.ref())
        .title(summary.title())
        .versionLabel(summary.versionLabel())
        .status(summary.status())
        .sourceTaskId(summary.sourceTaskId())
        .goalRevision(summary.goalRevision())
        .touchedAt(summary.touchedAt())
        .sourceUrl(summary.sourceUrl())
        .build();
  }

  private static String refIdentityKey(WorkRef ref) {
    return ref.refType() + "|" + ref.objectKey();
  }

  private static OpenReferenceResult unavailableResult(
      BusinessException failure, VisibleWorkRef visible, int offset, String diagnostic) {
    if (failure.getCode() == ErrorCode.INVALID_INPUT
        || failure.getCode() == ErrorCode.AGENT_LEASE_LOST) {
      throw failure;
    }
    return unavailableResult(visible, offset, diagnostic);
  }

  private static OpenReferenceResult unavailableResult(
      VisibleWorkRef visible, int offset, String diagnostic) {
    return OpenReferenceResult.builder()
        .handle(visible.handle())
        .ref(visible.ref())
        .title(visible.title())
        .versionLabel(visible.versionLabel())
        .status(STATUS_UNAVAILABLE)
        .content("")
        .offset(offset)
        .nextOffset(offset)
        .hasMore(false)
        .stale(true)
        .diagnostic(diagnostic)
        .build();
  }

  private static String formatProposalSummary(ProposalDetail detail) {
    ProposalSummary proposal = detail.proposal();
    StringBuilder out = new StringBuilder();
    out.append("提案摘要：").append(proposal.summary()).append('\n');
    out.append("类型：")
        .append(proposal.kind())
        .append(" · 状态：")
        .append(proposal.status())
        .append('\n');
    out.append("目标：")
        .append(proposal.targetId())
        .append("（基准修订 ")
        .append(proposal.baseRevision())
        .append("）\n");
    OperationReceipt receipt = proposal.receipt();
    if (receipt != null) {
      out.append("正式回执：operationId=")
          .append(receipt.operationId())
          .append("，targetId=")
          .append(receipt.targetId())
          .append("，revision=")
          .append(receipt.revision())
          .append('\n');
    }
    if (ProposalStatus.PENDING.getCode().equals(proposal.status())) {
      out.append("后续动作：需用户在界面明确确认或拒绝，助手不可代为批准。\n");
    } else if (ProposalStatus.UNKNOWN.getCode().equals(proposal.status())) {
      out.append("后续动作：远端结果未确认，请引导用户触发核实（reconcile），勿重复派发写入。\n");
    }
    if (detail.afterMarkdown() != null && !detail.afterMarkdown().isBlank()) {
      out.append("\n变更内容预览：\n").append(detail.afterMarkdown());
    }
    return out.toString();
  }

  private static String formatTaskSummary(TaskView task) {
    StringBuilder out = new StringBuilder();
    out.append("任务目标：").append(task.goal()).append('\n');
    out.append("状态：")
        .append(task.status())
        .append("（目标修订 r")
        .append(task.goalRevision())
        .append("）\n");
    if (task.blocker() != null && !task.blocker().isBlank()) {
      out.append("阻塞原因：").append(task.blocker()).append('\n');
    }
    if (task.deliveries() != null && !task.deliveries().isEmpty()) {
      out.append("交付清单：\n");
      for (DeliveryItem item : task.deliveries()) {
        out.append("- [").append(item.status()).append("] ").append(item.label());
        if (item.reason() != null && !item.reason().isBlank()) {
          out.append("（").append(item.reason()).append("）");
        }
        out.append('\n');
      }
    }
    if (task.answer() != null && !task.answer().isBlank()) {
      out.append("\n回答正文：\n").append(task.answer());
    } else if (task.currentText() != null && !task.currentText().isBlank()) {
      out.append("\n当前输出：\n").append(task.currentText());
    }
    return out.toString();
  }
}
