package com.donts.backend.asset.application.upload;

import com.donts.backend.asset.domain.model.DirectUpload;
import com.donts.backend.asset.domain.repository.DirectUploads;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import java.time.Clock;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Component
@Slf4j
@EnableScheduling
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class DirectUploadCleanup {
  /**
   * 过期票据的持久化认领与完成清理边界。
   */
  private final DirectUploads uploads;

  /**
   * 只删除已认领票据自己的不可变随机键。
   */
  private final ObjectStorage storage;

  /**
   * 过期判定的可控可信时钟。
   */
  private final Clock clock;

  @Scheduled(fixedDelay = 60000, initialDelay = 60000)
  @Transactional(propagation = Propagation.NOT_SUPPORTED)
  public void cleanExpired() {
    // 1. 数据库短事务认领并标记 deleting，随后释放锁再执行外部删除。
    for (DirectUpload upload : uploads.claimExpired(clock.instant(), 20)) {
      try {
        // 2. 只删除本票据自己的随机键，已完成会话永远不会进入认领集合。
        storage.discardNew(upload.prepared().objectKey());
        uploads.removeDeleting(upload.prepared().id());
      } catch (RuntimeException _) {
        // 3. 不记录对象键、能力或异常内容；保留票据供下次租约重试。
        log.warn("上传票据清理暂未完成，附件标识：{}", upload.prepared().id());
      }
    }
  }
}
