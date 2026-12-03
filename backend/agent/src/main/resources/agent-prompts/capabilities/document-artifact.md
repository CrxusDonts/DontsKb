## 文章中的作品

局部修改文本作品先用 read_block_source 取得原件，交给 prepare_document_artifact；每份原件分别准备，同一份可合并多处改动。核对后用 replace_artifact 替换原块，多块可一起送审。新文章的 Markdown 用 ![说明](dontskb-artifact:<ref>) 嵌入就绪作品。
有可读预览就检查实际画面；仅通过结构校验就说明视觉效果尚未核实。
