package com.donts.backend.knowledge.domain.importexport.model;

import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;

/**
 * DontsKb 离线 v2 清单；原生正文保留完整内容，Markdown 供独立阅读。
 *
 * @param formatVersion 固定2
 * @param documents     所选页面与相对层级
 * @param assets        归档内资源及完整性信息
 */
public record ArchiveManifest(int formatVersion, List<Page> documents, List<Resource> assets) {
  /**
   * @param id            导出来源标识，导入重新生成
   * @param title         原标题
   * @param parentId      仅清单内父标识
   * @param position      同级顺序
   * @param tags          标签名称
   * @param path          可读Markdown路径
   * @param content       完整的版本化正文
   * @param attachmentIds 手工附件关联的来源标识，未提供视为空集合
   */
  public record Page(
      String id,
      String title,
      String parentId,
      int position,
      List<String> tags,
      String path,
      DocumentContent content,
      List<String> attachmentIds) {
    public Page {
      attachmentIds = attachmentIds == null ? List.of() : List.copyOf(attachmentIds);
    }

    public Page(
        String id,
        String title,
        String parentId,
        int position,
        List<String> tags,
        String path,
        DocumentContent content) {
      this(id, title, parentId, position, tags, path, content, List.of());
    }
  }

  /**
   * @param id       来源资源标识，导入重新上传
   * @param filename 原始展示名
   * @param mimeType 原媒体类型
   * @param path     资源相对路径
   * @param size     原始字节数
   * @param sha256   小写摘要
   */
  public record Resource(
      String id, String filename, String mimeType, String path, long size, String sha256) {}
}
