package com.donts.backend.agent.application.mcp;

import com.donts.backend.agent.application.mcp.dto.McpBusinessGrantView;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.application.mcp.port.McpBusinessAccessStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.domain.mcp.service.McpBusinessResource;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class McpBusinessAccess {
  /** 可信会话状态与撤销检查。 */
  private final ExecutionIdentity identity;

  /** 权威连接目录，授权事务内锁定当前版本。 */
  private final McpConnectionStore connections;

  /** 账号级授权及任务目标修订冻结范围。 */
  private final McpBusinessAccessStore business;

  /** 在已锁定等待提案的事务里授予账号范围并仅扩张被批准的任务。 */
  McpBusinessGrantView authorize(
      SessionReference session, String task, String service, String connectionId, String resource) {
    McpConnectionData connection = connections.businessConnection(session.ownerId(), connectionId);
    requireActive(session);
    if (McpBusinessResource.GITHUB.equals(service)
        && !McpBusinessResource.GITHUB.equals(connection.profile())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String scope = McpBusinessResource.normalize(connection.profile(), resource);
    List<String> tools =
        Arrays.stream(JsonUtils.fromJson(connection.catalog(), McpToolView[].class))
            .filter(
                tool ->
                    McpToolRisk.findByCode(tool.risk())
                        .filter(risk -> risk != McpToolRisk.DENIED)
                        .isPresent())
            .filter(
                tool ->
                    McpBusinessResource.exposes(
                        connection.profile(), tool.name(), tool.inputSchema()))
            .map(McpToolView::name)
            .distinct()
            .toList();
    if (tools.isEmpty()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    String catalogHash = ContentDigests.sha256(connection.catalog());
    McpBusinessGrantView grant =
        business.grant(session.ownerId(), connection.id(), scope, catalogHash, tools);
    business.attach(session.ownerId(), task, grant.id());
    return grant;
  }

  public List<McpBusinessGrantView> grants(SessionReference session, String connection) {
    requireActive(session);
    if (business.connectionProfile(session.ownerId(), connection) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return business.grants(session.ownerId(), connection);
  }

  @Transactional
  public void revoke(SessionReference session, String grant) {
    requireActive(session);
    if (!business.revoke(session.ownerId(), grant)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  public void requireAllowed(
      String owner, String task, String connection, String tool, Map<String, Object> args) {
    String profile = business.connectionProfile(owner, connection);
    if (profile == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String resource = McpBusinessResource.fromArguments(profile, tool, args);
    if (!business.allowed(owner, task, connection, tool, resource)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private void requireActive(SessionReference session) {
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }
}
