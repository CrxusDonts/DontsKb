package com.donts.backend.asset.application;

import com.donts.backend.asset.api.AssetMaintenanceApi;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 定时触发到期临时对象与超时未发布临时上传票据的回收清理。
 */
@Component
@Slf4j
@EnableScheduling
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class TemporaryAssetCleanup {
  /**
   * 临时对象维护边界，负责事务外清理对象存储与审计状态。
   */
  private final AssetMaintenanceApi maintenance;

  /**
   * 周期性清理到期临时对象与超时未发布上传票据。
   */
  @Scheduled(fixedDelay = 60000, initialDelay = 60000)
  @Transactional(propagation = Propagation.NOT_SUPPORTED)
  public void cleanExpired() {
    try {
      maintenance.expireDue();
    } catch (RuntimeException failure) {
      log.warn("临时对象定时清理暂未完成 ({})", failure.getClass().getSimpleName());
    }
  }
}
