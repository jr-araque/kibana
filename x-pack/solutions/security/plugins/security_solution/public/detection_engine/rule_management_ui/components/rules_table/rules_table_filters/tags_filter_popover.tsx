/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { EuiSelectableOption } from '@elastic/eui';
import {
  EuiButtonGroup,
  EuiFilterButton,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPopover,
  EuiSelectable,
  useEuiTheme,
} from '@elastic/eui';
import * as i18n from '../../../../common/translations';
import { toggleSelectedGroup } from '../../../../../common/components/ml_popover/jobs_table/filters/toggle_selected_group';
import { caseInsensitiveSort } from '../helpers';

const TAGS_POPOVER_WIDTH = 500;

type TagsMatch = 'any' | 'all';

interface TagsSelection {
  tags: string[];
  excludedTags: string[];
  tagsMatch: TagsMatch;
}

interface TagsFilterPopoverProps {
  selectedTags: string[];
  tags: string[];
  onSelectedTagsChanged: (newTags: string[]) => void;
  /** Enables excluding tags and choosing whether any or all included tags must match. */
  matchAndExclude?: {
    excludedTags: string[];
    tagsMatch: TagsMatch;
    onChange: (selection: TagsSelection) => void;
  };
}

const toOptions = (
  sortedTags: string[],
  selectedTags: string[],
  excludedTags: string[] = []
): EuiSelectableOption[] => {
  const selected = new Set(selectedTags);
  const excluded = new Set(excludedTags);
  return sortedTags.map((label) => ({
    label,
    checked: selected.has(label) ? 'on' : excluded.has(label) ? 'off' : undefined,
  }));
};

/**
 * Popover for selecting tags to filter on
 *
 * @param tags to display for filtering
 * @param onSelectedTagsChanged change listener to be notified when tag selection changes
 */
const TagsFilterPopoverComponent = ({
  tags,
  selectedTags,
  onSelectedTagsChanged,
  matchAndExclude,
}: TagsFilterPopoverProps) => {
  const excludedTags = matchAndExclude?.excludedTags;
  const sortedTags = useMemo(
    () =>
      caseInsensitiveSort(Array.from(new Set([...tags, ...selectedTags, ...(excludedTags ?? [])]))),
    [selectedTags, excludedTags, tags]
  );
  const { euiTheme } = useEuiTheme();
  const [isTagPopoverOpen, setIsTagPopoverOpen] = useState(false);
  const [selectableOptions, setSelectableOptions] = useState<EuiSelectableOption[]>(() =>
    toOptions(sortedTags, selectedTags, excludedTags)
  );
  const handleSelectableOptionsChange = (
    newOptions: EuiSelectableOption[],
    _: unknown,
    changedOption: EuiSelectableOption
  ) => {
    setSelectableOptions(newOptions);
    if (!matchAndExclude) {
      toggleSelectedGroup(changedOption.label, selectedTags, onSelectedTagsChanged);
      return;
    }
    matchAndExclude.onChange({
      tags: newOptions.filter(({ checked }) => checked === 'on').map(({ label }) => label),
      excludedTags: newOptions.filter(({ checked }) => checked === 'off').map(({ label }) => label),
      tagsMatch: matchAndExclude.tagsMatch,
    });
  };

  useEffect(() => {
    setSelectableOptions(toOptions(sortedTags, selectedTags, excludedTags));
  }, [sortedTags, selectedTags, excludedTags]);

  const activeFilters = selectedTags.length + (excludedTags?.length ?? 0);

  const triggerButton = (
    <EuiFilterButton
      grow
      iconType="chevronSingleDown"
      onClick={() => setIsTagPopoverOpen(!isTagPopoverOpen)}
      numFilters={tags.length}
      isSelected={isTagPopoverOpen}
      hasActiveFilters={activeFilters > 0}
      numActiveFilters={activeFilters}
      data-test-subj="tags-filter-popover-button"
    >
      {i18n.TAGS}
    </EuiFilterButton>
  );

  return (
    <EuiPopover
      ownFocus
      button={triggerButton}
      isOpen={isTagPopoverOpen}
      closePopover={() => setIsTagPopoverOpen(!isTagPopoverOpen)}
      panelPaddingSize="none"
      repositionOnScroll
      panelProps={{
        'data-test-subj': 'tags-filter-popover',
      }}
      aria-label={i18n.TAGS}
    >
      <EuiSelectable
        searchable
        searchProps={{
          placeholder: i18n.SEARCH_TAGS,
        }}
        aria-label={i18n.RULES_TAG_SEARCH}
        options={selectableOptions}
        onChange={handleSelectableOptionsChange}
        emptyMessage={i18n.NO_TAGS_AVAILABLE}
        noMatchesMessage={i18n.NO_TAGS_AVAILABLE}
        listProps={{ paddingSize: 'none' }}
        allowExclusions={matchAndExclude != null}
      >
        {(list, search) => (
          <div
            css={{
              width: TAGS_POPOVER_WIDTH,
              padding: euiTheme.size.s,
            }}
          >
            <EuiFlexGroup direction="column" gutterSize="s" responsive={false}>
              {matchAndExclude && selectedTags.length > 1 && (
                <EuiFlexItem grow={false}>
                  <EuiButtonGroup
                    legend={i18n.TAGS_MATCH_LEGEND}
                    buttonSize="compressed"
                    isFullWidth
                    idSelected={matchAndExclude.tagsMatch}
                    options={[
                      { id: 'any', label: i18n.TAGS_MATCH_ANY },
                      { id: 'all', label: i18n.TAGS_MATCH_ALL },
                    ]}
                    onChange={(id) =>
                      matchAndExclude.onChange({
                        tags: selectedTags,
                        excludedTags: excludedTags ?? [],
                        tagsMatch: id === 'any' ? 'any' : 'all',
                      })
                    }
                    data-test-subj="tags-filter-match"
                  />
                </EuiFlexItem>
              )}
              <EuiFlexItem grow={false}>{search}</EuiFlexItem>
              <EuiFlexItem>{list}</EuiFlexItem>
            </EuiFlexGroup>
          </div>
        )}
      </EuiSelectable>
    </EuiPopover>
  );
};

TagsFilterPopoverComponent.displayName = 'TagsFilterPopoverComponent';

export const TagsFilterPopover = React.memo(TagsFilterPopoverComponent);

TagsFilterPopover.displayName = 'TagsFilterPopover';
