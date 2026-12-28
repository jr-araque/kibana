/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

/**
 * `fetch` for use inside `pRetry`. Node's `fetch` rejects network errors (ENOTFOUND, ECONNREFUSED...)
 * with `TypeError('fetch failed')`, and p-retry 4 stops on any `TypeError` whose message is not in
 * its list of browser network errors. Rethrowing them as a plain `Error` makes them retryable.
 * Other rejections, such as an invalid URL, are left as they are so they still fail fast.
 */
export const retryableFetch: typeof fetch = (...args) =>
  fetch(...args).catch((error: unknown) => {
    if (!(error instanceof TypeError && error.message === 'fetch failed')) throw error;
    const cause = error.cause as Error | undefined;
    throw new Error(`${error.message}: ${cause?.message ?? 'unknown cause'}`, { cause });
  });
