package com.donts.backend.agent.application.approval;

import com.donts.backend.agent.application.approval.dto.ApprovalSettingsCommand;
import com.donts.backend.agent.application.approval.dto.ApprovalSettingsView;
import com.donts.backend.agent.application.approval.port.ApprovalSettingsStore;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** 账号默认 Agent 审批模式设置的读取与幂等更新服务。 */
@Service
@RequiredArgsConstructor
public class ApprovalSettingsService {
  /** 审批设置持久化端口。 */
  private final ApprovalSettingsStore store;

  /**
   * 读取账号默认审批模式设置；未保存过时返回默认视图（revision=0）。
   *
   * @param ownerId 可信账号标识
   * @return 账号默认审批设置视图
   */
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public ApprovalSettingsView get(String ownerId) {
    return store
        .find(ownerId)
        .orElseGet(() -> new ApprovalSettingsView(ApprovalMode.DEFAULT.getCode(), 0L, null));
  }

  /**
   * 读取账号当前默认审批模式枚举（供新建会话继承）。
   *
   * @param ownerId 可信账号标识
   * @return 当前账号默认审批模式
   */
  public ApprovalMode resolveDefaultMode(String ownerId) {
    return store
        .find(ownerId)
        .map(view -> ApprovalMode.fromCodeOrDefault(view.defaultMode()))
        .orElse(ApprovalMode.DEFAULT);
  }

  /**
   * 在账号行锁内幂等保存默认审批模式。
   *
   * @param ownerId 可信账号标识
   * @param command 幂等更新命令
   * @return 更新后的设置视图
   */
  @Transactional
  public ApprovalSettingsView save(String ownerId, ApprovalSettingsCommand command) {
    if (command == null || command.baseRevision() == null || command.baseRevision() < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String operationId = requireUuid(command.operationId());
    ApprovalMode mode = ApprovalMode.fromCode(command.defaultMode());
    String fingerprint =
        sha256(
            JsonUtils.toCanonicalJson(
                Map.of("baseRevision", command.baseRevision(), "defaultMode", mode.getCode())));
    long currentRevision = store.lock(ownerId);
    Optional<ApprovalSettingsView> prior = store.findOperation(ownerId, operationId, fingerprint);
    if (prior.isPresent()) {
      return prior.get();
    }
    if (currentRevision != command.baseRevision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    ApprovalSettingsView saved = store.save(ownerId, currentRevision, mode);
    store.recordOperation(ownerId, operationId, fingerprint, saved);
    return saved;
  }

  private static String requireUuid(String raw) {
    try {
      return UUID.fromString(raw).toString();
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String sha256(String data) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(data.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }
}
