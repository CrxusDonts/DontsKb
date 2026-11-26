package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.sandbox.port.SandboxTemplateResolver;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * 接纳前的本地输入资产归属检查；已接纳操作先由TaskStore精确回放。
 */
@Service
@RequiredArgsConstructor
public class SandboxAdmissions implements SandboxTemplateResolver {
  /** 五个上传附件、十个上下文引用和一个修改目标。 */
  private static final int MAX_TASK_FILES = 16;

  /**
   * 附件公开边界。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 真实运行配置。
   */
  private final SandboxAvailability availability;

  public void validate(String owner, ExecutionInputs options) {
    if (options.inputAssetIds().size() > MAX_TASK_FILES) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    AssetApi api = assets.getIfAvailable();
    if (api == null && !options.inputAssetIds().isEmpty()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    List<AssetView> inputs =
        options.inputAssetIds().isEmpty()
            ? List.of()
            : api.listOwned(owner, options.inputAssetIds());
    if (inputs.size() != options.inputAssetIds().size()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (inputs.stream().anyMatch(f -> f.size() > 6291456)
        || inputs.stream().mapToLong(AssetView::size).sum() > 33554432) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
  }

  @Override
  public String template(String owner, String taskId, ExecutionInputs options) {
    String template = availability.taskTemplate(owner, taskId);
    return template == null || template.isBlank() ? null : template;
  }
}
