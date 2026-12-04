package com.donts.backend.agent.domain.task.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * Agent 工具在执行时间线与界面展示中的稳定语义分类。
 */
@Getter
@RequiredArgsConstructor
public enum ToolCategory {
  /** 读取文档、材料、文件或结果。 */
  READ("read", "读取"),

  /** 创建、编辑、保存或发布内容与文件。 */
  WRITE("write", "写入"),

  /** 知识库、工作区、引用或互联网检索。 */
  SEARCH("search", "检索"),

  /** 远端沙箱命令行或代码执行。 */
  TERMINAL("terminal", "终端执行"),

  /** 分派并行子任务。 */
  DELEGATION("delegation", "子任务委派"),

  /** 个人长期偏好记忆与跨会话经历回查。 */
  MEMORY("memory", "个人记忆"),

  /** 会话定时计划管理。 */
  SCHEDULE("schedule", "定时计划"),

  /** 上下文摘要压缩。 */
  COMPACTION("compaction", "上下文压缩"),

  /** 外部 MCP 连接查询、操作提案与授权。 */
  MCP("mcp", "外部服务连接"),

  /** 其他交互、计划与技能加载操作。 */
  OTHER("other", "其他");

  /** 对外协议传输使用的稳定小写分类编码。 */
  private final String code;

  /** 分类的中文语义说明。 */
  private final String desc;
}
