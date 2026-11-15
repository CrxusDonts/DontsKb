package com.donts.backend.knowledge.application.navigationstate;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationSnapshot;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationStateEntry;
import com.donts.backend.knowledge.domain.navigationstate.repository.NavigationStateRepository;
import com.donts.backend.knowledge.domain.navigationstate.service.PersonalNavigation;
import com.donts.backend.knowledge.domain.tree.service.DocumentTree;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class NavigationStateService {
  /**
   * 账号导航状态边界，所有写入仍按活动文档和可信账号限定。
   */
  private final NavigationStateRepository repository;

  /**
   * 服务端时钟，不接受客户端伪造收藏或访问时刻。
   */
  private final Clock clock;

  public NavigationSnapshot list(String ownerId) {
    // 同一查询同时读取正文摘要、树位置和导航状态；不在截断树上计算位置。
    List<NavigationStateEntry> entries =
        repository.listActive(ownerId, DocumentTree.MAX_DOCUMENTS + 1);
    return PersonalNavigation.from(entries);
  }

  @Transactional
  public void favorite(String ownerId, String documentId, boolean favorite) {
    // 1. 与移动、回收和恢复采用同一账号行锁，状态检查与写入不可被软删除穿插。
    if (!repository.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }

    // 2. 仅修改收藏列，不改访问状态、正文、修订或历史。
    Instant favoritedAt = favorite ? clock.instant().truncatedTo(ChronoUnit.MICROS) : null;
    if (!repository.favorite(ownerId, documentId, favoritedAt)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @Transactional
  public Instant visit(String ownerId, String documentId) {
    // 1. 先串行化页面生命周期操作，再以活动归属条件执行字段级更新。
    if (!repository.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Instant visitedAt = clock.instant().truncatedTo(ChronoUnit.MICROS);
    if (!repository.visit(ownerId, documentId, visitedAt)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }

    // 2. 回执只确认本次导航访问时间，不伪造正文保存修订。
    return visitedAt;
  }
}
