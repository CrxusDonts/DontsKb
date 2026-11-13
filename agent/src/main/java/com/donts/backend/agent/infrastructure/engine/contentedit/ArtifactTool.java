package com.donts.backend.agent.infrastructure.engine.contentedit;

import lombok.*;

/**
 * 固定作品工具，不能请求任意JS、路径或网络URL。
 */
@Getter
@RequiredArgsConstructor
public enum ArtifactTool {
  /**
   * 文章特殊块的真实完整源。
   */
  SOURCE(
      "read_block_source",
      "读取本人真实文章中的Mermaid/draw.io/HTML或文本附件源码；documentId、blockId、expectedRevision必填，按cursor续读，complete=false不得声称完整。"),
  /**
   * 只准备作品不改文章。
   */
  PREPARE(
      "prepare_document_artifact",
      "准备完整mermaid/drawio/html作品。source与本任务sourceMaterialId恰一项；HTML只结构校验且不执行。draw.io只支持新建/整图替换，全部页必须成功。无效源码按issues修正：新call、原artifactId和expectedVersion，初次+2次。READY后通过native {type:'artifact',artifactId,attrs:排版属性}插入正文；修改整图用{type:'replace_artifact',blockId,artifactId}。禁止拼资源身份。准备不是用户批准，不得声称已保存。"),
  /**
   * 核对已保存报告和源码。
   */
  INSPECT(
      "inspect_document_artifact",
      "检查同一任务作品artifactId的当前版本、全部页数和限制。view=source读取完整源的有界分页，按cursor续读；view=summary读校验报告。unknown上传必须核实原调用，不能换ID重建。");

  /**
   * 协议名。
   */
  private final String code;

  /**
   * 模型说明。
   */
  private final String desc;
}
