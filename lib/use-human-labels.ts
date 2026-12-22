import { useMemo, useSyncExternalStore } from "react";
import type { HumanLabels } from "./eval-csv";

const STORAGE_KEY = "unslop.review.labels";
const CHANGE_EVENT = "unslop:review-labels-change";
// Keep the page usable even when browser storage is unavailable.
let temporaryLabels: string | undefined;

function getStored(): string | null {
  if (temporaryLabels !== undefined) return temporaryLabels;
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === STORAGE_KEY || event.key === null) {
      temporaryLabels = undefined;
      onChange();
    }
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function parse(stored: string | null): Map<string, boolean> {
  if (!stored) return new Map();
  try {
    const value: unknown = JSON.parse(stored);
    if (typeof value !== "object" || value === null) return new Map();
    return new Map(
      Object.entries(value).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === "boolean"
      )
    );
  } catch {
    return new Map();
  }
}

function setLabel(id: string, isAi: boolean) {
  // Start from what is stored now, so two open tabs do not drop each other's
  // answers.
  const next = JSON.stringify(
    Object.fromEntries(parse(getStored()).set(id, isAi))
  );
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
    temporaryLabels = undefined;
  } catch {
    temporaryLabels = next;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// The server cannot see the reviewer's answers, so it renders every row blank.
const getServerSnapshot = () => null;

/** The reviewer's answers, kept in localStorage so closing the page is safe. */
export function useHumanLabels() {
  const stored = useSyncExternalStore(subscribe, getStored, getServerSnapshot);
  const labels: HumanLabels = useMemo(() => parse(stored), [stored]);
  return { labels, setLabel };
}
