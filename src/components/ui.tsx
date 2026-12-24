import { type ComponentProps, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createStyles, font, radius, space, useTheme } from '@/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

type ButtonTone = 'primary' | 'sun' | 'quiet' | 'danger';

export function Button({ label, onPress, icon, tone = 'primary', disabled, busy, style }: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  tone?: ButtonTone;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const s = useStyles();
  const { c } = useTheme();
  const off = disabled || busy;
  const color = tone === 'primary' ? c.onPrimary : tone === 'sun' ? c.onSun : tone === 'danger' ? c.danger : c.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={({ pressed }) => [
        s.button,
        { backgroundColor: tone === 'primary' ? c.primary : tone === 'sun' ? c.sun : c.sunken },
        off && s.off,
        pressed && s.pressed,
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={color} /> : null}
      {icon && !busy ? <Ionicons name={icon} size={19} color={color} /> : null}
      <Text style={[font.strong, { color }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color, disabled, selected, size = 23 }: {
  icon: IconName;
  /** Read out by screen readers. */
  label: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
  selected?: boolean;
  size?: number;
}) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!selected }}
      style={({ pressed }) => [s.iconButton, selected && { backgroundColor: c.sunSoft }, pressed && { backgroundColor: c.sunken }, disabled && s.off]}
    >
      <Ionicons name={icon} size={size} color={color ?? c.ink} />
    </Pressable>
  );
}

/** Top bar of every inner screen. */
export function Header({ title, subtitle, onBack, onTitlePress, children }: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  onTitlePress?: () => void;
  children?: ReactNode;
}) {
  const s = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const back = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')));
  // The phone's own Back must do the same as the arrow, for example ask about unsaved changes.
  const custom = useRef(onBack);
  custom.current = onBack;
  const hasCustom = !!onBack;
  useFocusEffect(
    useCallback(() => {
      if (!hasCustom) return;
      const listener = BackHandler.addEventListener('hardwareBackPress', () => {
        custom.current?.();
        return true;
      });
      return () => listener.remove();
    }, [hasCustom]),
  );
  return (
    <View style={[s.header, { paddingTop: insets.top + 6 }]}>
      <IconButton icon="arrow-back" label="Back" onPress={back} />
      <Pressable
        style={s.headerText}
        onPress={onTitlePress}
        disabled={!onTitlePress}
        accessibilityRole={onTitlePress ? 'button' : 'header'}
        accessibilityHint={onTitlePress ? 'Renames this document' : undefined}
      >
        <Text style={s.headerTitle} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={s.headerSub} numberOfLines={1}>{subtitle}</Text> : null}
      </Pressable>
      {children}
    </View>
  );
}

export function Chip({ label, selected, onPress, dot }: { label: string; selected: boolean; onPress: () => void; dot?: string }) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[s.chip, selected && { backgroundColor: c.primary }]}
    >
      {dot ? <View style={[s.dot, { backgroundColor: dot }]} /> : null}
      <Text style={[font.small, { color: selected ? c.onPrimary : c.dim }]}>{label}</Text>
    </Pressable>
  );
}

/** One line in a sheet, menu or settings list. */
export function Row({ icon, iconColor, title, detail, onPress, right, danger, disabled }: {
  icon?: IconName;
  iconColor?: string;
  title: string;
  detail?: string;
  onPress?: () => void;
  right?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  const s = useStyles();
  const { c } = useTheme();
  const color = danger ? c.danger : c.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress || disabled}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: c.sunken }, disabled && s.off]}
    >
      {icon ? <Ionicons name={icon} size={22} color={iconColor ?? color} /> : null}
      <View style={s.fill}>
        <Text style={[font.strong, { color }]}>{title}</Text>
        {detail ? <Text style={[font.small, { color: c.dim, marginTop: 2 }]}>{detail}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Toggle({ value }: { value: boolean }) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <View style={[s.toggle, { backgroundColor: value ? c.sun : c.sunken, borderColor: value ? c.sun : c.border }]}>
      <View style={[s.knob, { backgroundColor: value ? c.onSun : c.faint, alignSelf: value ? 'flex-end' : 'flex-start' }]} />
    </View>
  );
}

export function ToggleRow({ value, onChange, ...row }: { value: boolean; onChange: (v: boolean) => void } & Pick<ComponentProps<typeof Row>, 'icon' | 'title' | 'detail'>) {
  return (
    <View accessible accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={row.title} accessibilityHint={row.detail}
      accessibilityActions={[{ name: 'activate' }]} onAccessibilityAction={() => onChange(!value)}>
      <Row {...row} onPress={() => onChange(!value)} right={<Toggle value={value} />} />
    </View>
  );
}

/** Pick one of a few options. */
export function Segmented<T extends string>({ options, value, onChange }: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <View style={s.segments}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id}
            onPress={() => onChange(o.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={[s.segment, on && { backgroundColor: c.surface }]}
          >
            <Text style={[font.small, { fontWeight: '600', color: on ? c.ink : c.dim }]} numberOfLines={1}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ icon, style, ...input }: TextInputProps & { icon?: IconName; style?: StyleProp<TextStyle> }) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <View style={s.field}>
      {icon ? <Ionicons name={icon} size={19} color={c.faint} /> : null}
      <TextInput placeholderTextColor={c.faint} selectionColor={c.sun} cursorColor={c.ink} {...input} style={[s.input, style]} />
      {input.value && input.onChangeText && icon ? (
        <Pressable onPress={() => input.onChangeText!('')} hitSlop={12} accessibilityLabel="Clear" accessibilityRole="button">
          <Ionicons name="close-circle" size={19} color={c.faint} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // Moved with a transform, so it stays right even if the content changes size on the way in.
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.value = open ? withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) }) : 0;
  }, [open, shown]);
  const fade = useAnimatedStyle(() => ({ opacity: shown.value }));
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(shown.value, [0, 1], [height * 0.6, 0]) }] }));
  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Animated.View style={[s.scrim, fade]}>
        <Pressable style={s.fill} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      </Animated.View>
      <KeyboardAvoidingView behavior="padding" style={s.sheetWrap} pointerEvents="box-none">
        <Animated.View style={[s.sheet, { paddingBottom: insets.bottom + space.md }, slide]}>
          {title ? <Text style={s.sheetTitle}>{title}</Text> : null}
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Asks for one piece of text: a new name, a password, a page number. */
export function Prompt({ open, title, detail, initial = '', placeholder, action, secret, numeric, onClose, onSubmit }: {
  open: boolean;
  title: string;
  detail?: string;
  initial?: string;
  placeholder?: string;
  action: string;
  secret?: boolean;
  numeric?: boolean;
  onClose: () => void;
  onSubmit: (value: string) => void;
}) {
  const s = useStyles();
  const { c } = useTheme();
  const [value, setValue] = useState(initial);
  const input = useRef<TextInput>(null);
  useEffect(() => {
    if (!open) return;
    setValue(initial);
    // Focusing before the sheet has settled doesn't raise the keyboard on Android.
    const timer = setTimeout(() => input.current?.focus(), 280);
    return () => clearTimeout(timer);
  }, [open, initial]);
  const submit = () => {
    if (!value.trim()) return;
    onClose();
    onSubmit(secret ? value : value.trim());
  };
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <View style={s.prompt}>
        {detail ? <Text style={[font.body, { color: c.dim }]}>{detail}</Text> : null}
        <View style={s.field}>
          <TextInput
            ref={input}
            value={value}
            onChangeText={setValue}
            onSubmitEditing={submit}
            placeholder={placeholder}
            placeholderTextColor={c.faint}
            selectionColor={c.sun}
            cursorColor={c.ink}
            secureTextEntry={secret}
            autoCapitalize={secret ? 'none' : 'sentences'}
            autoCorrect={false}
            keyboardType={numeric ? 'number-pad' : 'default'}
            selectTextOnFocus={!secret}
            returnKeyType="done"
            accessibilityLabel={title}
            style={s.input}
          />
        </View>
        <View style={s.promptActions}>
          <Button label="Cancel" tone="quiet" onPress={onClose} style={s.fill} />
          <Button label={action} onPress={submit} disabled={!value.trim()} style={s.fill} />
        </View>
      </View>
    </Sheet>
  );
}

export function Empty({ icon, title, body, children }: { icon: IconName; title: string; body: string; children?: ReactNode }) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <View style={s.empty}>
      <Ionicons name={icon} size={38} color={c.faint} />
      <Text style={[font.heading, { color: c.ink, textAlign: 'center' }]}>{title}</Text>
      <Text style={[font.body, { color: c.dim, textAlign: 'center' }]}>{body}</Text>
      {children}
    </View>
  );
}

/** Icon-over-label buttons along the bottom of a document. */
export function ActionBar({ children }: { children: ReactNode }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  return <View style={[s.actionBar, { paddingBottom: insets.bottom + 6 }]}>{children}</View>;
}

export function BarAction({ icon, label, onPress, selected, strong, disabled }: {
  icon: IconName;
  label: string;
  onPress: () => void;
  selected?: boolean;
  /** The one thing people most likely came for. */
  strong?: boolean;
  disabled?: boolean;
}) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      style={({ pressed }) => [s.barAction, pressed && s.pressed, disabled && s.off]}
    >
      <View style={[s.barIcon, strong && { backgroundColor: c.sun }, selected && { backgroundColor: c.sunSoft }]}>
        <Ionicons name={icon} size={22} color={strong ? c.onSun : c.ink} />
      </View>
      <Text style={[font.tiny, { color: strong || selected ? c.ink : c.dim }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const useStyles = createStyles((c) => ({
  fill: { flex: 1 },
  off: { opacity: 0.4 },
  pressed: { opacity: 0.75 },
  button: {
    minHeight: 52,
    paddingHorizontal: 20,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  iconButton: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.sm,
    paddingBottom: 6,
    backgroundColor: c.bg,
  },
  headerText: { flex: 1, paddingHorizontal: 6, minHeight: 44, justifyContent: 'center' },
  headerTitle: { ...font.heading, color: c.ink },
  headerSub: { ...font.small, color: c.dim },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: c.surface,
  },
  dot: { width: 8, height: 8, borderRadius: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 58,
    paddingHorizontal: space.lg,
    paddingVertical: 11,
  },
  toggle: { width: 46, height: 28, borderRadius: 14, borderWidth: 1, padding: 3, justifyContent: 'center' },
  knob: { width: 20, height: 20, borderRadius: 10 },
  segments: { flexDirection: 'row', backgroundColor: c.sunken, borderRadius: radius.md, padding: 3 },
  segment: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: c.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    paddingHorizontal: 14,
    minHeight: 50,
  },
  input: { flex: 1, ...font.body, lineHeight: undefined, color: c.ink, paddingVertical: 10 },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.scrim },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: c.bg,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: space.lg,
    maxHeight: '86%',
  },
  sheetTitle: { ...font.title, color: c.ink, paddingHorizontal: space.lg, paddingBottom: space.sm },
  prompt: { padding: space.lg, paddingTop: space.xs, gap: space.lg },
  promptActions: { flexDirection: 'row', gap: space.md },
  empty: { alignItems: 'center', gap: 10, paddingHorizontal: space.xxl, paddingVertical: 48 },
  actionBar: {
    flexDirection: 'row',
    paddingTop: 8,
    paddingHorizontal: space.sm,
    backgroundColor: c.surface,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
  barAction: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 2 },
  barIcon: { width: 54, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
}));
