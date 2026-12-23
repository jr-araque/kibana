/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import type { AggregationsAggregationContainer } from '@elastic/elasticsearch/lib/api/types';
import type { RulesClient } from '@kbn/alerting-plugin/server';
import { invert, mapKeys, partition } from 'lodash';
import {
  ENABLED_FIELD,
  LAST_RUN_OUTCOME_FIELD,
  PARAMS_IMMUTABLE_FIELD,
  PARAMS_SEVERITY_FIELD,
  PARAMS_TYPE_FIELD,
  TAGS_FIELD,
} from '../../../../../../common/detection_engine/rule_management/rule_fields';

import { RULES_FACET_CATEGORY_TO_ATTRIBUTE } from '../../../../../../common/api/detection_engine/rule_management/granular_rules/granular_rules_facet_dimensions';
import type {
  FacetCounts,
  GranularRulesFacetCategory,
  GranularRulesFilter,
  GranularRulesSearch,
  SearchGranularRulesFacetCategory,
} from '../../../../../../common/api/detection_engine/rule_management/granular_rules/granular_rules_contract.gen';
import { findRules } from './find_rules';
import {
  buildGranularRulesKql,
  RULE_SOURCE_VALUES,
  STATE_VALUES,
} from './build_granular_rules_kql';

const DEFAULT_AGGREGATION_MAX_SIZE = 200;
// shortcut: one terms request, cut off at 10,000 tags and reported in truncated_counts. Page with composite if real tag sets exceed it.
const TAG_COUNTS_MAX_SIZE = 10_000;

const getFacetSize = (category: string): number =>
  category === 'tags' ? TAG_COUNTS_MAX_SIZE : DEFAULT_AGGREGATION_MAX_SIZE;

/** Categories that returned as many values as their bucket limit, so some values may be missing. */
export const getTruncatedCategories = <Category extends string>(
  counts: FacetCounts | undefined,
  categories: Category[]
): Category[] =>
  categories.filter(
    (category) => Object.keys(counts?.[category] ?? {}).length >= getFacetSize(category)
  );

const FACET_AGG_ID_CHUNK_SIZE = 1024;
export interface TermsAggBuckets {
  buckets: Array<{
    key: string | number | boolean;
    key_as_string?: string;
    doc_count: number;
  }>;
}

/**
 * Elasticsearch returns numeric keys (`1`/`0`) for terms aggregations over boolean
 * fields and puts the human readable value into `key_as_string`, so prefer it to keep
 * facet keys consistent with the filter values (`"true"`/`"false"`).
 */
const bucketsToFacetMap = (buckets: TermsAggBuckets['buckets']): Record<string, number> => {
  const facetCounts: Record<string, number> = {};
  for (const bucket of buckets) {
    const filterValue = bucket.key_as_string ?? String(bucket.key);
    facetCounts[filterValue] = bucket.doc_count;
  }
  return facetCounts;
};

export const buildAggregations = ({
  categories,
}: {
  categories: GranularRulesFacetCategory[];
}): Record<string, AggregationsAggregationContainer> => {
  const aggregations: Record<string, AggregationsAggregationContainer> = {};
  for (const category of categories) {
    aggregations[`facet_${category}`] = {
      terms: {
        field: RULES_FACET_CATEGORY_TO_ATTRIBUTE[category],
        size: getFacetSize(category),
      },
    };
  }

  return aggregations;
};

export const expandRawAggregationResult = (
  raw: Record<string, unknown> | undefined,
  categories: readonly string[]
): FacetCounts | undefined => {
  if (!raw) {
    return undefined;
  }
  const counts: FacetCounts = {};
  for (const category of categories) {
    const aggResult = raw[`facet_${category}`] as TermsAggBuckets | undefined;
    if (aggResult?.buckets) {
      counts[category] = bucketsToFacetMap(aggResult.buckets);
    }
  }
  return counts;
};

interface FetchGranularFacetCountsChunkedArgs {
  rulesClient: RulesClient;
  ruleIds: string[];
  categories: GranularRulesFacetCategory[];
  chunkSize?: number;
}

/**
 * Run the same terms aggregations as `buildAggregations` over a (potentially
 * large) set of alerting saved-object ids without OR-ing every id into one
 * KQL clause. Splits `ruleIds` into chunks, runs an aggs-only `findRules`
 * call per chunk, and merges the per-chunk terms buckets by summing
 * `doc_count` per `(category, key)`.
 */
export const fetchGranularFacetCountsChunked = async ({
  rulesClient,
  ruleIds,
  categories,
  chunkSize = FACET_AGG_ID_CHUNK_SIZE,
}: FetchGranularFacetCountsChunkedArgs): Promise<FacetCounts> => {
  if (ruleIds.length === 0 || categories.length === 0) {
    return {};
  }

  const aggs = buildAggregations({ categories });
  const merged: FacetCounts = Object.fromEntries(categories.map((c) => [c, {}]));

  for (let start = 0; start < ruleIds.length; start += chunkSize) {
    const chunk = ruleIds.slice(start, start + chunkSize);
    const result = await findRules({
      rulesClient,
      filter: undefined,
      ruleIds: chunk,
      page: 1,
      perPage: 0,
      sortField: undefined,
      sortOrder: undefined,
      fields: undefined,
      aggregations: aggs,
    });

    if (result.aggregations) {
      const partial = expandRawAggregationResult(
        result.aggregations as Record<string, unknown>,
        categories
      );
      for (const category of categories) {
        const bucket = partial?.[category] ?? {};
        const accum = merged[category] ?? {};
        for (const [key, count] of Object.entries(bucket)) {
          accum[key] = (accum[key] ?? 0) + count;
        }
        merged[category] = accum;
      }
    }
  }

  return merged;
};

/** Storage field of each `_search` count category, and the filter value of each stored value. */
const SEARCH_FACETS: Record<
  SearchGranularRulesFacetCategory,
  { field: string; values?: Record<string, string> }
> = {
  tags: { field: TAGS_FIELD },
  state: { field: ENABLED_FIELD, values: invert(STATE_VALUES) },
  rule_source: { field: PARAMS_IMMUTABLE_FIELD, values: invert(RULE_SOURCE_VALUES) },
  last_execution_status: { field: LAST_RUN_OUTCOME_FIELD },
  type: { field: PARAMS_TYPE_FIELD },
  severity: { field: PARAMS_SEVERITY_FIELD },
};

export const buildSearchFacetAggregations = (
  categories: SearchGranularRulesFacetCategory[]
): Record<string, AggregationsAggregationContainer> =>
  Object.fromEntries(
    categories.map((category) => [
      `facet_${category}`,
      { terms: { field: SEARCH_FACETS[category].field, size: getFacetSize(category) } },
    ])
  );

/** Reads `_search` count buckets, keyed by the named filter values. */
export const expandSearchFacetCounts = (
  raw: Record<string, unknown> | undefined,
  categories: SearchGranularRulesFacetCategory[]
): FacetCounts | undefined => {
  const counts = expandRawAggregationResult(raw, categories);
  if (!counts) {
    return undefined;
  }
  for (const category of categories) {
    const filterValues = SEARCH_FACETS[category].values;
    const values = counts[category];
    if (filterValues && values) {
      counts[category] = mapKeys(values, (_, value) => filterValues[value] ?? value);
    }
  }
  return counts;
};

/**
 * Splits requested count categories. `listing` categories count over the listing query.
 * `ownSelection` categories have a selection in the named filter and need a query without it.
 */
export const splitCountCategories = (
  categories: SearchGranularRulesFacetCategory[],
  filter: GranularRulesFilter | undefined
): {
  listing: SearchGranularRulesFacetCategory[];
  ownSelection: SearchGranularRulesFacetCategory[];
} => {
  const filters = filter?.mode === 'filters' ? filter.filters : undefined;
  // With match all, adding a tag narrows the list, so tag counts follow the selection.
  const hasOwnSelection = (category: SearchGranularRulesFacetCategory) =>
    !(category === 'tags' && filters?.tags?.match === 'all') &&
    Boolean(filters?.[category]?.include?.length || filters?.[category]?.exclude?.length);
  const [ownSelection, listing] = partition(categories, hasOwnSelection);
  return { listing, ownSelection };
};

/**
 * Counts each selected category over the rules that match every other filter and the search.
 */
export const fetchOwnSelectionCounts = async ({
  rulesClient,
  filter,
  search,
  ruleIds,
  ownSelection,
}: {
  rulesClient: RulesClient;
  filter: GranularRulesFilter | undefined;
  search: GranularRulesSearch | undefined;
  ruleIds: string[] | undefined;
  ownSelection: SearchGranularRulesFacetCategory[];
}): Promise<FacetCounts | undefined> => {
  if (filter?.mode !== 'filters' || ownSelection.length === 0) {
    return undefined;
  }
  // shortcut: one aggregation-only query per selected category. Saved object aggregations only
  // accept a single term in a `filter` aggregation, so one request cannot drop each category's
  // own selection. Merge into one query if Core allows bool filters in aggregations.
  const counts = await Promise.all(
    ownSelection.map(async (category) => {
      const result = await findRules({
        rulesClient,
        page: 1,
        perPage: 0,
        sortField: undefined,
        sortOrder: undefined,
        filter: buildGranularRulesKql({
          filter: { ...filter, filters: { ...filter.filters, [category]: undefined } },
          search,
        }),
        ruleIds,
        aggregations: buildSearchFacetAggregations([category]),
      });
      return expandSearchFacetCounts(result.aggregations, [category]);
    })
  );
  return Object.assign({}, ...counts);
};
