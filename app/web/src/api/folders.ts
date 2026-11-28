import type { RequestOf, ResponseOf } from '@sakkan/shared';
import { api } from './client';

export type FolderInfo = ResponseOf<'getFolders'>;
export type FolderKind = RequestOf<'pickFolder'>['body']['which'];
export type FolderCheck = ResponseOf<'checkFolder'>;
export const getFolders = () => api('getFolders', {});
export const checkFolder = (which: FolderKind, path: string) => api('checkFolder', { body: { which, path } });
export const pickFolder = (which: FolderKind) => api('pickFolder', { body: { which } });
export const setFolders = (body: RequestOf<'setFolders'>['body']) => api('setFolders', { body });
export const setupFolders = (body: RequestOf<'setupFolders'>['body']) => api('setupFolders', { body });
