package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.sandbox.dto.OutputImage;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Builder;

/**
 * 只读 {@code read_ref} 工具按短句柄或对象标识打开会话工作对象后的结构化结果。
 *
 * @param handle 服务端签发的可解析短句柄（直接按 ID 读取时可为 null）
 * @param ref 解析出的强类型封闭工作引用
 * @param title 对象当前可读标题
 * @param versionLabel 可读版本或修订标签（如 r3、v2），可为空
 * @param status 对象最新状态编码（如 delivered、applied、unavailable），可为空
 * @param sourceUrl 来源公开 URL（外部网页或链接卡片存在时非空，避免跨轮反复打开查找链接）
 * @param content 本页读取到的有界文本内容，不可用或二进制时可为空串
 * @param offset 本次分页读取的起始字符偏移
 * @param nextOffset 下一页起始字符偏移（无更多页时等于本次读尾偏移）
 * @param hasMore 是否仍有未读后续页
 * @param stale 对象相比引用记录版本是否已更新、过期或不可访问
 * @param diagnostic 过期、二进制、删除或建议下一步动作的结构化中文说明，正常时为 null
 * @param image 校验通过的图片内容，供模型适配器附在文本结果后
 */
@Builder(toBuilder = true)
public record OpenReferenceResult(
    String handle,
    WorkRef ref,
    String title,
    String versionLabel,
    String status,
    String sourceUrl,
    String content,
    int offset,
    int nextOffset,
    boolean hasMore,
    boolean stale,
    String diagnostic,
    @JsonIgnore OutputImage image) {}
