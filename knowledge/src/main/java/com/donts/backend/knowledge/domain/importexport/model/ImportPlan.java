package com.donts.backend.knowledge.domain.importexport.model;

import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;

/**
 * 已完整校验但尚未上传或创建页面的批次。
 *
 * @param digest    确认必须回传的原始输入SHA256
 * @param documents 新页面内容，标识已预分配
 * @param assets    仅实际引用的本地文件
 * @param warnings  可检查的固定语义告警
 */
public record ImportPlan(
    String digest,
    List<PlannedDocument> documents,
    List<PlannedAsset> assets,
    List<Warning> warnings) {
  public ImportPlan {
    documents = List.copyOf(documents);
    assets = List.copyOf(assets);
    warnings = List.copyOf(warnings);
  }

  /**
   * @param id            新页面UUID
   * @param path          原文件相对路径
   * @param title         展示标题
   * @param parentId      本批父页面，null为根
   * @param position      同批同级0基序号
   * @param tags          标签名称
   * @param content       校验后的原生正文
   * @param attachmentIds 同事务恢复的手工附件临时标识
   */
  public record PlannedDocument(
      String id,
      String path,
      String title,
      String parentId,
      int position,
      List<String> tags,
      DocumentContent content,
      List<String> attachmentIds) {
    public PlannedDocument {
      tags = List.copyOf(tags);
      attachmentIds = attachmentIds == null ? List.of() : List.copyOf(attachmentIds);
    }

    public PlannedDocument(
        String id,
        String path,
        String title,
        String parentId,
        int position,
        List<String> tags,
        DocumentContent content) {
      this(id, path, title, parentId, position, tags, content, List.of());
    }
  }

  /**
   * @param id       预览中使用的新资源UUID，确认后替换为真实上传UUID
   * @param path     本地文件相对路径
   * @param filename 原始展示名
   * @param mimeType 由清单或文件扩展识别的类型
   * @param bytes    原始字节
   */
  public record PlannedAsset(
      String id, String path, String filename, String mimeType, byte[] bytes) {
    public PlannedAsset {
      bytes = bytes.clone();
    }

    @Override
    public byte[] bytes() {
      return bytes.clone();
    }

    @Override
    public String toString() {
      return "PlannedAsset[id=" + id + ", bytes=REDACTED]";
    }
  }

  /**
   * @param path 受影响的上传相对路径
   * @param code 稳定告警编码
   * @param desc 固定中文说明，不含源码片段
   */
  public record Warning(String path, String code, String desc) {}
}
