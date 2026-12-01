package com.donts.backend.agent.interfaces.http.mcp;

import com.donts.backend.agent.application.mcp.McpBusinessAccess;
import com.donts.backend.agent.application.mcp.dto.McpBusinessGrantView;
import com.donts.backend.agent.application.mcp.dto.McpConnectionOptions;
import com.donts.backend.agent.application.mcp.dto.McpConnectionView;
import com.donts.backend.agent.application.mcp.dto.McpOAuthStart;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.mcp.port.McpOAuth;
import com.donts.backend.agent.interfaces.http.mcp.dto.McpCreateRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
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

  /** Explicit resource grants, scoped by account. */
  private final McpBusinessAccess businessAccess;

  /** OAuth authorization code flow. */
  private final McpOAuth oauth;

  @GetMapping("/connection-options")
  public ApiResponse<List<McpConnectionOptions>> options() {
    identity.capture();
    return ApiResponse.success(connections.options());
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
            request.endpoint(),
            request.authMode(),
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

  @PostMapping("/connections/{id}/oauth/start")
  public CompletableFuture<ApiResponse<McpOAuthStart>> oauthStart(@PathVariable String id) {
    SessionReference session = identity.capture();
    return Mono.fromCallable(() -> ApiResponse.success(oauth.start(session, id)))
        .subscribeOn(agentBlockingScheduler)
        .toFuture();
  }

  @GetMapping("/mcp/oauth/callback")
  public void oauthCallback(
      @RequestParam(required = false) String state,
      @RequestParam(required = false) String code,
      @RequestParam(required = false) String iss,
      @RequestParam(required = false) String error,
      HttpServletResponse response)
      throws IOException {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    response.setContentType("text/html;charset=UTF-8");
    String message;
    try {
      oauth.callback(state, code, iss, error);
      message = "授权完成。可以关闭此窗口并返回应用。";
    } catch (BusinessException failure) {
      message = "授权未完成。可以关闭此窗口并返回应用后重试。";
      response.setStatus(HttpServletResponse.SC_BAD_REQUEST);
    }
    response
        .getWriter()
        .write(
            "<!doctype html><html lang=zh><meta charset=utf-8><title>连接授权</title><p>"
                + message
                + "</p></html>");
  }

  @GetMapping("/connections/{id}/grants")
  public ApiResponse<List<McpBusinessGrantView>> grants(@PathVariable String id) {
    return ApiResponse.success(businessAccess.grants(identity.capture(), id));
  }

  @DeleteMapping("/connection-grants/{id}")
  public ApiResponse<Void> revokeGrant(@PathVariable String id) {
    businessAccess.revoke(identity.capture(), id);
    return ApiResponse.success(null);
  }
}
