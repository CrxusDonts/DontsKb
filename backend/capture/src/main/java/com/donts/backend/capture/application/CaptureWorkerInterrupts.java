package com.donts.backend.capture.application;

import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureValidation;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.channels.ClosedByInterruptException;
import java.util.function.Consumer;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 收集后台任务与按需刷新编排共享的归属校验、中断识别及中断恢复释放模板。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class CaptureWorkerInterrupts {
  /**
   * 校验参数并锁定账号，再加载归属于该账号的卡片。
   *
   * @param captures 卡片仓储
   * @param ownerId 可信账号标识
   * @param captureId 待校验卡片标识
   * @return 归属于该账号的卡片聚合
   */
  public static Capture lockAndRequireOwned(
      CaptureRepository captures, String ownerId, String captureId) {
    String id = CaptureValidation.id(captureId);
    if (!captures.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return captures
        .findOwned(ownerId, id)
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  /**
   * 判断当前线程是否已中断，或异常原因链中包含中断异常。
   *
   * @param error 待检查异常
   * @return 若由线程或通道中断引起返回 {@code true}
   */
  public static boolean isInterrupted(Throwable error) {
    if (Thread.currentThread().isInterrupted()) {
      return true;
    }
    Throwable cursor = error;
    while (cursor != null) {
      if (cursor instanceof InterruptedException || cursor instanceof ClosedByInterruptException) {
        return true;
      }
      cursor = cursor.getCause();
    }
    return false;
  }

  /**
   * 在临时清除中断标记的窗口内执行租约释放或补偿清理，结束后原样恢复线程中断状态。
   *
   * @param action 清理动作
   * @param onFailure 清理异常回调
   */
  public static void runUninterrupted(Runnable action, Consumer<RuntimeException> onFailure) {
    boolean wasInterrupted = Thread.interrupted();
    try {
      action.run();
    } catch (RuntimeException failure) {
      onFailure.accept(failure);
    } finally {
      if (wasInterrupted) {
        Thread.currentThread().interrupt();
      }
    }
  }
}
