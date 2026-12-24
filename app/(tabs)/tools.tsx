import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TOOL_GROUPS, TOOLS } from '@/features/tools';
import { createStyles, font, radius, space } from '@/theme';

const GAP = 10;

export default function Tools() {
  const s = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const columns = Math.max(2, Math.floor(width / 200));
  const tileWidth = Math.floor((width - space.lg * 2 - GAP * (columns - 1)) / columns);
  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 48 }}>
      <Text style={s.title} accessibilityRole="header">Tools</Text>
      {TOOL_GROUPS.map((group) => (
        <View key={group.title} style={s.group}>
          <Text style={s.groupTitle} accessibilityRole="header">{group.title}</Text>
          <View style={s.grid}>
            {group.tools.map((id) => {
              const tool = TOOLS[id];
              return (
                <Pressable key={id} accessibilityRole="button" onPress={() => router.push(`/tool/${id}`)} style={({ pressed }) => [s.tile, { width: tileWidth }, pressed && s.pressed]}>
                  <View style={[s.icon, { backgroundColor: tool.color }]}>
                    <Ionicons name={tool.icon} size={20} color="#FFFFFF" />
                  </View>
                  <Text style={s.name}>{tool.title}</Text>
                  <Text style={s.detail}>{tool.detail}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const useStyles = createStyles((c) => ({
  title: { ...font.hero, fontSize: 27, color: c.ink, paddingHorizontal: space.lg, minHeight: 48, textAlignVertical: 'center' },
  group: { paddingHorizontal: space.lg, marginBottom: 24 },
  groupTitle: { ...font.heading, color: c.dim, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { padding: 14, borderRadius: radius.lg, backgroundColor: c.surface },
  pressed: { backgroundColor: c.sunken },
  icon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginBottom: 11 },
  name: { ...font.strong, color: c.ink },
  detail: { ...font.small, color: c.dim, marginTop: 3 },
}));
