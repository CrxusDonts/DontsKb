package com.donts.backend.knowledge.domain.tree.model;

/**
 * 已规范化的页面树节点，不包含正文或正文修订。
 *
 * @param id       文档标识
 * @param title    当前文档标题
 * @param parentId 父文档标识，null 表示根
 * @param position 从零开始且同级连续的位置
 */
public record NavigationNode(String id, String title, String parentId, int position) {}
