import { radius, sizes, space, type IconName } from '@flightcheck/design';
import { useState } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '@/theme/theme';
import { textStyle } from '@/theme/typography';
import { Icon } from './Icon';
import { Txt } from './Txt';

export interface FieldProps extends Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'keyboardType'
  | 'autoComplete'
  | 'autoCapitalize'
  | 'autoCorrect'
  | 'autoFocus'
  | 'placeholder'
  | 'maxLength'
  | 'editable'
  | 'returnKeyType'
> {
  label: string;
  icon?: IconName;
  unit?: string;
  help?: string;
  error?: string;
  /** 金额等数字用等宽字体。 */
  numeric?: boolean;
}

export function Field({ label, icon, unit, help, error, numeric = false, ...input }: FieldProps) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  const note = error ?? help;
  return (
    <View style={{ gap: space[2] }}>
      <Txt variant="caption" color="ink-700">
        {label}
      </Txt>
      <View
        style={{
          minHeight: sizes.field,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[4],
          paddingHorizontal: space[5],
          borderRadius: radius.md,
          borderWidth: error || focused ? 2 : 1,
          margin: error || focused ? 0 : 1,
          borderColor: c[error ? 'danger' : focused ? 'focus-ring' : 'border-control'],
          backgroundColor: c['surface-200'],
        }}
      >
        {icon ? <Icon name={icon} color="ink-500" /> : null}
        <TextInput
          {...input}
          aria-label={note ? `${label}，${note}` : label}
          aria-invalid={error !== undefined}
          placeholderTextColor={c['ink-500']}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[
            textStyle(numeric ? 'price-md' : 'body'),
            { flex: 1, minWidth: 0, minHeight: sizes.touchMin, paddingVertical: 0, color: c['ink-900'], outlineWidth: 0 },
          ]}
        />
        {unit ? <Txt color="ink-500">{unit}</Txt> : null}
      </View>
      {note ? (
        <Txt variant="caption" color={error ? 'danger' : 'ink-500'} aria-live={error ? 'polite' : 'off'}>
          {note}
        </Txt>
      ) : null}
    </View>
  );
}
