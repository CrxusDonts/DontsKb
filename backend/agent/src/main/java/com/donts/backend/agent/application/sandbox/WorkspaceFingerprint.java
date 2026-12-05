package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceFile;
import com.donts.backend.common.digest.DigestUtils;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** 从已验证的工作区路径及原始内容计算与归档时间无关的稳定摘要。 */
public final class WorkspaceFingerprint {
  private WorkspaceFingerprint() {}

  /** 输入须由工作区归档验证器校验；重名及非规范化路径拒绝。 */
  public static String of(List<WorkspaceFile> files) {
    MessageDigest digest = DigestUtils.newSha256();
    Set<String> seen = new HashSet<>();
    for (WorkspaceFile file :
        files.stream().sorted(Comparator.comparing(WorkspaceFile::relativePath)).toList()) {
      String path = file.relativePath();
      if (!Normalizer.isNormalized(path, Normalizer.Form.NFC) || !seen.add(path)) {
        throw new IllegalArgumentException("Invalid workspace path");
      }
      byte[] name = path.getBytes(StandardCharsets.UTF_8);
      byte[] content = file.bytes();
      digest.update(ByteBuffer.allocate(4).putInt(name.length).array());
      digest.update(name);
      digest.update(ByteBuffer.allocate(8).putLong(content.length).array());
      digest.update(DigestUtils.newSha256().digest(content));
    }
    return DigestUtils.hex(digest);
  }
}
