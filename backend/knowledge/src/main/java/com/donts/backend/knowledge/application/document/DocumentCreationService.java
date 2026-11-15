package com.donts.backend.knowledge.application.document;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.document.model.CreationReceipt;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.CreationRepository;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import com.donts.backend.knowledge.domain.tree.service.DocumentTree;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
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
    // 1. 串行化同账号创建及树修改；相同操作重试先返回原始确认，不重复校验已变化的树。
    if (!navigation.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String hash = request.operationId() == null ? null : fingerprint(request);
    if (request.operationId() != null) {
      Optional<CreationReceipt> existing = receipts.findOwned(ownerId, request.operationId());
      if (existing.isPresent()) {
        CreationReceipt receipt = existing.get();
        if (!receipt.requestHash().equals(hash)) {
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
        }
        return receipt.document();
      }
    }

    // 2. 正文、历史与位置加入同一事务；无效父页面或位置必须回滚已经创建的正文。
    Document created = documents.create(ownerId, request.title(), request.content());
    List<NavigationEntry> entries = navigation.listOwned(ownerId, DocumentTree.MAX_DOCUMENTS + 1);
    DocumentTree tree = new DocumentTree(entries);
    List<NavigationNode> snapshot = tree.nodes();
    int position =
        request.position() == null
            ? (int)
                snapshot.stream()
                    .filter(
                        node ->
                            !node.id().equals(created.id())
                                && Objects.equals(node.parentId(), request.parentId()))
                    .count()
            : request.position();
    List<NavigationNode> moved = tree.move(created.id(), request.parentId(), position);
    navigation.saveOwned(ownerId, moved);

    // 3. 回执与新文档共同提交；其存储失败不能向客户端确认创建成功。
    if (request.operationId() != null) {
      receipts.insert(ownerId, request.operationId(), new CreationReceipt(hash, created));
    }
    return created;
  }

  private String fingerprint(CreateDocumentCommand request) {
    CreateDocumentCommand input =
        new CreateDocumentCommand(
            request.title(), request.content(), null, request.parentId(), request.position());
    try {
      byte[] digest =
          MessageDigest.getInstance("SHA-256")
              .digest(JsonUtils.toCanonicalJson(input).getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(digest);
    } catch (NoSuchAlgorithmException unavailable) {
      throw new IllegalStateException("JDK SHA-256 unavailable", unavailable);
    }
  }
}
