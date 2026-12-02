import { useLayoutEffect, useRef, useState } from 'react';
import { chooseMeaningMatch, type MeaningCandidate } from './model/connections';
import { sharedMeaningCandidates, sharedMeaningExcerpt } from './model/find';
import type { Material } from './model/material';
import { scoreMeaning } from './nativeConnections';

type SearchState = 'searching' | 'preparing' | 'unavailable' | 'empty' | MeaningCandidate | null;

/** Search only on request. Discard results from a previous query or an earlier unlocked view. */
export function useSharedMeaningSearch(query: string | null, material: Material[]) {
  const request = useRef<symbol | null>(null);
  const [state, setState] = useState<SearchState>(null);
  useLayoutEffect(() => {
    setState(null);
    return () => { request.current = null; };
  }, [query]);

  const candidate = typeof state === 'object' && state
    ? material.find((thought) => thought.id === state.id && sharedMeaningExcerpt(thought) === state.excerpt)
    : undefined;

  async function search() {
    if (!query || request.current) return;
    const token = Symbol();
    request.current = token;
    setState('searching');
    let result: SearchState = 'empty';
    try {
      const candidates = sharedMeaningCandidates(material);
      if (candidates.length) {
        const scored = await scoreMeaning(query, candidates.map((item) => item.excerpt));
        result = !scored || 'unavailable' in scored ? 'unavailable'
          : 'preparing' in scored ? 'preparing'
          : chooseMeaningMatch(candidates, scored.scores) ?? 'empty';
      }
    } catch { result = 'unavailable'; }
    if (request.current === token) {
      request.current = null;
      setState(result);
    }
  }

  return {
    search,
    status: !query ? null : typeof state === 'string' ? state : null,
    match: query && candidate && state && typeof state === 'object' ? { thought: candidate, excerpt: state.excerpt } : null,
  };
}
