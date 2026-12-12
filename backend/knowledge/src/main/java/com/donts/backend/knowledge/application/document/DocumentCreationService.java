package com.donts.backend.knowledge.application.document;

import com.donts.backend.common.digest.DigestUtils;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.validation.UuidValidator;
import com.donts.backend.knowledge.api.KnowledgeApi.SourceCreation;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.CreationReceipt;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.CreationRepository;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import com.donts.backend.knowledge.domain.tree.service.DocumentTree;
import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class DocumentCreationService {
  /**
   * 复用正文、资源及首个历史快照的创建规则，加入当前事务。
   */
  private final DocumentService documents;

  /**
   * 同账号导航修改共享锁，防止创建和移动、删除相互覆盖。
   */
  private final NavigationRepository navigation;

  /**
   * 客户端网络重试对应的持久化原始确认。
   */
  private final CreationRepository receipts;

  @Transactional
  public Document create(String ownerId, CreateDocumentCommand request) {
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String hash = request.operationId() == null ? null : fingerprint(request);
    return createOnce(ownerId, request.operationId(), hash, () -> request);
  }

  @Transactional
  public Document createFromSource(
      String ownerId,
      String operationId,
      SourceCreation source,
      String resolvedTitle,
      Supplier<DocumentContent> convert) {
    if (source == null || StringUtils.isBlank(source.sourceKey()) || convert == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 新块 ID、来源当前标题和后台快照都可能变化，只有来源和用户指定的参数属于同一次请求。
    String id = operationId == null ? null : UuidValidator.requireCanonical(operationId);
    String hash = id == null ? null : DigestUtils.sha256Hex(JsonUtils.toCanonicalJson(source));
    return createOnce(
        ownerId,
        id,
        hash,
        () -> {
          DocumentContent content = convert.get();
          return new CreateDocumentCommand(
              resolvedTitle, content, id, source.parentId(), source.position());
        });
  }

  private Document createOnce(
      String ownerId, String operationId, String hash, Supplier<CreateDocumentCommand> prepare) {
    // 1. 在同一账号锁内检查已提交的原始回执。命中时不再执行转换和导航写入。
    if (!navigation.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (operationId != null) {
      Optional<CreationReceipt> existing = receipts.findOwned(ownerId, operationId);
      if (existing.isPresent()) {
        CreationReceipt receipt = existing.get();
        if (!receipt.requestHash().equals(hash)) {
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
        }
        return receipt.document();
      }
    }

    // 2. 正文、历史与位置加入同一事务；无效父页面或位置必须回滚已经创建的正文。
    CreateDocumentCommand request = prepare.get();
    Document created = documents.create(ownerId, request.title(), request.content());
    List<NavigationEntry> entries = navigation.listOwned(ownerId, DocumentTree.MAX_DOCUMENTS + 1);
    DocumentTree tree = new DocumentTree(entries);
    List<NavigationNode> moved = tree.move(created.id(), request.parentId(), request.position());
    navigation.saveOwned(ownerId, DocumentTree.changedPositions(entries, moved));

    // 3. 回执与新文档共同提交；其存储失败不能向客户端确认创建成功。
    if (operationId != null) {
      receipts.insert(ownerId, operationId, new CreationReceipt(hash, created));
    }
    return created;
  }

  private String fingerprint(CreateDocumentCommand request) {
    CreateDocumentCommand input =
        new CreateDocumentCommand(
            request.title(), request.content(), null, request.parentId(), request.position());
    return DigestUtils.sha256Hex(JsonUtils.toCanonicalJson(input));
  }
}
