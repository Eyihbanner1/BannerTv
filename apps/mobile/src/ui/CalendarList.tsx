import type { CalendarDay, CalendarEntry } from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import {
  calendarWindow,
  calendarDayLabel,
  calendarEntryLine,
  calendarEntryTag,
} from '@tv/data/calendar';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Pressable,
  type RefreshControlProps,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Artwork } from './Artwork';
import { colors, radius, space, type } from './theme';

interface Section {
  title: string;
  data: { entry: CalendarEntry; day: CalendarDay; key: string }[];
}

/**
 * The calendar on the phone: a heading per day ("Today", "Tomorrow",
 * "Thursday 6 Nov"), then a row per episode or film, which opens its page.
 */
export function CalendarList({
  days,
  onPress,
  header,
  footer,
  onFilters,
  refreshControl,
}: {
  days: readonly CalendarDay[];
  onPress: (title: MetaPreview) => void;
  header?: ReactElement | undefined;
  footer?: ReactElement | undefined;
  onFilters: () => void;
  /** Pull to refresh, from usePullRefresh. */
  refreshControl?: ReactElement<RefreshControlProps>;
}) {
  const { t } = useTranslation();
  const sections: Section[] = [];
  for (const day of days) {
    const title = calendarWindow(day);
    if (sections[sections.length - 1]?.title !== title) sections.push({ title, data: [] });
    for (const entry of day.entries)
      sections[sections.length - 1]!.data.push({ day, entry, key: entry.key });
  }
  return (
    <SectionList
      sections={sections}
      keyExtractor={(entry) => entry.key}
      stickySectionHeadersEnabled={false}
      {...(footer ? { ListFooterComponent: footer } : {})}
      {...(header ? { ListHeaderComponent: header } : {})}
      {...(refreshControl ? { refreshControl } : {})}
      contentContainerStyle={styles.content}
      renderSectionHeader={({ section }) => (
        <Pressable
          testID="calendar-window"
          accessibilityRole="button"
          accessibilityLabel={section.title + ', Filters'}
          onPress={onFilters}
          style={styles.dayHeader}
        >
          <Text style={styles.dayName}>{section.title}</Text>
          <Text style={styles.date}>
            {section.data.length} {section.data.length === 1 ? 'release' : 'releases'} · Filters
          </Text>
        </Pressable>
      )}
      renderItem={({ item: { entry: item, day } }) => {
        const label = calendarDayLabel(t, day);
        const line = [label.name + ' ' + label.date, calendarEntryLine(t, item)]
          .filter(Boolean)
          .join(' · ');
        const tag = calendarEntryTag(t, item, day);
        const picture = item.thumbnail ?? item.title.background ?? item.title.poster;
        return (
          <Pressable
            testID="calendar-entry"
            onPress={() => onPress(item.title)}
            accessibilityRole="button"
            accessibilityLabel={[item.title.name, line, tag].filter(Boolean).join(', ')}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Artwork src={picture} seed={item.title.id} style={styles.thumb} />
            <View style={styles.text}>
              <Text style={styles.title} numberOfLines={1}>
                {item.title.name}
              </Text>
              {line ? (
                <Text style={styles.line} numberOfLines={1}>
                  {line}
                </Text>
              ) : null}
              {tag ? <Text style={styles.tag}>{tag}</Text> : null}
            </View>
          </Pressable>
        );
      }}
      initialNumToRender={12}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: space.xxl },
  dayHeader: {
    flexDirection: 'row',
    minHeight: 54,
    backgroundColor: colors.selected,
    marginHorizontal: 17,
    marginTop: 17,
    borderRadius: 10,
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  dayName: { ...type.heading, color: colors.text },
  today: { color: colors.prismTop },
  date: { ...type.meta, color: colors.textSubtle },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 54,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: colors.surface1,
    borderRadius: radius.l,
    marginHorizontal: 17,
    marginTop: 7,
  },
  pressed: { backgroundColor: colors.raised },
  thumb: { width: 53, height: 36, borderRadius: radius.m },
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: { ...type.label, fontSize: 15, lineHeight: 18, color: colors.text },
  line: { ...type.meta, fontSize: 12, lineHeight: 16, color: colors.textMuted },
  tag: {
    ...type.small,
    alignSelf: 'flex-start',
    marginTop: space.xs,
    paddingHorizontal: space.s,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: 'hidden',
    color: colors.prismTop,
    backgroundColor: colors.selected,
  },
});
