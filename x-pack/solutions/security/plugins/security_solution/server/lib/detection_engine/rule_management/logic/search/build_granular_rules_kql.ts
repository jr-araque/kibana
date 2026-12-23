/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { partition } from 'lodash';
import type {
  GranularRulesFilter,
  GranularRulesSearch,
  NamedRulesFilter,
  RuleSourceOption,
  RuleStateOption,
} from '../../../../../../common/api/detection_engine/rule_management';
import {
  RuleSourceOptionEnum,
  RuleStateOptionEnum,
} from '../../../../../../common/api/detection_engine/rule_management';
import {
  ENABLED_FIELD,
  LAST_RUN_OUTCOME_FIELD,
  PARAMS_IMMUTABLE_FIELD,
  PARAMS_RULE_ID_FIELD,
  PARAMS_SEVERITY_FIELD,
  PARAMS_TYPE_FIELD,
  RULE_PARAMS_FIELDS,
  TAGS_FIELD,
} from '../../../../../../common/detection_engine/rule_management/rule_fields';
import { prepareKQLStringParam } from '../../../../../../common/utils/kql';
import { convertRuleSearchTermToKQL } from '../../../../../../common/detection_engine/rule_management/rule_filtering';

type NamedFilters = NamedRulesFilter['filters'];
type ValueFilterKey = Exclude<keyof NamedFilters, 'tags'>;
type ToClause = (values: string[], join?: 'AND' | 'OR') => string;

interface Selection {
  include?: string[];
  exclude?: string[];
}

export const STATE_VALUES: Record<RuleStateOption, string> = {
  [RuleStateOptionEnum.enabled]: 'true',
  [RuleStateOptionEnum.disabled]: 'false',
};

export const RULE_SOURCE_VALUES: Record<RuleSourceOption, string> = {
  [RuleSourceOptionEnum.elastic]: 'true',
  [RuleSourceOptionEnum.custom]: 'false',
};

/** Matches `values` on `field`, mapping each through `kqlValues` or quoting it as a literal. */
const matchField =
  (field: string, kqlValues?: Record<string, string>): ToClause =>
  (values, join = 'OR') =>
    `${field}: (${values
      .map((value) => kqlValues?.[value] ?? prepareKQLStringParam(value))
      .join(` ${join} `)})`;

/**
 * Repeats `field` for every value. Alerting rewrites mapped params such as severity
 * (`high` to `60-high`) only in the first value of `field: (a OR b)`.
 */
const matchMappedParam =
  (field: string): ToClause =>
  (values) => {
    const clauses = values.map((value) => `${field}: ${prepareKQLStringParam(value)}`);
    return clauses.length > 1 ? `(${clauses.join(' OR ')})` : clauses[0];
  };

const SUBTECHNIQUE_ID = /\.\d{3}$/;

/** Techniques and sub-techniques live in different fields, so a mixed list ORs both. */
const matchTechniques: ToClause = (ids) => {
  const [subtechniques, techniques] = partition(ids, (id) => SUBTECHNIQUE_ID.test(id));
  const clauses = [
    ...(techniques.length ? [matchField(RULE_PARAMS_FIELDS.TECHNIQUE_ID)(techniques)] : []),
    ...(subtechniques.length
      ? [matchField(RULE_PARAMS_FIELDS.SUBTECHNIQUE_ID)(subtechniques)]
      : []),
  ];
  return clauses.length > 1 ? `(${clauses.join(' OR ')})` : clauses[0];
};

/** KQL clause for each named filter other than tags. */
const VALUE_FILTERS: Record<ValueFilterKey, ToClause> = {
  state: matchField(ENABLED_FIELD, STATE_VALUES),
  rule_source: matchField(PARAMS_IMMUTABLE_FIELD, RULE_SOURCE_VALUES),
  last_execution_status: matchField(LAST_RUN_OUTCOME_FIELD),
  severity: matchMappedParam(PARAMS_SEVERITY_FIELD),
  type: matchField(PARAMS_TYPE_FIELD),
  mitre_tactic: matchField(RULE_PARAMS_FIELDS.TACTIC_ID),
  mitre_technique: matchTechniques,
  rule_id: matchField(PARAMS_RULE_ID_FIELD),
};

const VALUE_FILTER_KEYS = Object.keys(VALUE_FILTERS) as ValueFilterKey[];

/** `include` joins with `includeJoin`, and any excluded value vetoes a match. */
const selectionToKql = (
  toClause: ToClause,
  { include, exclude }: Selection,
  includeJoin: 'AND' | 'OR' = 'OR'
): string[] => [
  ...(include?.length ? [toClause(include, includeJoin)] : []),
  ...(exclude?.length ? [`NOT ${toClause(exclude)}`] : []),
];

const namedFiltersToKql = (filters: NamedFilters): string[] => {
  const values = VALUE_FILTER_KEYS.flatMap((key) => {
    const selection = filters[key];
    return selection ? selectionToKql(VALUE_FILTERS[key], selection) : [];
  });

  const { tags } = filters;
  const tagConditions = tags
    ? selectionToKql(matchField(TAGS_FIELD), tags, tags.match === 'all' ? 'AND' : 'OR')
    : [];

  return [...values, ...tagConditions];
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
