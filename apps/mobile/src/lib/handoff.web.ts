// 网页预览：在新标签页打开去处。界面测试用 localStorage 模拟：
// dev.handoff.fail = 1 时当作打不开（D16）；打开的链接记在 window.__opened，复制的文字记在 window.__copied。
type Recorder = { __opened?: string[]; __copied?: string[] };

export async function openExternal(url: string): Promise<boolean> {
  const w = window as unknown as Recorder;
  if (window.localStorage.getItem('dev.handoff.fail') === '1') return false;
  (w.__opened ??= []).push(url);
  if (window.localStorage.getItem('dev.handoff.record') === '1') return true; // tests: record without opening a tab
  window.open(url, '_blank', 'noopener');
  return true;
}

export async function copyText(text: string): Promise<boolean> {
  const w = window as unknown as Recorder;
  (w.__copied ??= []).push(text);
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    // The preview may not have clipboard permission; the recorded text is enough there.
  }
  return true;
}
