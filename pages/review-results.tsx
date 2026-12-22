import Head from "next/head";
import { useState } from "react";
import type { GetServerSideProps, InferGetServerSidePropsType } from "next";
import { getFeed, type ClassifiedStory } from "@/lib/feed";
import { buildEvalCsv, shouldInclude } from "@/lib/eval-csv";

const HN = "https://news.ycombinator.com";

type Props = {
  stories: ClassifiedStory[];
  fetchedAt: number;
  warning: string | null;
};

function verdictLabel(ai: boolean | null): string {
  if (ai === null) return "UNCLASSIFIED";
  return ai ? "AI" : "NOT AI";
}

function verdictClass(ai: boolean | null): string {
  if (ai === null) return "verdict verdict-unknown";
  return ai ? "verdict verdict-ai" : "verdict verdict-not-ai";
}

export default function ReviewResults({
  stories,
  fetchedAt,
  warning,
}: InferGetServerSidePropsType<typeof getServerSideProps>) {
  // Stories start out as correct, so only the mistakes need a click.
  const [incorrect, setIncorrect] = useState<ReadonlySet<string>>(new Set());

  function toggle(id: string) {
    setIncorrect((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function downloadEval() {
    const blob = new Blob([buildEvalCsv(stories, incorrect)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `unslop-eval-${new Date(fetchedAt).toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Give the browser time to start reading the blob before releasing it.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <Head>
        <title>review results | unslop.news</title>
        <meta name="robots" content="noindex" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>

      <main className="review">
        <h1>review results</h1>
        <p>
          Checked means the story was classified correctly. Uncheck the ones
          that were not. Unclassified stories are hidden from the site, so
          uncheck those that should have been shown.
        </p>
        {warning ? <p className="notice">{warning}</p> : null}

        <table className="itemlist review-list">
          <thead>
            <tr>
              <th scope="col">correct?</th>
              <th scope="col">marked as</th>
              <th scope="col">story</th>
              <th scope="col">include on unslop</th>
            </tr>
          </thead>
          <tbody>
            {stories.map((story) => (
              <tr
                key={story.id}
                className={incorrect.has(story.id) ? "review-incorrect" : undefined}
              >
                <td>
                  <input
                    type="checkbox"
                    // Stop browsers restoring old ticks on reload, which would
                    // disagree with the state the CSV is built from.
                    autoComplete="off"
                    checked={!incorrect.has(story.id)}
                    onChange={() => toggle(story.id)}
                    aria-label={`Classified correctly: ${story.title}`}
                  />
                </td>
                <td>
                  <span className={verdictClass(story.ai)}>
                    {verdictLabel(story.ai)}
                  </span>
                  {story.failedToPull ? (
                    <div className="pull-failed">
                      failed to pull
                      {story.ai === null ? null : ", title only"}
                    </div>
                  ) : null}
                </td>
                <td>
                  <span className="titleline">
                    <a href={story.url} target="_blank" rel="noreferrer">
                      {story.title}
                    </a>
                    <span className="sitebit comhead">
                      {story.site ? ` (${story.site})` : null}{" "}
                      <a
                        href={`${HN}/item?id=${story.id}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        [thread]
                      </a>
                    </span>
                  </span>
                </td>
                <td>{shouldInclude(story, incorrect) ? "yes" : "no"}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <hr className="footdivider" />
        <p>
          {stories.length} stories, {incorrect.size} marked incorrect
        </p>
        <button type="button" onClick={downloadEval}>
          download eval
        </button>
      </main>
    </>
  );
}

export const getServerSideProps = (async ({ res }) => {
  const feed = await getFeed();

  res.setHeader(
    "Cache-Control",
    "public, s-maxage=1800, stale-while-revalidate=3600"
  );

  return {
    props: {
      stories: feed.stories,
      fetchedAt: feed.fetchedAt,
      warning: feed.warning,
    },
  };
}) satisfies GetServerSideProps<Props>;
