import type { CatalogSource } from '@bannertv/core';
import { roleOf } from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsFocused } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { phoneArt } from '../ui/Tile';
import { recentSearches } from '@tv/data/search';
import { useHomePlay } from '@tv/data/use-home-play';
import { useQuery } from '@tv/data/use-query';
import { searchService } from '@tv/data/tmdb';
import { isSearchTitle, type SmartSearch } from '@tv/data/search-results';
import { useSearchOffers } from '@tv/data/use-search-offers';
import type { Platform } from '@tv/data/releases';
import { useContinueItems } from '../data/use-continue';
import { openTitle, openPlayer, openEpisodes } from '../nav/routes';
import { Artwork } from '../ui/Artwork';
import { Button } from '../ui/Button';
import { ChipRow } from '../ui/ChipRow';
import { Chip } from '../ui/Chip';
import { Message } from '../ui/Message';
import { Row } from '../ui/Row';
import { TmdbLogo } from '../ui/TmdbLogo';
import { colors, gutter, radius, space, type } from '../ui/theme';
import { AskSportsAddons, SportsResults } from './sports/SportsResults';

function open(term: string, item: MetaPreview) {
  recentSearches.add(term);
  openTitle(item);
}

export function BestMatch({
  item,
  term,
  badge,
}: {
  item: MetaPreview;
  term: string;
  badge?: string;
}) {
  const { t } = useTranslation();
  const active = useIsFocused();
  const saved = useContinueItems()?.find(
    ({ preview }) => preview.type === item.type && preview.id === item.id,
  );
  const { play, starting, cancel } = useHomePlay(active ? item : null, saved, openPlayer);
  const series = item.type === 'series';
  return (
    <View style={styles.hero} testID="search-match">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[item.name, item.releaseInfo].filter(Boolean).join(', ')}
        onPress={() => {
          cancel();
          open(term, item);
        }}
        style={styles.summary}
      >
        <Artwork
          src={phoneArt(item.poster ?? item.background, 'small')}
          retrySrc={item.poster ?? item.background}
          seed={item.id}
          style={styles.poster}
        />
        <View style={styles.copy}>
          <Text style={styles.eyebrow}>Best match</Text>
          <Text style={styles.name} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={styles.meta}>{[facts(item), badge].filter(Boolean).join(' · ')}</Text>
        </View>
      </Pressable>
      <View style={styles.actions}>
        {play && (
          <Button
            style={styles.action}
            kind="play"
            busy={starting}
            label={t(saved?.startAt ? 'home.resume' : 'player.play')}
            onPress={() => {
              recentSearches.add(term);
              play();
            }}
          />
        )}
        {series && (
          <Button
            style={styles.action}
            label={t('details.episodes')}
            onPress={() => {
              cancel();
              recentSearches.add(term);
              openEpisodes(item);
            }}
          />
        )}
        <Button
          style={styles.action}
          label={t('home.details')}
          onPress={() => {
            cancel();
            open(term, item);
          }}
        />
      </View>
    </View>
  );
}

const facts = (item: MetaPreview) =>
  [item.releaseInfo, item.type === 'series' ? 'Series' : 'Movie'].filter(Boolean).join(' · ');

export function PeoplePanel({ term }: { term: string }) {
  const query = useMemo(() => searchService().multi(term), [term]);
  const state = useQuery(query);
  const [chosen, choose] = useState<number>();
  const people = state.data?.people;
  const person = people?.find((p) => p.id === chosen) ?? people?.[0];
  const credits = useMemo(
    () => (person ? searchService().person(person.id, roleOf(person.department), false) : null),
    [person],
  );
  const answer = useQuery(credits);
  const retry = state.status === 'error' ? query : answer.status === 'error' ? credits : null;
  const items = answer.data?.titles.filter(isSearchTitle);
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
      {!!people?.length && (
        <ChipRow selected={people.indexOf(person!)} keyboardShouldPersistTaps="handled">
          {people.map((p) => (
            <Chip key={p.id} label={p.name} on={p === person} onPress={() => choose(p.id)} />
          ))}
        </ChipRow>
      )}
      {retry ? (
        <Message
          lead="Couldn’t load people and credits."
          action={{ label: 'Try again', onPress: () => retry.retry() }}
        />
      ) : !people ? (
        <Message lead="Searching…" />
      ) : !person ? (
        <Message lead="No people found. Try a different spelling." />
      ) : items && !items.length ? (
        <Message lead={'No titles found for ' + person.name + '.'} />
      ) : (
        <Row
          key={person.id}
          title={person.name}
          tag={<TmdbLogo />}
          shape="poster"
          items={
            items?.map((item) => ({ item, key: item.type + item.id, note: facts(item) })) ?? null
          }
          onPress={({ item }) => open(term, item)}
        />
      )}
    </ScrollView>
  );
}

export function SportsPanel({
  term,
  sources,
}: {
  term: string;
  sources: readonly CatalogSource[];
}) {
  const [asked, ask] = useState(false);
  const [listed, setListed] = useState<boolean>();
  const onContent = useCallback((_found: boolean, local: boolean) => setListed(local), []);
  const search = useCallback(() => ask(true), []);
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
      <SportsResults
        term={term}
        sources={sources}
        asked={asked}
        onAsk={search}
        onContent={onContent}
      />
      {listed === false && !asked && (
        <>
          <Message lead="No matching events yet." />
          {!!sources.length && <AskSportsAddons onPress={search} />}
        </>
      )}
    </ScrollView>
  );
}

export function RegionalPanel({
  term,
  country,
  services,
  smart,
  sources,
  kind,
}: {
  term: string;
  country: string;
  services: Platform[];
  smart: SmartSearch;
  sources: readonly CatalogSource[];
  kind: string;
}) {
  const active = useIsFocused();
  const { matched, badge, waiting, failed, error, more, checking, advance } = useSearchOffers({
    smart,
    kind,
    services,
    country,
    active,
    sources,
  });
  const busy = checking || waiting;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
      {matched[0] && <BestMatch term={term} item={matched[0]} badge={badge(0)} />}
      <View style={styles.region}>
        <Text style={styles.meta}>{country} · Availability by JustWatch</Text>
        {error || failed ? (
          <Button label="Retry unavailable sources" onPress={advance} />
        ) : busy ? (
          <Text style={styles.meta}>Checking availability…</Text>
        ) : more ? (
          <Button label="Check more titles" onPress={advance} />
        ) : null}
      </View>
      {matched.length ? (
        <Row
          title="Available to stream"
          shape="poster"
          items={matched.map((item, i) => ({ item, key: item.type + item.id, note: badge(i) }))}
          onPress={({ item }) => open(term, item)}
        />
      ) : !busy ? (
        <Message
          lead={
            error || failed
              ? 'Some availability checks failed.'
              : more
                ? 'No matches in the titles checked so far.'
                : 'No confirmed matches here. Select All services to see every result.'
          }
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  hero: {
    marginHorizontal: gutter,
    padding: space.s,
    gap: space.s,
    borderRadius: radius.l,
    overflow: 'hidden',
    backgroundColor: colors.surface1,
  },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  copy: { flex: 1, gap: space.xs },
  poster: { width: 84, height: 126, borderRadius: radius.m, backgroundColor: colors.surface2 },
  action: { paddingHorizontal: space.m },
  eyebrow: { ...type.meta, color: colors.prismTop, fontWeight: '800' },
  name: { ...type.heading, color: colors.text },
  meta: { ...type.small, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: space.s, flexWrap: 'wrap' },
  body: { paddingBottom: space.xxl, paddingTop: space.s },
  region: { padding: space.l, gap: space.s, alignItems: 'flex-start' },
});
