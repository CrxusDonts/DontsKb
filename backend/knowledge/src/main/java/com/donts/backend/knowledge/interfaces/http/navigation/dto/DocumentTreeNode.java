package com.donts.backend.knowledge.interfaces.http.navigation.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 页面树平铺节点，根节点的 parentId 固定显式返回 null。
 *
 * @param id       文档标识
 * @param title    当前文档标题
 * @param parentId 父文档标识，null 表示根
 * @param position 规范化后的同级零基位置
 */
public record DocumentTreeNode(
    String id,
    String title,
    @JsonInclude(JsonInclude.Include.ALWAYS) String parentId,
    int position) {}
