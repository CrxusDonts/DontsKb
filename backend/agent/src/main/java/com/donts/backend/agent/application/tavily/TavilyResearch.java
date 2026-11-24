package com.donts.backend.agent.application.tavily;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.agent.application.tavily.port.*;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 研究提交意图先落库；网络调用不跨JDBC事务，不根据失联重发付费研究。
 */
@Component
@RequiredArgsConstructor
public class TavilyResearch {
  /**
   * 保存和读取研究状态。
   */
  private final TavilyResearchStore store;

  /**
   * 固定供应商端点及受控HTTP传输。
   */
  private final TavilyGateway gateway;

  /**
   * 校验当前会话、任务状态和租约令牌。
   */
  private final TaskFence tasks;

  public static String fingerprint(TavilyRequest request) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256")
                  .digest(
                      JsonUtils.toCanonicalJson(request.parameters())
                          .getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException error) {
      throw new IllegalStateException(error);
    }
  }

  public TavilyResearchJob start(RunLease lease, TavilyRequest request, BooleanSupplier active) {
    if (!gateway.available(lease.ownerId(), lease.taskId())) {
      throw new TavilyCallException("not_configured", false);
    }
    TavilyResearchJob candidate =
        TavilyResearchJob.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(lease.ownerId())
            .taskId(lease.taskId())
            .goalRevision(lease.goalRevision())
            .inputHash(fingerprint(request))
            .credentialVersion(gateway.credentialVersion(lease.ownerId(), lease.taskId()))
            .state(TavilyResearchState.PREPARED)
            .build();
    TavilyResearchJob job = tasks.fenced(lease, () -> store.reserve(candidate));
    validate(job, request);
    if (!job.id().equals(candidate.id())) {
      return job;
    }
    boolean confirmed = false;
    AtomicBoolean dispatchAuthorized = new AtomicBoolean();
    try {
      TavilyResponse response =
          gateway.execute(
              lease.ownerId(),
              job.credentialVersion(),
              request,
              () -> {
                authorize(lease, active);
                dispatchAuthorized.set(true);
              },
              active);
      // 真实请求ID即使在随后失租/取消时也需留下，不复活原任务。
      store.submitted(job.id(), UUID.fromString(response.requestId()).toString());
      confirmed = true;
      authorize(lease, active);
      return store.find(lease).orElseThrow();
    } catch (TavilyCallException error) {
      if (!confirmed) {
        store.failed(job.id(), error.getReason(), error.isOutcomeUnknown());
      }
      throw error;
    } catch (BusinessException error) {
      if (!confirmed) {
        store.failed(job.id(), "authorization_failed", false);
      }
      throw error;
    } catch (CancellationException error) {
      if (!confirmed) {
        store.failed(
            job.id(),
            dispatchAuthorized.get() ? "cancelled_during_submission" : "cancelled_before_dispatch",
            dispatchAuthorized.get());
      }
      throw error;
    }
  }

  public TavilyResponse result(RunLease lease, String id, BooleanSupplier active) {
    TavilyResearchJob job = bound(lease, id);
    if (job.requestId() == null || job.state() == TavilyResearchState.FAILED) {
      return new TavilyResponse(null, job.state().getCode(), null);
    }
    TavilyRequest request =
        TavilyRequest.parse(
            TavilyOperation.RESULT, Map.of(TavilyRequest.PARAM_RESEARCH_ID, job.requestId()));
    TavilyResponse response =
        gateway.execute(
            lease.ownerId(),
            job.credentialVersion(),
            request,
            () -> authorize(lease, active),
            active);
    if (!job.requestId().equals(response.requestId())) {
      throw new TavilyCallException("request_mismatch", false);
    }
    authorize(lease, active);
    if (TavilyResearchState.FAILED.getCode().equals(response.status())) {
      store.failed(job.id(), "provider_research_failed", false);
    }
    return response;
  }

  public TavilyResearchJob bound(RunLease lease, String id) {
    return tasks.fenced(
        lease,
        () -> {
          TavilyResearchJob job =
              store
                  .find(lease)
                  .filter(value -> value.id().equals(id))
                  .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
          return job;
        });
  }

  public void completed(RunLease lease, String id) {
    tasks.fenced(
        lease,
        () -> {
          TavilyResearchJob job = bound(lease, id);
          store.completed(job.id());
          return true;
        });
  }

  /** 在围栏内读取当前目标修订的研究任务权威记录，供交付评估检查状态。 */
  public Optional<TavilyResearchJob> findForGoal(RunLease lease) {
    return tasks.fenced(lease, () -> store.find(lease));
  }

  public void requireSettled(RunLease lease) {
    tasks.fenced(
        lease,
        () -> {
          store
              .find(lease)
              .filter(job -> job.state() != TavilyResearchState.COMPLETED)
              .ifPresent(
                  job -> {
                    throw new TavilyResearchIncompleteException(job.state());
                  });
          return true;
        });
  }

  private void authorize(RunLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    tasks.fenced(lease, () -> true);
  }

  private void validate(TavilyResearchJob job, TavilyRequest request) {
    if (!job.inputHash().equals(fingerprint(request))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }
}
