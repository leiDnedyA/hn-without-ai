import Head from "next/head";
import type { GetServerSideProps, InferGetServerSidePropsType } from "next";
import { getFeed, type ClassifiedStory } from "@/lib/feed";
import { buildEvalCsv } from "@/lib/eval-csv";
import { useHumanLabels } from "@/lib/use-human-labels";

const HN = "https://news.ycombinator.com";

type Props = {
  stories: ClassifiedStory[];
  fetchedAt: number;
  warning: string | null;
};

function verdictLabel(ai: boolean | null): string {
  if (ai === null) return "unclassified";
  return ai ? "yes" : "no";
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
  // Stories start out unlabelled, so a verdict nobody checked is never mistaken
  // for a human answer.
  const { labels, setLabel } = useHumanLabels();
  // Saved labels can include stories that have since left the front page.
  const labelledCount = stories.filter((story) => labels.has(story.id)).length;

  /** The reviewer and the classifier both gave an answer, and they differ. */
  function disagrees(story: ClassifiedStory): boolean {
    const human = labels.get(story.id);
    return human !== undefined && story.ai !== null && human !== story.ai;
  }

  function downloadEval() {
    const blob = new Blob([buildEvalCsv(stories, labels)], {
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
          Mark whether each story is AI. Rows where you and the classifier
          disagree are highlighted. Only the stories you mark are included in
          the downloaded eval. Your answers are saved in this browser.
        </p>
        {warning ? <p className="notice">{warning}</p> : null}

        <table className="itemlist review-list">
          <thead>
            <tr>
              <th scope="col">Is AI? (human)</th>
              <th scope="col">Is AI? (llm-classified)</th>
              <th scope="col">story</th>
            </tr>
          </thead>
          <tbody>
            {stories.map((story) => (
              <tr
                key={story.id}
                className={disagrees(story) ? "review-disagrees" : undefined}
              >
                <td>
                  <div
                    className="human-label"
                    role="radiogroup"
                    aria-label={`Is AI? ${story.title}`}
                  >
                    {[true, false].map((isAi) => (
                      <label key={String(isAi)}>
                        <input
                          type="radio"
                          name={`is-ai-${story.id}`}
                          // Stop browsers restoring old choices on reload, which
                          // would disagree with the state the CSV is built from.
                          autoComplete="off"
                          checked={labels.get(story.id) === isAi}
                          onChange={() => setLabel(story.id, isAi)}
                        />
                        {isAi ? "yes" : "no"}
                      </label>
                    ))}
                  </div>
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
              </tr>
            ))}
          </tbody>
        </table>

        <hr className="footdivider" />
        <p>
          {labelledCount} of {stories.length} stories labelled,{" "}
          {stories.filter(disagrees).length} disagreements
        </p>
        <button
          type="button"
          onClick={downloadEval}
          disabled={labelledCount === 0}
        >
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
