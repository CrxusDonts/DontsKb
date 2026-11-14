package com.donts.backend.asset.application.upload;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.application.upload.dto.AssetUploadInput;
import com.donts.backend.asset.application.upload.dto.AssetUploadTicket;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.DirectUpload;
import com.donts.backend.asset.domain.model.DirectUploadStatus;
import com.donts.backend.asset.domain.model.SignedUpload;
import com.donts.backend.asset.domain.model.UploadedObject;
import com.donts.backend.asset.domain.repository.DirectUploads;
import com.donts.backend.asset.domain.storage.DirectUploadStorage;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
@Transactional(propagation = Propagation.NOT_SUPPORTED)
public class DirectUploadService {
  /**
   * 稳定会话、配额与最终发布的短事务边界。
   */
  private final DirectUploads uploads;

  /**
   * 官方预签名及对象元数据查询边界。
   */
  private final DirectUploadStorage directStorage;

  /**
   * 有界原始读取，用于独立校验真实摘要。
   */
  private final ObjectStorage storage;

  /**
   * 会话期限与确认时刻的可信时钟。
   */
  private final Clock clock;

  /**
   * 进程内最多八个未完成票据同时核验；不排队持有更多字节或等待外部 I/O。
   */
  private final Semaphore verificationSlots = new Semaphore(8);

  public AssetUploadTicket prepare(String ownerId, AssetUploadInput input) {
    // 1. 身份来自调用方可信上下文，客户端只能声明输入内容，不能选择资源键。
    if (input == null || input.size() == null || input.operationId() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      UUID operation = UUID.fromString(input.operationId());
      if (!operation.toString().equals(input.operationId())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    } catch (IllegalArgumentException _) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Instant now = clock.instant();
    Asset candidate =
        Asset.prepare(
            ownerId, input.fileName(), input.contentType(), input.size(), input.sha256(), now);

    // 2. 必须先提交稳定票据，再签发能力；重试沿用同一对象及最初期限。
    DirectUpload upload =
        uploads.reserve(input.operationId(), candidate, now.plusSeconds(600), now);
    return ticket(upload);
  }

  public AssetUploadTicket get(String ownerId, String assetId) {
    DirectUpload upload =
        uploads
            .findOwned(ownerId, assetId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return ticket(upload);
  }

  public AssetView complete(String ownerId, String assetId) {
    // 1. 先核实归属和状态，未知或过期票据不得访问对象存储。
    DirectUpload upload =
        uploads
            .findOwned(ownerId, assetId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (upload.status() == DirectUploadStatus.COMPLETED) {
      return view(upload.prepared());
    }
    upload.requirePending(clock.instant());
    // 在完整确认返回前持有名额，覆盖 HEAD、有限字节、摘要及数据库提交等待。
    if (!verificationSlots.tryAcquire()) {
      throw new BusinessException(ErrorCode.RATE_LIMITED);
    }
    try {
      Asset asset = upload.prepared();

      // 2. 远程 HEAD 与有界读取都在事务外；真实摘要独立于客户端及对象元数据。
      UploadedObject object =
          directStorage
              .inspect(asset.objectKey())
              .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
      if (object.size() != asset.size() || !asset.contentType().equals(object.contentType())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      byte[] bytes;
      try {
        bytes = storage.read(asset.objectKey(), asset.size());
      } catch (BusinessException readFailure) {
        // 存储读取预算或原始字节异常属于未确认内容冲突，依赖不可用仍保留 503。
        if (readFailure.getCode() == ErrorCode.INTERNAL_ERROR) {
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
        }
        throw readFailure;
      }
      if (bytes == null
          || bytes.length != asset.size()
          || !Asset.sha256(bytes).equals(asset.sha256())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }

      // 3. 短事务行锁再次校验状态和期限，与清理认领互斥后原子发布。
      try {
        DirectUpload completed = uploads.complete(ownerId, assetId, clock.instant());
        return view(completed.prepared());
      } catch (RuntimeException commitFailure) {
        // 提交结果未知只按原票据核实，永不删除可能已经发布的不可变对象。
        try {
          Optional<DirectUpload> persisted = uploads.findOwned(ownerId, assetId);
          if (persisted.isPresent() && persisted.get().status() == DirectUploadStatus.COMPLETED) {
            return view(persisted.get().prepared());
          }
        } catch (RuntimeException verificationFailure) {
          commitFailure.addSuppressed(verificationFailure);
        }
        throw commitFailure;
      }
    } finally {
      verificationSlots.release();
    }
  }

  private AssetUploadTicket ticket(DirectUpload upload) {
    AssetUploadTicket.AssetUploadTicketBuilder builder =
        AssetUploadTicket.builder()
            .asset(view(upload.prepared()))
            .status(upload.status().getCode())
            .expiresAt(upload.expiresAt());
    if (upload.status() == DirectUploadStatus.COMPLETED) {
      return builder.headers(Map.of()).build();
    }
    Instant now = clock.instant();
    upload.requirePending(now);
    Duration remaining = Duration.between(now, upload.expiresAt());
    if (remaining.getSeconds() < 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    SignedUpload signed = directStorage.sign(upload.prepared(), remaining);
    return builder
        .method(HttpMethod.PUT.name())
        .url(signed.url())
        .headers(signed.headers())
        .build();
  }

  private static AssetView view(Asset asset) {
    return AssetView.builder()
        .id(asset.id())
        .fileName(asset.fileName())
        .contentType(asset.contentType())
        .size(asset.size())
        .sha256(asset.sha256())
        .createdAt(asset.createdAt())
        .build();
  }
}
