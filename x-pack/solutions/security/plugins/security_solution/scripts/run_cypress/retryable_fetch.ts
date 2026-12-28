/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

/**
 * `fetch` for use inside `pRetry`. Node's `fetch` rejects network errors (ENOTFOUND, ECONNREFUSED...)
 * with `TypeError('fetch failed')`, and p-retry 4 stops on any `TypeError` it does not know as a
 * network error, so it never retries them. Rethrowing as a plain `Error` makes them retryable.
 */
export const retryableFetch: typeof fetch = (...args) =>
  fetch(...args).catch((error: Error) => {
    throw new Error(error.message, { cause: error.cause });
  });
