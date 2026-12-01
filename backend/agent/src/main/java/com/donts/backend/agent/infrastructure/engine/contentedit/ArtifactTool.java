package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.domain.task.model.AgentToolNames;
import lombok.*;

/**
 * 固定作品工具，不能请求任意JS、路径或网络URL。
 */
@Getter
@RequiredArgsConstructor
public enum ArtifactTool {
  /**
   * 读取文章特殊块的完整源码。
   */
  SOURCE(
      AgentToolNames.READ_BLOCK_SOURCE,
      "读取本人真实文章中的Mermaid/draw.io/HTML或文本附件源码；documentId、blockId、expectedRevision必填，按cursor续读，complete=false不得声称完整。"),
  /**
   * 只准备作品不改文章。
   */
  PREPARE(
      AgentToolNames.PREPARE_DOCUMENT_ARTIFACT,
      "准备完整mermaid/drawio/html作品。source与本任务sourceMaterialId恰一项；HTML只结构校验且不执行。draw.io只支持新建/整图替换，全部页必须成功。无效源码按issues修正：新call、原artifactId和expectedVersion，初次+2次。READY后通过native {type:'artifact',artifactId,attrs:排版属性}插入正文；修改整图用{type:'replace_artifact',blockId,artifactId}。禁止拼资源身份。准备不是用户批准，不得声称已保存。"),
  /**
   * 核对已保存报告和源码。
   */
  INSPECT(
      AgentToolNames.INSPECT_DOCUMENT_ARTIFACT,
      "检查同一任务作品artifactId的当前版本、全部页数和限制。view=preview返回真实渲染图片，page为起始页码（从1开始），每次最多4页/8MiB；据图检查文字可读性、背景、留白、布局和连线，发现问题先修正，不能把ready当视觉验收通过。prepare也附实际图片。view=source读取完整源的有界分页，按cursor续读；view=summary只读报告，不代表已看图。unknown上传必须核实原调用，不能换ID重建。");

  /**
   * 协议名。
   */
  private final String code;

  /**
   * 模型说明。
   */
  private final String desc;
}
