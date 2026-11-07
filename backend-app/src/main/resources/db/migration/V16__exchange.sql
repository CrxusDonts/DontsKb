CREATE TABLE exchange_import_operations (
 owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 operation_id varchar(36) NOT NULL,
 payload jsonb NOT NULL,
 PRIMARY KEY(owner_id,operation_id),
 CONSTRAINT exchange_operation_payload_object CHECK(jsonb_typeof(payload)='object'),
 CONSTRAINT exchange_operation_state CHECK(payload->>'state' IN ('uploading','failed','completed'))
);
COMMENT ON TABLE exchange_import_operations IS '离线整批导入的操作状态与幂等收据；不保存文件原始字节或凭据';
