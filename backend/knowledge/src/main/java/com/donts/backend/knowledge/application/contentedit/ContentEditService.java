package com.donts.backend.knowledge.application.contentedit;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.edit.CommitContentEdit;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.contentedit.dto.CompiledContentEdit;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.document.model.ContentEditReceipt;
import com.donts.backend.knowledge.domain.document.model.ContentEditResult;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.ContentEditRepository;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 内容计划预览与原子提交；所有正文写入仍进入既有文档保存链路。
 */
@Service
@RequiredArgsConstructor
public class ContentEditService {
  /**
   * 活动文档归属、CAS与历史的唯一用例入口。
   */
  private final DocumentService documents;

  /**
   * 确定性的语义编译和候选摘要。
   */
  private final ContentEditCompiler compiler;

  /**
   * 私有资源元数据校验，不读取对象字节。
   */
  private final DocumentAssetValidator assets;

  /**
   * 同账号导航和生命周期写入的锁，统一锁顺序。
   */
  private final NavigationRepository navigation;

  /**
   * 和正文/投影/历史同事务的持久成功确认。
   */
  private final ContentEditRepository receipts;

  public ContentEditPreview preview(String ownerId, String documentId, ContentEditPlan plan) {
    return prepare(ownerId, documentId, plan).preview();
  }

  public CompiledContentEdit prepare(String ownerId, String documentId, ContentEditPlan plan) {
    Document current = documents.get(ownerId, documentId);
    String requestHash = compiler.requestHash(plan);
    CompiledContentEdit compiled = compiler.compile(current, plan, requestHash);
    assets.validateOwned(ownerId, compiled.content());
    return compiled;
  }

  @Transactional
  public ContentEditResult commit(String ownerId, String documentId, CommitContentEdit request) {
    if (request == null || request.digest() == null || !request.digest().matches("[a-f0-9]{64}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String requestHash = compiler.requestHash(request.plan());
    // 1. 锁顺序与创建、树和生命周期一致；即使回执存在也必须先检查活动文档归属。
    if (!navigation.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Document current = documents.get(ownerId, documentId);
    ContentEditPlan plan = request.plan();
    Optional<ContentEditReceipt> existing = receipts.find(ownerId, documentId, plan.operationId());
    if (existing.isPresent()) {
      ContentEditReceipt receipt = existing.get();
      if (!receipt.requestHash().equals(requestHash)
          || !receipt.digest().equals(request.digest())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return receipt.result().replay();
    }

    // 2. 重算当前修订上的候选，一致性摘要不能替代当前修订和资源检查。
    CompiledContentEdit compiled = compiler.compile(current, plan, requestHash);
    if (!compiled.preview().digest().equals(request.digest())) {
      throw new BusinessException(ErrorCode.PREVIEW_MISMATCH);
    }
    Document saved =
        documents.save(
            ownerId, documentId, plan.baseRevision(), compiled.title(), compiled.content());
    ContentEditPreview preview = compiled.preview();
    ContentEditResult result =
        new ContentEditResult(
            documentId,
            plan.operationId(),
            plan.baseRevision(),
            saved.revision(),
            preview.resultHash(),
            preview.changedBlockIds(),
            preview.changedBlockCount(),
            preview.truncated(),
            false);

    // 3. 回执失败向外传播，正文、搜索/链接/资源投影与历史随事务整体回滚。
    ContentEditReceipt receipt = new ContentEditReceipt(requestHash, request.digest(), result);
    receipts.insert(ownerId, documentId, plan.operationId(), receipt);
    return result;
  }
}
