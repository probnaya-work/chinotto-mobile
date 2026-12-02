import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { RecordStore } from './store';

const DRAFT_WRITE_MS = 180;

/** Find borrows the capture field; leaving it restores the exact unfinished capture. */
export function useFindInput(store?: Pick<RecordStore, 'readCaptureDraft' | 'writeCaptureDraft'>, readDraft = true) {
  const [input, setValue] = useState('');
  // Native submit can arrive before React renders the preceding keystroke.
  const inputNow = useRef('');
  const captureDraft = useRef<string | null>(null);
  // A slash typed in the protected capture field is wording until that field is left.
  const literalCapture = useRef(false);
  const [borrowedCapture, setBorrowedCapture] = useState('');
  const captureNow = useRef('');
  const captureRevision = useRef(0);
  const pendingWrite = useRef<string | null>(null);
  const writeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const read = store?.readCaptureDraft;
  const write = store?.writeCaptureDraft;

  const flushDraft = useCallback(() => {
    if (writeTimer.current !== null) clearTimeout(writeTimer.current);
    writeTimer.current = null;
    const text = pendingWrite.current;
    if (text === null || !write) return;
    const revision = captureRevision.current;
    pendingWrite.current = null;
    void write(text).catch(() => {
      if (captureRevision.current === revision && pendingWrite.current === null) pendingWrite.current = text;
    });
  }, [write]);

  const trackCapture = useCallback((text: string) => {
    if (captureNow.current === text) return;
    captureNow.current = text;
    captureRevision.current += 1;
    if (!write) return;
    pendingWrite.current = text;
    if (writeTimer.current !== null) clearTimeout(writeTimer.current);
    writeTimer.current = setTimeout(flushDraft, DRAFT_WRITE_MS);
  }, [flushDraft, write]);

  const setInput = useCallback((text: string) => {
    if (inputNow.current.startsWith('/') && !text.startsWith('/') && captureDraft.current !== null) {
      text = captureDraft.current;
      captureDraft.current = null;
    }
    inputNow.current = text;
    setValue(text);
    trackCapture(text.startsWith('/') && !literalCapture.current ? captureDraft.current ?? '' : text);
  }, [trackCapture]);
  const startFind = useCallback(() => {
    literalCapture.current = false;
    if (inputNow.current.startsWith('/')) return;
    captureDraft.current = inputNow.current;
    setBorrowedCapture(inputNow.current);
    setInput('/');
  }, [setInput]);
  const leaveFind = useCallback(() => {
    if (!inputNow.current.startsWith('/') || literalCapture.current) return;
    literalCapture.current = false;
    const draft = captureDraft.current ?? '';
    captureDraft.current = null;
    setInput(draft);
  }, [setInput]);
  const setCaptureInput = useCallback((text: string) => {
    if (literalCapture.current || !inputNow.current.startsWith('/')) {
      literalCapture.current = text.startsWith('/');
      setInput(text);
    } else if (inputNow.current.startsWith('/')) {
      captureDraft.current = text;
      setBorrowedCapture(text);
      trackCapture(text);
    }
  }, [setInput, trackCapture]);

  useEffect(() => {
    if (!read || !readDraft) return;
    let active = true;
    void read().then((text) => {
      // Typing that started before the read finished owns the field.
      if (!active || !text || captureRevision.current !== 0 || captureNow.current !== '') return;
      captureNow.current = text;
      setCaptureInput(text);
    }).catch(() => {});
    return () => { active = false; };
  }, [read, readDraft, setCaptureInput]);

  useEffect(() => {
    if (!write) return;
    const subscription = AppState.addEventListener('change', (state) => { if (state !== 'active') flushDraft(); });
    return () => { subscription.remove(); flushDraft(); };
  }, [write, flushDraft]);

  return { input, inputNow, setInput, startFind, leaveFind, finding: input.startsWith('/'),
    captureInput: input.startsWith('/') && !literalCapture.current ? (captureDraft.current !== null ? borrowedCapture : '') : input,
    setCaptureInput, captureNow, captureRevision, flushDraft };

}
