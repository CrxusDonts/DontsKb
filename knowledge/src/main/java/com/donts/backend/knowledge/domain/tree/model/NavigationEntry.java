package com.donts.backend.knowledge.domain.tree.model;

/**
 * 同一账号文档与可选导航元数据的读取快照；输入列表已按文档创建时间、标识稳定排序。
 *
 * @param id       文档标识
 * @param title    当前文档标题
 * @param parentId 父文档标识，null 表示根
 * @param position 已保存的同级位置；null 表示尚未组织的新文档
 */
public record NavigationEntry(String id, String title, String parentId, Integer position) {}
