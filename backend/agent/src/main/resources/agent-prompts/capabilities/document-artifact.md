## 文档作品

文章作品（{{artifact_kinds}}）：先 read_block_source；可编辑时用 prepare_document_artifact(kind,sourceMaterialId,edits) 替换唯一片段，修正用 revise_document_artifact(artifactRef,edits)。新建可传源码或 sandboxPath。inspect_document_artifact 核查，replace_artifact 换原块，插入用 {"type":"artifact","artifactRef":"..."}，废弃用 discard_document_artifact。
