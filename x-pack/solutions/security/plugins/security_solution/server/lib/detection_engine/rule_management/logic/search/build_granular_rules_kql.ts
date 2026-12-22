/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import type {
  GranularRulesFilter,
  GranularRulesSearch,
  NamedRulesFilter,
} from '../../../../../../common/api/detection_engine/rule_management';
import {
  ENABLED_FIELD,
  LAST_RUN_OUTCOME_FIELD,
  PARAMS_IMMUTABLE_FIELD,
  TAGS_FIELD,
} from '../../../../../../common/detection_engine/rule_management/rule_fields';
import { prepareKQLStringParam } from '../../../../../../common/utils/kql';
import { convertRuleSearchTermToKQL } from '../../../../../../common/detection_engine/rule_management/rule_filtering';

type NamedFilters = NamedRulesFilter['filters'];
type OptionFilterKey = Exclude<keyof NamedFilters, 'tags'>;

interface Selection {
  include?: string[];
  exclude?: string[];
}

/** Storage field and KQL value for each option of the single-value named filters. */
const OPTION_FILTERS: Record<OptionFilterKey, { field: string; values: Record<string, string> }> = {
  state: { field: ENABLED_FIELD, values: { enabled: 'true', disabled: 'false' } },
  rule_source: { field: PARAMS_IMMUTABLE_FIELD, values: { elastic: 'true', custom: 'false' } },
  last_execution_status: {
    field: LAST_RUN_OUTCOME_FIELD,
    values: { succeeded: '"succeeded"', warning: '"warning"', failed: '"failed"' },
  },
};

const OPTION_FILTER_KEYS = Object.keys(OPTION_FILTERS) as OptionFilterKey[];

/** `include` joins with `includeJoin`, and any excluded value vetoes a match. */
const selectionToKql = (
  field: string,
  { include, exclude }: Selection,
  includeJoin: 'AND' | 'OR' = 'OR'
): string[] => [
  ...(include?.length ? [`${field}: (${include.join(` ${includeJoin} `)})`] : []),
  ...(exclude?.length ? [`NOT ${field}: (${exclude.join(' OR ')})`] : []),
];

const namedFiltersToKql = (filters: NamedFilters): string[] => {
  const options = OPTION_FILTER_KEYS.flatMap((key) => {
    const selection = filters[key];
    if (!selection) {
      return [];
    }
    const { field, values } = OPTION_FILTERS[key];
    const toKql = (selected?: string[]) => selected?.map((option) => values[option]);
    return selectionToKql(field, {
      include: toKql(selection.include),
      exclude: toKql(selection.exclude),
    });
  });

  const { tags } = filters;
  const tagConditions = tags
    ? selectionToKql(
        TAGS_FIELD,
        {
          include: tags.include?.map(prepareKQLStringParam),
          exclude: tags.exclude?.map(prepareKQLStringParam),
        },
        tags.match === 'any' ? 'OR' : 'AND'
      )
    : [];

  return [...options, ...tagConditions];
};

/**
 * Translates `filter` and `search` into one KQL string, or undefined when neither selects anything.
 */
export const buildGranularRulesKql = ({
  filter,
  search,
}: {
  filter: GranularRulesFilter | undefined;
  search: GranularRulesSearch | undefined;
}): string | undefined => {
  const parts: string[] = [];
  if (filter?.mode === 'filters') {
    parts.push(...namedFiltersToKql(filter.filters));
  } else if (filter?.term.trim()) {
    parts.push(`(${filter.term.trim()})`);
  }

  const searchMode = search?.mode ?? 'legacy';
  const trimmedSearch = search?.term?.trim();

  if (trimmedSearch && searchMode === 'legacy') {
    parts.push(`(${convertRuleSearchTermToKQL(trimmedSearch)})`);
  }

  return parts.length > 0 ? parts.join(' AND ') : undefined;
};
