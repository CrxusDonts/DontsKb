package com.donts.backend.knowledge.application.trash;

import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.trash.model.TrashSummary;
import com.donts.backend.knowledge.domain.trash.repository.TrashRepository;
import com.donts.backend.knowledge.domain.tree.service.DocumentTree;
import java.time.Clock;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class TrashService {
  /**
   * 在事务内管理回收站状态、账号锁和导航调整。
   */
  private final TrashRepository trash;

  /**
   * 沿用文档保存的历史快照追加能力，不引入第二套历史规则。
   */
  private final DocumentRepository documents;

  /**
   * 状态转换和历史使用同一服务端时钟。
   */
  private final Clock clock;

  public List<TrashSummary> list(String ownerId, int limit) {
    if (limit < 1 || limit > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return trash.listOwned(ownerId, limit);
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public PageResult<TrashSummary> page(String ownerId, int page, int pageSize) {
    if (page < 1 || page > 1_000_000 || pageSize < 1 || pageSize > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 总量与当前页属于同一数据库快照，空页仍返回准确total，恢复后重新查询。
    long total = trash.countOwned(ownerId);
    List<TrashSummary> items = trash.pageOwned(ownerId, pageSize, (long) (page - 1) * pageSize);
    return new PageResult<>(items, total, page, pageSize);
  }

  @Transactional
  public Document trash(String ownerId, String documentId, long baseRevision) {
    return transition(ownerId, documentId, baseRevision, false);
  }

  @Transactional
  public Document restore(String ownerId, String documentId, long baseRevision) {
    return transition(ownerId, documentId, baseRevision, true);
  }

  private Document transition(
      String ownerId, String documentId, long baseRevision, boolean restoring) {
    // 1. 校验修订输入并锁定账号，与同账号树移动、删除和恢复互斥。
    if (baseRevision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!trash.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Document current =
        trash
            .loadOwned(ownerId, documentId, restoring)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));

    // 2. 复用文档修订规则，正文不变；SQL再次比较状态和修订，拦截并发正文保存。
    Document changed =
        current.save(baseRevision, current.title(), current.content(), clock.instant());
    if (restoring) {
      // 已持有与创建、导入相同的账号锁。先校验归属与修订，容量不足时保持原回收站记录。
      DocumentTree.requireCapacity(documents.countActiveOwned(ownerId) + 1);
    }
    if (!trash.transition(changed, baseRevision, restoring)) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }

    // 3. 删除仅处理单篇正文；直接孩子清除导航后成为根，后代仍跟随原孩子。
    // 恢复只清除目标导航，不能重新挂回旧孩子。状态、导航和新快照同事务回滚。
    trash.clearNavigation(ownerId, documentId, !restoring);
    documents.appendVersion(changed);
    return changed;
  }
}
