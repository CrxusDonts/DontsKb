package com.donts.backend.agent.infrastructure.persistence.mcp;

import com.donts.backend.agent.application.mcp.dto.McpBusinessGrantView;
import com.donts.backend.agent.application.mcp.port.McpBusinessAccessStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisMcpBusinessAccessStore implements McpBusinessAccessStore {
  /** 账号授权、当前任务范围和原提案围栏的查询入口。 */
  private final McpBusinessAccessMapper mapper;

  @Override
  public void freeze(String owner, String task) {
    mapper.attach(owner, task, null);
  }

  @Override
  public boolean sameFence(String owner, String proposal) {
    return mapper.sameFence(owner, proposal);
  }

  @Override
  public McpBusinessGrantView grant(
      String owner, String connection, String resource, String catalogHash, List<String> tools) {
    return mapper.grant(
        UUID.randomUUID().toString(),
        owner,
        connection,
        resource,
        catalogHash,
        JsonUtils.toJson(tools));
  }

  @Override
  public void attach(String owner, String task, String grant) {
    if (mapper.attach(owner, task, grant) == 0) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  public List<McpBusinessGrantView> grants(String owner, String connection) {
    return mapper.grants(owner, connection);
  }

  @Override
  public boolean revoke(String owner, String grant) {
    return mapper.lockGrantConnection(owner, grant) != null && mapper.revoke(owner, grant) == 1;
  }

  @Override
  public String connectionProfile(String owner, String connection) {
    return mapper.connectionProfile(owner, connection);
  }

  @Override
  public boolean allowed(
      String owner, String task, String connection, String tool, String resource) {
    return mapper.allowed(owner, task, connection, tool, resource);
  }
}
