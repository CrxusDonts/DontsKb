import { defineFilePond } from 'filepond';
import { locale } from 'filepond/locales/zh-cn.js';

// FilePond handles file input and local drag-and-drop. Clipboard events are scoped to the cover field.
defineFilePond({
  locale: { ...locale, descriptionBrowseDrop: '拖入图片，或[选择文件]', descriptionBrowse: '[选择文件]' },
});
