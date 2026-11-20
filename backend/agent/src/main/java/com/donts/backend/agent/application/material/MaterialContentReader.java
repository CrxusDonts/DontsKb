package com.donts.backend.agent.application.material;

import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * 材料正文的权威加载、完整性校验与 UTF-16 分页协议。
 */
@Service
@RequiredArgsConstructor
public class MaterialContentReader {
  /**
   * 固定内容摘要算法，与材料冻结时记录的摘要一致。
   */
  static final String SHA256 = "SHA-256";

  /**
   * 私有附件读取入口；未接入附件能力时只允许读取内联材料。
   */
  private final ObjectProvider<AssetApi> assets;

  public String content(String owner, MaterialContent material) {
    // 1. 优先读取冻结的内联正文；卸载材料通过可信 owner 校验后读取私有附件。
    String body = material.body();
    if (body == null) {
      AssetApi api = assets.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      body = new String(api.read(owner, material.assetId()).bytes(), StandardCharsets.UTF_8);
    }

    // 2. 无论来源都复核 UTF-8 字节数与摘要，损坏内容不能成为模型证据。
    try {
      byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
      if (bytes.length != material.metadata().byteSize()
          || !HexFormat.of()
              .formatHex(MessageDigest.getInstance(SHA256).digest(bytes))
              .equals(material.metadata().sha256())) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      return body;
    } catch (NoSuchAlgorithmException error) {
      throw new IllegalStateException(error);
    }
  }

  public MaterialPage page(String owner, MaterialContent material, int offset) {
    // 1. 先完整性复核，再校验公开游标；UTF-16 偏移不能落在代理对的后半部分。
    String body = content(owner, material);
    if (offset < 0
        || offset > body.length()
        || (offset < body.length() && Character.isLowSurrogate(body.charAt(offset)))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    // 2. 单页最多 12,000 个 UTF-16 单位，必要时向前收缩，避免切断补充平面字符。
    int end = Math.min(body.length(), offset + 12000);
    if (end < body.length() && Character.isLowSurrogate(body.charAt(end))) {
      end--;
    }
    return new MaterialPage(
        material.metadata(),
        offset,
        body.substring(offset, end),
        end == body.length() ? null : end,
        material.metadata().card());
  }
}
