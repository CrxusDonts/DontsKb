package com.donts.backend.http.application.dto;

/**
 * 供原生客户端打开博客、预览与其他Web入口的公开地址。
 *
 * @param webOrigin 运维显式配置的Web origin，不能从请求Host推导
 */
public record ApplicationView(String webOrigin) {}
