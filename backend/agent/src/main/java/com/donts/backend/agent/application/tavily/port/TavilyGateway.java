package com.donts.backend.agent.application.tavily.port;

import com.donts.backend.agent.application.tavily.dto.TavilyRequest;
import com.donts.backend.agent.application.tavily.dto.TavilyResponse;
import java.util.function.BooleanSupplier;

/**
 * 固定Tavily能力端口；每次派发前重新授权，取消传播到真实连接。
 */
public interface TavilyGateway {
  boolean available(String owner, String taskId);

  String credentialVersion(String owner, String taskId);

  TavilyResponse execute(
      String owner,
      String credentialVersion,
      TavilyRequest request,
      Runnable authorize,
      BooleanSupplier active);
}
