package com.donts.backend.capture.api;

import java.util.List;
import lombok.Builder;

/**
 * 个人 Agent 专用公共边界；只允许新建无链接、无附件的未发布文字条目，以及读取归属活动卡片。
 */
public interface CaptureAgentApi {
  /**
   * 校验 Agent 准备创建的纯文字收集条目。
   *
   * @param title 可选标题，允许为空
   * @param text  必填正文内容，禁止为空白或纯 URL
   * @return 校验后的纯文字条目
   */
  Note validateNote(String title, String text);

  /**
   * 幂等新建一条纯文字收集卡片。
   *
   * @param owner       可信账号标识
   * @param operationId 客户端/提案操作标识
   * @param note        待保存的文字条目
   * @return 卡片只读快照
   */
  Snapshot createNote(String owner, String operationId, Note note);

  /**
   * 读取归属且未进入回收站的收集卡片富上下文快照。
   *
   * @param owner 可信账号标识
   * @param id    卡片标识
   * @return 卡片只读快照
   */
  Snapshot read(String owner, String id);

  /**
   * Agent 新建收集文字条目输入。
   *
   * @param title 可选标题
   * @param text  原始正文
   */
  record Note(String title, String text) {}

  /**
   * 向 Agent 暴露的收集卡片只读快照，包含可选富上下文投影。
   *
   * @param id               卡片标识
   * @param title            显示标题
   * @param text             原始文字
   * @param note             兼容旧读取方的追记汇总文本，无追记时为 null
   * @param revision         当前卡片修订
   * @param kind             卡片类型（note/link/quote/image）
   * @param sourceUrl        可选来源 URL
   * @param summary          AI 摘要，未生成时为 null
   * @param imageCaption     AI 图片说明，未生成时为 null
   * @param readableMarkdown 提取后的网页主文 Markdown，无快照时为 null
   * @param tags             卡片当前标签名称列表
   * @param entries          卡片按时间升序排列的追记正文列表
   */
  @Builder
  record Snapshot(
      String id,
      String title,
      String text,
      String note,
      long revision,
      String kind,
      String sourceUrl,
      String summary,
      String imageCaption,
      String readableMarkdown,
      List<String> tags,
      List<String> entries) {
    public Snapshot {
      tags = tags == null ? List.of() : List.copyOf(tags);
      entries = entries == null ? List.of() : List.copyOf(entries);
    }

    public Snapshot(String id, String title, String text, String note, long revision) {
      this(id, title, text, note, revision, null, null, null, null, null, List.of(), List.of());
    }

    public Snapshot(
        String id,
        String title,
        String text,
        String note,
        long revision,
        String kind,
        String sourceUrl) {
      this(
          id, title, text, note, revision, kind, sourceUrl, null, null, null, List.of(), List.of());
    }
  }
}
