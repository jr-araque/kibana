/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import React from 'react';
import { shallow } from 'enzyme';
import { fireEvent, render, screen } from '@testing-library/react';

import { TagsFilterPopover } from './tags_filter_popover';

describe('TagsFilterPopover', () => {
  it('renders correctly', () => {
    const wrapper = shallow(
      <TagsFilterPopover tags={[]} selectedTags={[]} onSelectedTagsChanged={jest.fn()} />
    );

    expect(wrapper.find('EuiPopover')).toHaveLength(1);
  });

  describe('with matchAndExclude', () => {
    const renderOpen = (onChange: jest.Mock, selectedTags: string[]) => {
      render(
        <TagsFilterPopover
          tags={['a', 'b', 'c']}
          selectedTags={selectedTags}
          onSelectedTagsChanged={jest.fn()}
          matchAndExclude={{ excludedTags: [], tagsMatch: 'all', onChange }}
        />
      );
      fireEvent.click(screen.getByTestId('tags-filter-popover-button'));
    };

    it('excludes an included tag when clicked again', () => {
      const onChange = jest.fn();
      renderOpen(onChange, ['a']);

      fireEvent.click(screen.getByRole('option', { name: /^a/ }));

      expect(onChange).toHaveBeenCalledWith({ tags: [], excludedTags: ['a'], tagsMatch: 'all' });
    });

    it('switches included tags to match any', () => {
      const onChange = jest.fn();
      renderOpen(onChange, ['a', 'b']);

      fireEvent.click(screen.getByText('Any tag'));

      expect(onChange).toHaveBeenCalledWith({
        tags: ['a', 'b'],
        excludedTags: [],
        tagsMatch: 'any',
      });
    });

    it('hides the match toggle with fewer than two included tags', () => {
      renderOpen(jest.fn(), ['a']);

      expect(screen.queryByTestId('tags-filter-match')).toBeNull();
    });
  });
});
