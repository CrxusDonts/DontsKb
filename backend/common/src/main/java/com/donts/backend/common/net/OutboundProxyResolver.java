package com.donts.backend.common.net;

import java.util.Optional;

/**
 * 按账号解析当前已启用的出站代理配置（纯 JDK 契约，供各业务模块低耦合复用）。
 */
@FunctionalInterface
public interface OutboundProxyResolver {
  /**
   * 查询指定账号当前启用的出站代理；未配置或未启用时返回 {@link Optional#empty()}。
   *
   * @param ownerId 可信账号标识
   * @return 规范化且已解密的代理配置
   */
  Optional<OutboundProxyConfig> resolve(String ownerId);
}
