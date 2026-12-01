package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.domain.task.model.AgentToolNames;
import java.util.*;
import java.util.stream.Collectors;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 文档工具固定目录；只有最后一步请求正式批准。
 */
@Getter
@RequiredArgsConstructor
public enum DocumentTool {
  /**
   * 查询正文支持的结构和规则。
   */
  CAPABILITIES(
      AgentToolNames.GET_DOCUMENT_CAPABILITIES,
      "取得原生内容版本、节点/marks、语义操作与输入限制。可选family=summary/all/text/list/table/layout/media；按族查询实际属性和有效示例。图源能力以当前装配状态为准。"),
  /**
   * 读取当前文档的修订和块。
   */
  READ(
      AgentToolNames.READ_DOCUMENT_BLOCKS,
      "读取本人文章的outline或精确native子树，返回真实revision/blockId。outline可用cursor续读；native不能截断，超限需选择子块。"),
  /**
   * 生成新建候选，不请求批准。
   */
  CREATE(
      AgentToolNames.PREPARE_DOCUMENT_CREATE,
      "准备新建候选，不保存文章、不请求批准。title最多200码点；format=markdown时body为真实Markdown字符串，format=native时body是原生doc对象。新块ID可省略，服务器稳定生成。作品使用{type:artifact,artifactId}引用当前任务READY版本，不填写源/预览资源身份。错误返回needs_correction及path/expected，请保持目标修正原candidateId并带expectedVersion；不要重发相同错误。"),
  /**
   * 生成修改候选，不请求批准。
   */
  EDIT(
      AgentToolNames.PREPARE_DOCUMENT_EDIT,
      "准备修改候选，不保存文章、不请求批准。先读取真实baseRevision/blockId。operations为结构化原生操作数组：insert_blocks(nodes或markdown)、replace_text、set_content、set_attributes、replace_block、move_blocks、delete_blocks；还支持format_text、convert_block、wrap_blocks、unwrap_block、edit_list、edit_columns、edit_table。先按族get_document_capabilities获取字段/动作，表格索引从0开始，合并保留原生子树，减列需完整去向。整图替换使用replace_artifact(blockId,artifactId)，自动保留原排版。判别字段type。只改标题可用空数组。错误按诊断修正同一candidateId和expectedVersion。"),
  /**
   * 读取已保存的候选，供模型检查。
   */
  INSPECT(
      AgentToolNames.INSPECT_DOCUMENT_CANDIDATE,
      "读取已有候选当前版本的真实summary或native内容、错误和状态；核对用户要求后再请求批准。大native内容明确拒绝截断。"),
  /**
   * 唯一文章正式批准入口。
   */
  REQUEST(
      AgentToolNames.APPLY_DOCUMENT_CANDIDATE,
      "执行指定的READY候选；执行前暂停供用户审阅确认，恢复后 status=applied 和正式回执表示已保存。不能重复派发或反复请求已拒绝的候选。");

  /**
   * 文档工具目录；作品工具由 ArtifactTool 单独装配。
   */
  public static final Set<String> NAMES =
      Arrays.stream(values()).map(DocumentTool::getCode).collect(Collectors.toUnmodifiableSet());

  /**
   * 稳定工具名称。
   */
  private final String code;

  /**
   * 向模型提供的具体职责与调用约束。
   */
  private final String desc;
}
