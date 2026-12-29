import { useEffect, useMemo, useState } from 'react';
import { computeJobMatches, getJobMatches } from '../api';

const RETRY_DELAYS = [2000, 4000, 8000];

// Read the latest stored matches on entry, save or filter change. Only an explicit
// refresh sends resume data. Each request belongs to a single view of the panel.
export function useJobMatches({ account, saveRevision, excludeKeywords, usOnly, remoteOnly }) {
  const excluded = excludeKeywords.join(',');
  const view = useMemo(() => ({
    account,
    saveRevision,
    excludeKeywords: excluded ? excluded.split(',') : [],
    usOnly,
    remoteOnly,
  }), [account, saveRevision, excluded, usOnly, remoteOnly]);
  const [manual, setManual] = useState(null);
  const [result, setResult] = useState(null);
  const request = manual?.view === view ? manual : view;

  useEffect(() => {
    if (!account) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    let retry = 0;

    const load = async () => {
      try {
        const response = request.payload && retry === 0
          ? await computeJobMatches({
              ...request.payload,
              maxResults: 100,
              exclude_keywords: view.excludeKeywords,
              us_only: view.usOnly,
              remote_only: view.remoteOnly,
            }, { signal })
          : await getJobMatches({
              limit: 100,
              excludeKeywords: view.excludeKeywords,
              usOnly: view.usOnly,
              remoteOnly: view.remoteOnly,
            }, { signal });
        if (signal.aborted) return;

        if (response.matchingPending) {
          // The last completed snapshot can belong to an older resume.
          const delay = RETRY_DELAYS[retry++];
          setResult({ request, pending: true, loading: delay !== undefined });
          if (delay !== undefined) timer = setTimeout(load, delay);
          return;
        }
        setResult({
          request,
          matches: Array.isArray(response.matches) ? response.matches : [],
          resumeHash: response.resumeHash,
          keywordOnly: response.keywordOnly === true,
        });
      } catch (error) {
        if (!signal.aborted) setResult({ request, error: error.message || 'Unable to load job matches.' });
      }
    };

    // Coalesce typing in the exclusion filter. A manual request can start immediately.
    if (request === view) timer = setTimeout(load, excluded ? 350 : 0);
    else load();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [account, view, request, excluded]);

  const current = result?.request === request ? result : { loading: Boolean(account) };
  const refresh = payload => {
    if (account && !current.loading) setManual({ view, payload: current.pending ? null : payload });
  };
  return { matches: [], ...current, refresh };
}
