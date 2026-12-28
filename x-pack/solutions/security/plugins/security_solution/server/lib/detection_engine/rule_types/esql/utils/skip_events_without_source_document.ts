/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { partition } from 'lodash';
import type { FetchSourceDocumentsResult } from '../fetch_source_documents';
import type { ExcludedDocument } from '../types';
import * as i18n from '../../translations';

/**
 * Splits ES|QL rows into the rows to create alerts from and the rows skipped because a complete
 * source document search returned no document for their _id. Skipped rows are excluded for the rest of the run.
 */
export const skipEventsWithoutSourceDocument = ({
  results,
  sourceSearch: { documents, isPartial, shardFailures },
  isRuleAggregating,
  excludedDocuments,
}: {
  results: Array<Record<string, string>>;
  sourceSearch: FetchSourceDocumentsResult;
  isRuleAggregating: boolean;
  excludedDocuments: Record<string, ExcludedDocument[]>;
}): {
  alertRows: Array<Record<string, string>>;
  skippedEventIds: string[];
  warningMessages: string[];
} => {
  // A complete search that returns no document for an _id means it was not searchable yet on the shard
  // copy read, so the event is skipped and a later run creates the full alert. A search with shard
  // failures may miss it on every run, so its alert is still created from the ES|QL columns.
  if (isRuleAggregating || isPartial) {
    return {
      alertRows: results,
      skippedEventIds: [],
      warningMessages: isPartial
        ? [i18n.ESQL_SOURCE_DOCUMENTS_SHARD_FAILURE_MESSAGE(JSON.stringify(shardFailures))]
        : [],
    };
  }

  const [skippedResults, alertRows] = partition(results, ({ _id }) => _id && !documents[_id]);
  for (const { _id, _index } of skippedResults) {
    // without a timestamp the next run drops the entry, so only the rest of this run excludes the event
    (excludedDocuments[_index ?? ''] ??= []).push({ id: _id, timestamp: undefined });
  }

  return {
    alertRows,
    skippedEventIds: skippedResults.map(({ _id }) => _id),
    warningMessages: [],
  };
};

/**
 * Returns the run warning for the events skipped because their source document was not found.
 */
export const getSourceDocumentsNotFoundWarnings = (eventIds: Set<string>): string[] =>
  eventIds.size > 0
    ? [
        i18n.ESQL_SOURCE_DOCUMENTS_NOT_FOUND_MESSAGE(
          eventIds.size,
          [...eventIds].slice(0, 10).join(', ')
        ),
      ]
    : [];
