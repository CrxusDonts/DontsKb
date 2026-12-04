package com.donts.backend.agent.application.material;

import com.donts.backend.agent.application.material.dto.ExecutionResultContent;
import com.donts.backend.agent.application.material.dto.ExecutionResultPage;
import com.donts.backend.agent.application.material.dto.StoredExecutionResult;
import com.donts.backend.agent.application.material.port.ExecutionResultReader;
import com.donts.backend.agent.application.material.port.ExecutionResultStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.asset.api.TemporaryAssetView;
import com.donts.backend.asset.api.placement.TaskFileArea;
import com.donts.backend.asset.api.placement.TaskFilePlacement;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/** 只读结果完整字节的分页与持久化入口。 */
@Service
@RequiredArgsConstructor
public class ExecutionResults implements ExecutionResultReader {
  /** 带围栏的结果元数据和小结果存储。 */
  private final ExecutionResultStore store;

  /** 大结果的私有临时对象接口。 */
  private final ObjectProvider<AssetMaintenanceApi> assets;

  /** 过期时钟。 */
  private final Clock clock;

  /** 保存原始字节后返回不透明引用；同调用异内容拒绝。 */
  public String store(RunLease lease, String callId, String content) {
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
    String digest = ContentDigests.sha256(bytes);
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
    Instant expires = clock.instant().plus(Duration.ofDays(7));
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
      TemporaryAssetView uploaded;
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
  public ExecutionResultPage read(RunLease lease, String ref, int offset, int limitBytes) {
    StoredExecutionResult value =
        store.find(lease, ref).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    validate(lease, value);
    byte[] bytes = value.inlineBytes();
    if (bytes == null) {
      AssetMaintenanceApi api = assets.getIfAvailable();
      if (api == null || value.chunkHashes() == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      return readChunks(api, lease.ownerId(), value, offset, limitBytes);
    }
    if (bytes.length != value.byteLength()
        || !ContentDigests.sha256(bytes).equals(value.sha256())) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return utf8Page(bytes, offset, limitBytes);
  }

  @Override
  public Optional<ExecutionResultContent> readOwnedPrefix(
      String ownerId, String taskId, long goalRevision, String ref, int maxBytes) {
    if (ownerId == null
        || taskId == null
        || goalRevision <= 0
        || ref == null
        || ref.isBlank()
        || maxBytes <= 0) {
      return Optional.empty();
    }
    // 1. 按可信账号、任务与目标修订查询记录并校验有效期。
    Optional<StoredExecutionResult> found = store.findOwned(ownerId, taskId, goalRevision, ref);
    if (found.isEmpty()) {
      return Optional.empty();
    }
    StoredExecutionResult value = found.get();
    if (!isReadableOwned(ownerId, taskId, goalRevision, value)) {
      return Optional.empty();
    }
    // 2. 优先从内联字节安全切片；超长结果按 16KiB 分块逐块校验摘要后拼接至上限。
    byte[] inline = value.inlineBytes();
    if (inline != null) {
      return readInlinePrefix(inline, value, maxBytes);
    }
    return readRemotePrefix(ownerId, value, maxBytes);
  }

  private boolean isReadableOwned(
      String ownerId, String taskId, long goalRevision, StoredExecutionResult value) {
    return Objects.equals(value.ownerId(), ownerId)
        && Objects.equals(value.taskId(), taskId)
        && value.goalRevision() == goalRevision
        && value.expiresAt() != null
        && value.expiresAt().isAfter(clock.instant());
  }

  private static Optional<ExecutionResultContent> readInlinePrefix(
      byte[] inline, StoredExecutionResult value, int maxBytes) {
    if (inline.length != value.byteLength()
        || !ContentDigests.sha256(inline).equals(value.sha256())) {
      return Optional.empty();
    }
    int end = utf8Boundary(inline, Math.min(inline.length, maxBytes));
    String content = new String(inline, 0, end, StandardCharsets.UTF_8);
    return Optional.of(new ExecutionResultContent(content, end < inline.length));
  }

  private Optional<ExecutionResultContent> readRemotePrefix(
      String ownerId, StoredExecutionResult value, int maxBytes) {
    AssetMaintenanceApi api = assets.getIfAvailable();
    if (api == null || value.chunkHashes() == null) {
      return Optional.empty();
    }
    try {
      StringBuilder out = new StringBuilder();
      int offset = 0;
      boolean complete = value.byteLength() == 0;
      while (offset < maxBytes && !complete) {
        int pageLimit = Math.min(16384, maxBytes - offset);
        ExecutionResultPage page = readChunks(api, ownerId, value, offset, pageLimit);
        out.append(page.content());
        if (page.nextOffset() <= offset) {
          break;
        }
        offset = page.nextOffset();
        complete = page.complete();
      }
      return Optional.of(new ExecutionResultContent(out.toString(), !complete));
    } catch (BusinessException | IllegalArgumentException unavailable) {
      return Optional.empty();
    }
  }

  private static int utf8Boundary(byte[] bytes, int limit) {
    int end = Math.min(bytes.length, limit);
    while (end > 0 && end < bytes.length && (bytes[end] & 0xc0) == 0x80) {
      end--;
    }
    return end;
  }

  private static String chunkHashes(byte[] bytes) {
    List<String> hashes = new ArrayList<>();
    for (int start = 0; start < bytes.length; start += 16384) {
      hashes.add(
          ContentDigests.sha256(
              Arrays.copyOfRange(bytes, start, Math.min(bytes.length, start + 16384))));
    }
    return JsonUtils.toJson(hashes);
  }

  private ExecutionResultPage readChunks(
      AssetMaintenanceApi api, String ownerId, StoredExecutionResult value, int offset, int limit) {
    if (offset < 0 || offset > value.byteLength() || limit < 1 || limit > 16384) {
      throw new IllegalArgumentException("Invalid result page");
    }
    if (offset == value.byteLength()) {
      return new ExecutionResultPage("", offset, true, offset);
    }
    List<?> hashes = JsonUtils.fromJson(value.chunkHashes(), List.class);
    int first = offset / 16384;
    int end = Math.min(value.byteLength(), offset + limit);
    int last = Math.min((value.byteLength() - 1) / 16384, end / 16384);
    ByteArrayOutputStream joined = new ByteArrayOutputStream();
    for (int chunk = first; chunk <= last; chunk++) {
      int start = chunk * 16384;
      int size = Math.min(16384, value.byteLength() - start);
      byte[] part = api.readTemporaryRange(ownerId, value.temporaryId(), start, size);
      if (part.length != size
          || chunk >= hashes.size()
          || !ContentDigests.sha256(part).equals(hashes.get(chunk))) {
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

  private void validate(RunLease lease, StoredExecutionResult value) {
    if (!Objects.equals(value.ownerId(), lease.ownerId())
        || !Objects.equals(value.taskId(), lease.taskId())
        || value.goalRevision() != lease.goalRevision()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!value.expiresAt().isAfter(clock.instant())) {
      throw new BusinessException(ErrorCode.AGENT_RESULT_EXPIRED);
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
