package com.donts.backend.agent.application.material;

import com.donts.backend.agent.application.material.dto.ExecutionResultPage;
import com.donts.backend.agent.application.material.dto.StoredExecutionResult;
import com.donts.backend.agent.application.material.port.ExecutionResultStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.asset.api.placement.TaskFileArea;
import com.donts.backend.asset.api.placement.TaskFilePlacement;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/** 只读结果完整字节的分页与持久化入口。 */
@Service
@RequiredArgsConstructor
public class ExecutionResults {
  /** 带围栏的结果元数据和小结果存储。 */
  private final ExecutionResultStore store;

  /** 大结果的私有临时对象接口。 */
  private final ObjectProvider<AssetMaintenanceApi> assets;

  /** 过期时钟。 */
  private final Clock clock;

  /** 保存原始字节后返回不透明引用；同调用异内容拒绝。 */
  public String store(ExecutionLease lease, String callId, String content) {
    if (lease == null
        || callId == null
        || callId.isBlank()
        || callId.length() > 200
        || content == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
    if (bytes.length > 20 * 1024 * 1024) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    String digest = hash(bytes);
    Optional<StoredExecutionResult> prior = store.byCall(lease, callId);
    if (prior.isPresent()) {
      StoredExecutionResult existing = prior.get();
      validate(lease, existing);
      if (!existing.sha256().equals(digest) || existing.byteLength() != bytes.length) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return existing.ref();
    }
    String ref = UUID.randomUUID().toString();
    String temporary = null;
    java.time.Instant expires = clock.instant().plus(Duration.ofDays(7));
    byte[] inline = bytes;
    if (bytes.length > 65536) {
      AssetMaintenanceApi api = assets.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      String operation =
          UUID.nameUUIDFromBytes(
                  (lease.ownerId()
                          + ":"
                          + lease.taskId()
                          + ":"
                          + lease.goalRevision()
                          + ":"
                          + callId)
                      .getBytes(StandardCharsets.UTF_8))
              .toString();
      TaskFilePlacement placement =
          new TaskFilePlacement(
              lease.conversationId(),
              lease.taskId(),
              TaskFileArea.RUNS,
              lease.runId(),
              "result-" + operation + ".txt");
      com.donts.backend.asset.api.TemporaryAssetView uploaded;
      try {
        uploaded =
            api.recoverTemporary(lease.ownerId(), operation)
                .orElseGet(
                    () ->
                        api.putTemporary(
                            lease.ownerId(),
                            operation,
                            placement,
                            "result.txt",
                            "text/plain",
                            bytes));
      } catch (BusinessException failure) {
        if (failure.getCode() == ErrorCode.OPERATION_CONFLICT) {
          throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
        }
        throw failure;
      }
      if (!"stored".equals(uploaded.state())
          || uploaded.size() != bytes.length
          || !digest.equals(uploaded.sha256())
          || !uploaded.expiresAt().isAfter(clock.instant())) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      temporary = uploaded.id();
      expires = uploaded.expiresAt();
      inline = null;
    }
    StoredExecutionResult value =
        StoredExecutionResult.builder()
            .ref(ref)
            .ownerId(lease.ownerId())
            .taskId(lease.taskId())
            .goalRevision(lease.goalRevision())
            .callId(callId)
            .sha256(digest)
            .byteLength(bytes.length)
            .inlineBytes(inline)
            .temporaryId(temporary)
            .expiresAt(expires)
            .chunkHashes(chunkHashes(bytes))
            .build();
    StoredExecutionResult saved = store.insert(lease, value);
    validate(lease, saved);
    if (!saved.sha256().equals(digest) || saved.byteLength() != bytes.length) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return saved.ref();
  }

  /** 基于不可变记录和实际字节分页；过期、越权或损坏一律拒绝。 */
  public ExecutionResultPage read(ExecutionLease lease, String ref, int offset, int limitBytes) {
    StoredExecutionResult value =
        store.find(lease, ref).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    validate(lease, value);
    byte[] bytes = value.inlineBytes();
    if (bytes == null) {
      AssetMaintenanceApi api = assets.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      if (value.chunkHashes() != null) {
        return readChunks(api, lease, value, offset, limitBytes);
      }
      bytes = api.readTemporary(lease.ownerId(), value.temporaryId()).bytes();
    }
    if (bytes.length != value.byteLength() || !hash(bytes).equals(value.sha256())) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    if (value.inlineBytes() == null && value.chunkHashes() == null) {
      store.initializeChunkHashes(lease, value, chunkHashes(bytes));
    }
    return utf8Page(bytes, offset, limitBytes);
  }

  private static String chunkHashes(byte[] bytes) {
    java.util.List<String> hashes = new java.util.ArrayList<>();
    for (int start = 0; start < bytes.length; start += 16384) {
      hashes.add(
          hash(java.util.Arrays.copyOfRange(bytes, start, Math.min(bytes.length, start + 16384))));
    }
    return com.donts.backend.common.json.JsonUtils.toJson(hashes);
  }

  private ExecutionResultPage readChunks(
      AssetMaintenanceApi api,
      ExecutionLease lease,
      StoredExecutionResult value,
      int offset,
      int limit) {
    if (offset < 0 || offset > value.byteLength() || limit < 1 || limit > 16384) {
      throw new IllegalArgumentException("Invalid result page");
    }
    if (offset == value.byteLength()) {
      return new ExecutionResultPage("", offset, true, offset);
    }
    java.util.List<?> hashes =
        com.donts.backend.common.json.JsonUtils.fromJson(value.chunkHashes(), java.util.List.class);
    int first = offset / 16384;
    int end = Math.min(value.byteLength(), offset + limit);
    int last = Math.min((value.byteLength() - 1) / 16384, end / 16384);
    java.io.ByteArrayOutputStream joined = new java.io.ByteArrayOutputStream();
    for (int chunk = first; chunk <= last; chunk++) {
      int start = chunk * 16384;
      int size = Math.min(16384, value.byteLength() - start);
      byte[] part = api.readTemporaryRange(lease.ownerId(), value.temporaryId(), start, size);
      if (part.length != size || chunk >= hashes.size() || !hash(part).equals(hashes.get(chunk))) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      joined.writeBytes(part);
    }
    int base = first * 16384;
    ExecutionResultPage page = utf8Page(joined.toByteArray(), offset - base, limit);
    int next = base + page.nextOffset();
    return new ExecutionResultPage(
        page.content(), next, next == value.byteLength(), value.byteLength());
  }

  private void validate(ExecutionLease lease, StoredExecutionResult value) {
    if (!java.util.Objects.equals(value.ownerId(), lease.ownerId())
        || !java.util.Objects.equals(value.taskId(), lease.taskId())
        || value.goalRevision() != lease.goalRevision()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!value.expiresAt().isAfter(clock.instant())) {
      throw new BusinessException(ErrorCode.AGENT_RESULT_EXPIRED);
    }
  }

  private static String hash(byte[] bytes) {
    try {
      return HexFormat.of()
          .formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (java.security.NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  /** 按字节偏移分页，绝不拆开 UTF-8 字符。 */
  public static ExecutionResultPage utf8Page(byte[] bytes, int offset, int limitBytes) {
    if (bytes == null
        || offset < 0
        || offset > bytes.length
        || limitBytes < 1
        || limitBytes > 16384
        || (offset < bytes.length && (bytes[offset] & 0xc0) == 0x80)) {
      throw new IllegalArgumentException("Invalid result page");
    }
    int end = Math.min(bytes.length, offset + limitBytes);
    while (end < bytes.length && (bytes[end] & 0xc0) == 0x80) {
      end--;
    }
    if (end == offset && offset < bytes.length) {
      throw new IllegalArgumentException("Page too small for character");
    }
    return new ExecutionResultPage(
        new String(bytes, offset, end - offset, StandardCharsets.UTF_8),
        end,
        end == bytes.length,
        bytes.length);
  }
}
