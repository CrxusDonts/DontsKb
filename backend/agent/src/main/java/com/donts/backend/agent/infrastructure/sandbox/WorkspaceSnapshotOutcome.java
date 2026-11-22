package com.donts.backend.agent.infrastructure.sandbox;

/**
 * 条件工作区快照结果：指纹始终返回，仅指纹变化时附带归档字节。
 *
 * @param fingerprint 本次工作区内容指纹（64 位小写十六进制；旧通道回退时可为 null）
 * @param archive 相对已知指纹发生变化时的完整工作区 tar 字节；未变化时为 null
 */
public record WorkspaceSnapshotOutcome(String fingerprint, byte[] archive) {}
