package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;

/**
 * 有界运行事实落专用临时区域，永不包含框架连接凭据或宣称业务已发布。
 */
@Service
@RequiredArgsConstructor
public class SandboxRunArchives {
  /**
   * 七天临时对象而非正式资产。
   */
  private final ObjectProvider<AssetMaintenanceApi> assets;

  /**
   * 已收到的真实退出结果或unknown。
   */
  private final SandboxCommandStore commands;

  public void save(ExecutionLease lease, String sandboxRun) {
    AssetMaintenanceApi api = assets.getIfAvailable();
    if (api == null) {
      return;
    }
    List<SandboxCommand> bounded =
        commands.run(lease.ownerId(), sandboxRun).stream()
            .map(
                c ->
                    c.toBuilder()
                        .stdout(excerpt(c.stdout()))
                        .stderr(excerpt(c.stderr()))
                        .truncated(c.truncated() || longer(c.stdout()) || longer(c.stderr()))
                        .build())
            .toList();
    Map<String, Object> record =
        Map.of(
            "taskId",
            lease.taskId(),
            "runId",
            lease.runId(),
            "goalRevision",
            lease.goalRevision(),
            "commands",
            bounded,
            "limitations",
            "执行事实快照；输出每通道最多4096字符。S3上传不是作品发布或任务完成。临时字节七天过期，PG保留权威审计。");
    byte[] bytes = JsonUtils.toCanonicalJson(record).getBytes(StandardCharsets.UTF_8);
    TaskFilePlacement placement =
        new TaskFilePlacement(
            lease.conversationId(),
            lease.taskId(),
            TaskFileArea.RUNS,
            lease.runId(),
            "execution.json");
    api.putTemporary(
        lease.ownerId(),
        lease.runId(),
        placement,
        "execution.json",
        MediaType.APPLICATION_JSON_VALUE,
        bytes);
  }

  private boolean longer(String value) {
    return value != null && value.length() > 4096;
  }

  private String excerpt(String value) {
    if (value == null) {
      return "";
    }
    int end = Math.min(4096, value.length());
    if (end < value.length() && Character.isLowSurrogate(value.charAt(end))) {
      end--;
    }
    return value.substring(0, end);
  }
}
