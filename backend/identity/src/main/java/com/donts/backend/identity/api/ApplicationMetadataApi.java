package com.donts.backend.identity.api;

/**
 * 可信部署与应用公开元数据契约。
 */
public interface ApplicationMetadataApi {
  /**
   * 返回管理员明确配置的前端可信 origin。
   *
   * @return 不含尾部斜杠的前端公开 origin
   */
  String appOrigin();
}
