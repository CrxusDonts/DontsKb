package com.donts.backend.agent.interfaces.http.mcp;

import com.donts.backend.agent.application.mcp.dto.McpConnectionView;
import com.donts.backend.agent.application.mcp.dto.McpGrantView;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.interfaces.http.mcp.dto.McpCreateRequest;
import com.donts.backend.agent.interfaces.http.mcp.dto.McpGrantRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
public class McpConnectionController {
  /**
   * 管理个人 MCP 连接、部署提供的服务配置和工具授权。
   */
  private final McpConnectionStore connections;

  /**
   * 在异步调度前捕获的可信设备会话身份。
   */
  private final ExecutionIdentity identity;

  /**
   * 调度有并发上限的连接探测，避免占用 Servlet 线程等待 MCP。
   */
  private final Scheduler agentBlockingScheduler;

  @GetMapping("/connection-profiles")
  public ApiResponse<List<String>> profiles() {
    identity.capture();
    List<String> profiles = connections.profiles();
    return ApiResponse.success(profiles);
  }

  @GetMapping("/connections")
  public ApiResponse<List<McpConnectionView>> list() {
    SessionReference session = identity.capture();
    List<McpConnectionView> connectionViews = connections.list(session.ownerId());
    return ApiResponse.success(connectionViews);
  }

  @PostMapping("/connections")
  public ApiResponse<McpConnectionView> create(@RequestBody McpCreateRequest request) {
    SessionReference session = identity.capture();
    McpConnectionView connection =
        connections.create(
            session,
            request.operationId(),
            request.name(),
            request.profile(),
            request.credential());
    return ApiResponse.success(connection);
  }

  @PostMapping("/connections/{id}/probe")
  public CompletableFuture<ApiResponse<McpConnectionView>> probe(@PathVariable String id) {
    // 先捕获可信会话，再将有界网络探测调度到后台；异步代码不回读请求上下文。
    SessionReference session = identity.capture();
    return Mono.fromCallable(
            () -> {
              McpConnectionView connection = connections.probe(session, id);
              return ApiResponse.success(connection);
            })
        .subscribeOn(agentBlockingScheduler)
        .toFuture();
  }

  @DeleteMapping("/connections/{id}")
  public ApiResponse<Void> revoke(@PathVariable String id) {
    SessionReference session = identity.capture();
    connections.revoke(session, id);
    return ApiResponse.success(null);
  }

  @GetMapping("/connections/{id}/grants")
  public ApiResponse<List<McpGrantView>> grants(@PathVariable String id) {
    SessionReference session = identity.capture();
    List<McpGrantView> connectionGrants = connections.grants(session, id);
    return ApiResponse.success(connectionGrants);
  }

  @PutMapping("/connections/{id}/grants")
  public ApiResponse<McpGrantView> grant(
      @PathVariable String id, @RequestBody McpGrantRequest request) {
    SessionReference session = identity.capture();
    McpGrantView grant =
        connections.grant(session, id, request.operationId(), request.tool(), request.seconds());
    return ApiResponse.success(grant);
  }

  @DeleteMapping("/connection-grants/{id}")
  public ApiResponse<Void> revokeGrant(@PathVariable String id) {
    SessionReference session = identity.capture();
    connections.revokeGrant(session, id);
    return ApiResponse.success(null);
  }
}
