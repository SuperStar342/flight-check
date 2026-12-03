// 只用于电脑预览，不对外发布网页版。
export const secrets = {
  get: (key: string): Promise<string | null> => Promise.resolve(window.localStorage.getItem(key)),
  set: (key: string, value: string): Promise<void> => Promise.resolve(window.localStorage.setItem(key, value)),
  remove: (key: string): Promise<void> => Promise.resolve(window.localStorage.removeItem(key)),
};
