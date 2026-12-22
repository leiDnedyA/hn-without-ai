import { classifyByTitleOnly, classifyStories } from "./classify";
import { fetchFrontPages, type Story } from "./hn";
import { getVerdictStore, type Verdict } from "./verdicts";

export type ClassifiedStory = Story & {
  ai: boolean | null;
  failedToPull: boolean;
};

export type Feed = {
  stories: ClassifiedStory[];
  fetchedAt: number;
  /** Set when classification was unavailable, so the page can say so. */
  warning: string | null;
};

/**
 * The whole feed — scrape and both classification stages alike — is rebuilt at
 * most this often.
 */
const TTL_MS = 30 * 60 * 1000;

/**
 * A story whose content cannot be classified is retried this many times and
 * then left withheld, or judged by its title alone if the page was what could
 * not be pulled. Without the cap, every refresh re-fetches and re-bills
 * the same unclassifiable page for as long as it stays on the front page.
 */
const MAX_ATTEMPTS = 3;

/**
 * Verdicts older than this are pruned once the story is off the front page.
 * A verdict never changes, so this only bounds the size of the hash.
 */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

let snapshot: Feed | null = null;
let inFlight: Promise<Feed> | null = null;

/** Nothing more to spend on this story: it has a verdict, or it has run out of tries. */
function isSettled(record: Verdict | undefined): boolean {
  if (!record) return false;
  return record.ai !== null || record.attempts >= MAX_ATTEMPTS;
}

/** Out of tries because the page would not load, and not yet judged by title. */
function needsTitleFallback(record: Verdict | undefined): record is Verdict {
  return (
    record !== undefined &&
    record.ai === null &&
    record.failedToPull &&
    record.attempts >= MAX_ATTEMPTS
  );
}

async function build(): Promise<Feed> {
  const store = getVerdictStore();
  const [stories, stored] = await Promise.all([
    fetchFrontPages(6),
    store.load(),
  ]);
  const now = Date.now();

  const present = new Set(stories.map((story) => story.id));
  const stale = [...stored]
    .filter(([id, record]) => !present.has(id) && now - record.at > MAX_AGE_MS)
    .map(([id]) => id);

  if (stale.length > 0) {
    for (const id of stale) stored.delete(id);
    await store.drop(stale);
  }

  const unseen = stories.filter((story) => !isSettled(stored.get(story.id)));

  let warning: string | null = null;
  const updates = new Map<string, Verdict>();
  if (unseen.length > 0) {
    try {
      const fresh = await classifyStories(unseen);

      for (const story of unseen) {
        const ai = fresh.verdicts.get(story.id);
        if (ai !== undefined) {
          updates.set(story.id, {
            ai,
            attempts: 0,
            failedToPull: false,
            at: now,
          });
        } else if (!fresh.requestFailed.has(story.id)) {
          // The page could not be pulled, or the model answered but skipped
          // this story. Either way the story itself is the problem, so count
          // it against the retry cap. Failed model requests record nothing.
          updates.set(story.id, {
            ai: null,
            attempts: (stored.get(story.id)?.attempts ?? 0) + 1,
            failedToPull: fresh.failedToPull.has(story.id),
            at: now,
          });
        }
      }
    } catch (error) {
      // A total outage is not the story's fault. Record nothing, so an hour of
      // downtime cannot exhaust the retry cap for the whole front page.
      console.error("[feed] classification unavailable:", error);
      warning =
        "Classification is unavailable right now — unverified submissions were withheld.";
    }

    for (const [id, record] of updates) stored.set(id, record);
  }

  // If this request fails, the records are left alone and the next refresh asks
  // again without re-fetching the pages.
  const unpullable = stories.filter((story) =>
    needsTitleFallback(stored.get(story.id))
  );
  if (unpullable.length > 0) {
    try {
      for (const [id, ai] of await classifyByTitleOnly(unpullable)) {
        const record = stored.get(id);
        if (!record) continue;
        // failedToPull stays true: it marks the verdict as title-only.
        const judged = { ...record, ai, at: now };
        stored.set(id, judged);
        updates.set(id, judged);
      }
    } catch (error) {
      console.error("[feed] title fallback unavailable:", error);
    }
  }

  await store.write(updates);

  const withheld = stories.filter((story) => stored.get(story.id)?.ai == null);
  if (!warning && withheld.length > 0) {
    warning = `${withheld.length} of ${stories.length} submissions could not be fully classified and were withheld.`;
  }

  return {
    stories: stories.map((story) => ({
      ...story,
      ai: stored.get(story.id)?.ai ?? null,
      failedToPull: stored.get(story.id)?.failedToPull ?? false,
    })),
    fetchedAt: now,
    warning,
  };
}

/**
 * Cached feed. Concurrent callers share one refresh, and a window that ends in
 * a classification failure is still spent — the cap is honoured over freshness,
 * so unverified stories remain withheld until the next window.
 */
export async function getFeed(): Promise<Feed> {
  if (snapshot && Date.now() - snapshot.fetchedAt < TTL_MS) return snapshot;
  if (inFlight) return inFlight;

  inFlight = build()
    .then((feed) => {
      snapshot = feed;
      return feed;
    })
    .catch((error) => {
      if (snapshot) return snapshot; // serve stale rather than erroring out
      throw error;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}
