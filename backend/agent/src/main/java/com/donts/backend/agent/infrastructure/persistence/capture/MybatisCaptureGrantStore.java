package com.donts.backend.agent.infrastructure.persistence.capture;

import com.donts.backend.agent.application.capture.dto.CaptureGrantView;
import com.donts.backend.agent.application.capture.port.CaptureGrantStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 基于 MyBatis 的会话级收集授权持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisCaptureGrantStore implements CaptureGrantStore {
  /**
   * 当前功能的持久化访问入口，参与调用方事务。
   */
  private final CaptureGrantMapper mapper;

  /**
   * 会话存在性校验与行锁入口，与任务准入保持串行化。
   */
  private final ConversationMapper conversations;

  /**
   * 可信设备会话身份与撤销状态查询入口。
   */
  private final ExecutionIdentity identity;

  @Override
  public List<CaptureGrantView> list(SessionReference session, String conversation) {
    if (conversations.conversation(session.ownerId(), conversation) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return mapper.list(session.ownerId(), conversation, session.digest());
  }

  @Override
  @Transactional
  public CaptureGrantView grant(SessionReference s, String c, String operation, int seconds) {
    // 1. 核对当前设备与授权期限，操作标识同时作为授权幂等键。
    if (!identity.isActive(s)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    if (seconds < 60 || seconds > 3600) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String id;
    try {
      id = UUID.fromString(operation).toString();
    } catch (RuntimeException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 2. 在所属会话锁内新增或读取原授权，再核对设备范围和有效期。
    if (conversations.lockConversation(s.ownerId(), c) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    mapper.insert(id, s.ownerId(), c, s.digest(), seconds);
    List<CaptureGrantView> grants = list(s, c);
    CaptureGrantView grant =
        grants.stream()
            .filter(g -> g.id().equals(id))
            .findFirst()
            .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
    if (!grant.currentDevice()
        || grant.expiresAt().getEpochSecond() - grant.createdAt().getEpochSecond() != seconds) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return grant;
  }

  @Override
  @Transactional
  public void revoke(SessionReference s, String id) {
    // 按账号定位授权所属会话，取得同一会话锁后撤销，和任务准入保持串行。
    String c = mapper.conversation(s.ownerId(), id);
    if (c == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (conversations.lockConversation(s.ownerId(), c) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    mapper.revoke(s.ownerId(), id);
  }

  @Override
  public Optional<String> lockActive(RunLease l) {
    // 校验当前运行绑定的设备会话未撤销，再在任务授权范围内查找有效收集授权。
    if (!identity.isActive(new SessionReference(l.ownerId(), l.sessionDigest()))) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    return Optional.ofNullable(mapper.active(l.ownerId(), l.taskId(), l.sessionDigest()));
  }
}
