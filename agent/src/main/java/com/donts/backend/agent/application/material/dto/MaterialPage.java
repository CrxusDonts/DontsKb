package com.donts.backend.agent.application.material.dto;

/**
 * 按 UTF-16 游标读取的材料正文页。
 *
 * @param material   当前材料的冻结元数据
 * @param offset     本页起点，单位为 UTF-16，不能落入代理对中间
 * @param text       本页正文，最多 12000 个 UTF-16 单位
 * @param nextOffset 下一页起点，单位为 UTF-16，已到末尾时为 null
 */
public record MaterialPage(MaterialView material, int offset, String text, Integer nextOffset) {}
