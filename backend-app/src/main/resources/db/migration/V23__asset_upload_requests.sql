-- 幂等准备记录在任何S3写入前保存稳定随机键；未知PUT或元数据提交按原操作核实。
CREATE TABLE asset_upload_requests (
 owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 operation_id varchar(36) NOT NULL,
 asset_id varchar(36) NOT NULL UNIQUE,
 prepared jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,operation_id)
);
