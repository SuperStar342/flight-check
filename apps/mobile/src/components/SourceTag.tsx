import { Txt } from './Txt';

// 来源一律纯文字名称，不放图标和平台 Logo。
export function SourceTag({ name }: { name: string }) {
  return (
    <Txt variant="caption" color="ink-700" style={{ flexShrink: 0 }}>
      {name}
    </Txt>
  );
}
