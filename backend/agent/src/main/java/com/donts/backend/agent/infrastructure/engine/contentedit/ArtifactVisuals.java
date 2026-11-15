package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactReport;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.message.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/** 从已归属的作品附件读取有界图片，交给模型而不是暴露签名URL。 */
@Component
@RequiredArgsConstructor
public class ArtifactVisuals {
  /** 私有附件读取边界。 */
  private final ObjectProvider<AssetApi> assets;

  /** 读取前后复核当前租约。 */
  private final TaskFence tasks;

  /** 每次最多四页、总计8MiB；先查元数据再取字节。 */
  private static final long MAX_BYTES = 8L * 1024 * 1024;

  /** PNG文件签名。 */
  private static final byte[] PNG = {(byte) 137, 80, 78, 71, 13, 10, 26, 10};

  public List<ContentBlock> images(ExecutionLease lease, ArtifactReport report, int page) {
    if (report.pages().isEmpty()) {
      return List.of();
    }
    if (page < 1 || page > report.pages().size()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    int end = Math.min(report.pages().size(), page - 1 + 4);
    long total = 0;
    List<ContentBlock> result = new ArrayList<>();
    for (int index = page - 1; index < end; index++) {
      tasks.fenced(lease, () -> true);
      com.donts.backend.agent.application.content.artifact.dto.ArtifactPage item =
          report.pages().get(index);
      AssetApi.AssetView metadata = api.get(lease.ownerId(), item.assetId());
      if (!"image/png".equals(metadata.contentType())
          || metadata.size() < PNG.length
          || metadata.size() > MAX_BYTES - total) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      AssetApi.AssetDownload download = api.read(lease.ownerId(), item.assetId());
      byte[] bytes = download.bytes();
      if (bytes.length != metadata.size()
          || !Arrays.equals(PNG, Arrays.copyOf(bytes, PNG.length))) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      total += bytes.length;
      TextBlock label = TextBlock.builder().text("第" + (index + 1) + "页：" + item.name()).build();
      result.add(label);
      Base64Source source =
          new Base64Source("image/png", Base64.getEncoder().encodeToString(bytes));
      result.add(new ImageBlock(source));
    }
    tasks.fenced(lease, () -> true);
    TextBlock instruction =
        TextBlock.builder()
            .text(
                "已附实际渲染图第"
                    + page
                    + "–"
                    + end
                    + "页，共"
                    + report.pages().size()
                    + "页。请检查文字可读性、背景、布局和连线；ready只表示渲染成功。"
                    + (end < report.pages().size()
                        ? "继续inspect_document_artifact(view=preview,page=" + (end + 1) + ")查看其余页。"
                        : ""))
            .build();
    result.add(instruction);
    return List.copyOf(result);
  }
}
