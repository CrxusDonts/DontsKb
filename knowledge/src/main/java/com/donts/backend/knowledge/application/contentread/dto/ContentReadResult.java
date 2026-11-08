package com.donts.backend.knowledge.application.contentread.dto;

import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import lombok.Builder;

/**
 * 单个修订的有界文字投影；精确原生内容通过块读取或整篇读取取得。
 *
 * @param documentId    已通过归属校验的文档标识
 * @param revision      当前正文修订号，续读时必须保持不变
 * @param schemaVersion 原生正文协议版本，当前为4
 * @param view          稳定视图编码，text、markdown或outline
 * @param blockId       限定的子树块标识，整篇时显式为null
 * @param text          当前页文字，最多limit个UTF-16单元，不切开代理对
 * @param nextCursor    下一页不透明定位令牌，末页显式为null
 * @param warnings      Markdown无法无损表示原生内容时的告警，其他视图为空集合
 */
@Builder
public record ContentReadResult(
    String documentId,
    long revision,
    int schemaVersion,
    String view,
    @JsonInclude(JsonInclude.Include.ALWAYS) String blockId,
    String text,
    @JsonInclude(JsonInclude.Include.ALWAYS) String nextCursor,
    List<MarkdownWarning> warnings) {
  public ContentReadResult {
    warnings = List.copyOf(warnings);
  }
}
