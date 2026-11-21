package com.donts.backend.agent.application.serviceconfig.port;

/**
 * 出站代理端点的协议校验与规范化端口。
 */
public interface OutboundProxyEndpointPolicy {
  /**
   * 校验出站代理基础 URL 并剥离末尾斜杠。
   *
   * @param rawEndpoint 用户提交的代理根地址
   * @return 规范化后的合法代理根地址
   */
  String normalizeBaseEndpoint(String rawEndpoint);
}
