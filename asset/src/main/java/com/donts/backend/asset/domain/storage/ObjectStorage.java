package com.donts.backend.asset.domain.storage;

public interface ObjectStorage {
  /**
   * 只创建不存在的新键，禁止覆盖任何已有原始对象。
   */
  void putNew(String objectKey, String contentType, byte[] bytes);

  /**
   * 有界读取预期长度的字节，长度不一致必须失败，不能无限分配内存。
   */
  byte[] read(String objectKey, long expectedSize);

  /** 按对象的预期总长读取有界范围。 */
  default byte[] readRange(String objectKey, long offset, int length, long expectedSize) {
    throw new UnsupportedOperationException("Object range unavailable");
  }

  /**
   * 仅供元数据写入失败时补偿本次已确认新建的对象，不对外提供删除接口。
   */
  void discardNew(String objectKey);

  /** 仅用于已拥有临时对象的删除结果核实；不能把存储故障当不存在。 */
  default boolean exists(String objectKey) {
    throw new UnsupportedOperationException("Object existence unavailable");
  }
}
