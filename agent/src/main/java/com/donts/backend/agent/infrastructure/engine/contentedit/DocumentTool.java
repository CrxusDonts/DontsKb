package com.donts.backend.agent.infrastructure.engine.contentedit;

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
   * 按需发现真实内容规则。
   */
  CAPABILITIES(
      "get_document_capabilities",
      "取得原生内容版本、节点/marks、语义操作与输入限制。可选family=summary/all/text/list/table/layout/media；按族查询实际属性和有效示例。图源能力以当前装配状态为准。"),
  /**
   * 从真实当前文档读取修订和块。
   */
  READ(
      "read_document_blocks",
      "读取本人文章的outline或精确native子树，返回真实revision/blockId。outline可用cursor续读；native不能截断，超限需选择子块。"),
  /**
   * 生成新建候选，不请求批准。
   */
  CREATE(
      "prepare_document_create",
      "准备新建候选，不保存文章、不请求批准。title最多200码点；format=markdown时body为真实Markdown字符串，format=native时body是原生doc对象。新块ID可省略，服务器稳定生成。作品使用{type:artifact,artifactId}引用当前任务READY版本，不填写源/预览资源身份。错误返回needs_correction及path/expected，请保持目标修正原candidateId并带expectedVersion；不要重发相同错误。"),
  /**
   * 生成修改候选，不请求批准。
   */
  EDIT(
      "prepare_document_edit",
      "准备修改候选，不保存文章、不请求批准。先读取真实baseRevision/blockId。operations为结构化原生操作数组：insert_blocks(nodes或markdown)、replace_text、set_content、set_attributes、replace_block、move_blocks、delete_blocks；还支持format_text、convert_block、wrap_blocks、unwrap_block、edit_list、edit_columns、edit_table。先按族get_document_capabilities获取字段/动作，表格索引从0开始，合并保留原生子树，减列需完整去向。整图替换使用replace_artifact(blockId,artifactId)，自动保留原排版。判别字段type。只改标题可用空数组。错误按诊断修正同一candidateId和expectedVersion。"),
  /**
   * 检查实际候选，不相信模型自述。
   */
  INSPECT(
      "inspect_document_candidate",
      "读取已有候选当前版本的真实summary或native内容、错误和状态；核对用户要求后再请求批准。大native内容明确拒绝截断。"),
  /**
   * 唯一文章正式批准入口。
   */
  REQUEST(
      "request_document_approval",
      "只请求批准当前READY候选的candidateId、candidateVersion与digest。不能携带新正文。调用会暂停给用户确认；只有恢复后收到正式回执才可声称已保存，不能反复请求用户拒绝的候选。");

  /**
   * 稳定工具名称。
   */
  private final String code;

  /**
   * 向模型提供的具体职责与调用约束。
   */
  private final String desc;

  /**
   * 固定文档候选集；已实现作品工具由ArtifactTool单独装配。
   */
  public static final Set<String> NAMES =
      Arrays.stream(values()).map(DocumentTool::getCode).collect(Collectors.toUnmodifiableSet());
}
