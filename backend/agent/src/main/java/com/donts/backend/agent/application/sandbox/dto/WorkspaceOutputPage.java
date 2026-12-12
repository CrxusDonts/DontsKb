package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Builder;

/**
 * 按 OutputRef 校验归属与摘要后的工作区产物分页读取结果，供 open_reference 统一返回。
 *
 * @param output 产物权威元数据视图，用户上传的输入文件没有产物标识
 * @param content 文本产物的当前分页内容；二进制文件时为空字符串
 * @param offset 本次分页起始字符偏移
 * @param nextOffset 下一页起始字符偏移
 * @param hasMore 是否仍有未读后续字符
 * @param binary 是否为非文本二进制产物
 * @param image 有界图片内容，仅供模型适配器读取
 * @param diagnostic 脱敏诊断说明（如二进制提示或摘要提示），正常读取时可为空
 */
@Builder(toBuilder = true)
public record WorkspaceOutputPage(
    WorkspaceOutputView output,
    String content,
    int offset,
    int nextOffset,
    boolean hasMore,
    boolean binary,
    String diagnostic,
    @JsonIgnore OutputImage image) {}
