package com.donts.backend.identity.application.device.dto;

import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.IdentityApi.LoginResult;

/**
 * 在数据库事务内先保存轮询窗口，再由HTTP边界返回等待/拒绝错误，避免异常回滚窗口。
 *
 * @param credentials 仅批准且首次兑换成功时存在
 * @param failure     等待、过期、拒绝或已兑换的错误，无错误时为空
 */
public record DevicePollResult(LoginResult credentials, ErrorCode failure) {}
