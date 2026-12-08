package com.donts.backend.knowledge.api.dto;

/**
 * 已规范化的知识库页面树节点。
 *
 * @param id       文档标识
 * @param title    当前文档标题
 * @param parentId 父文档标识，null 表示根节点
 * @param position 从 0 开始且同级连续的位置
 */
public record TreeNodeView(String id, String title, String parentId, int position) {}
