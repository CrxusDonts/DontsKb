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
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
public class McpConnectionController {
  /**
   * 个人连接、部署允许目录及工具授权的应用边界。
   */
  private final McpConnectionStore connections;

  /**
   * 在异步调度前捕获的可信设备会话身份。
   */
  private final ExecutionIdentity identity;

  /**
   * 承载有界连接探测的调度器，禁止占用 Servlet 线程等待 MCP。
   */
  private final Scheduler agentBlockingScheduler;

  @GetMapping("/connection-profiles")
  public ApiResponse<List<String>> profiles() {
    identity.capture();
    return ApiResponse.success(connections.profiles());
  }

  @GetMapping("/connections")
  public ApiResponse<List<McpConnectionView>> list() {
    return ApiResponse.success(connections.list(identity.capture().ownerId()));
  }

  @PostMapping("/connections")
  public ApiResponse<McpConnectionView> create(@RequestBody McpCreateRequest request) {
    return ApiResponse.success(
        connections.create(
            identity.capture(),
            request.operationId(),
            request.name(),
            request.profile(),
            request.credential()));
  }

  @PostMapping("/connections/{id}/probe")
  public CompletableFuture<ApiResponse<McpConnectionView>> probe(@PathVariable String id) {
    // 先捕获可信会话，再将有界网络探测调度到后台；异步代码不回读请求上下文。
    SessionReference session = identity.capture();
    return Mono.fromCallable(() -> ApiResponse.success(connections.probe(session, id)))
        .subscribeOn(agentBlockingScheduler)
        .toFuture();
  }

  @DeleteMapping("/connections/{id}")
  public ApiResponse<Void> revoke(@PathVariable String id) {
    connections.revoke(identity.capture(), id);
    return ApiResponse.success(null);
  }

  @GetMapping("/connections/{id}/grants")
  public ApiResponse<List<McpGrantView>> grants(@PathVariable String id) {
    return ApiResponse.success(connections.grants(identity.capture(), id));
  }

  @PutMapping("/connections/{id}/grants")
  public ApiResponse<McpGrantView> grant(
      @PathVariable String id, @RequestBody McpGrantRequest request) {
    return ApiResponse.success(
        connections.grant(
            identity.capture(), id, request.operationId(), request.tool(), request.seconds()));
  }

  @DeleteMapping("/connection-grants/{id}")
  public ApiResponse<Void> revokeGrant(@PathVariable String id) {
    connections.revokeGrant(identity.capture(), id);
    return ApiResponse.success(null);
  }
}
