import type { ClassifiedStory } from "./feed";

/** The reviewer's own answers to "is this AI?", by story id. */
export type HumanLabels = ReadonlyMap<string, boolean>;

function quote(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/**
 * Only stories the reviewer labelled are exported. Filling the gaps with the
 * classifier's verdicts would have the eval grade it against its own answers.
 */
export function buildEvalCsv(
  stories: ClassifiedStory[],
  labels: HumanLabels
): string {
  const rows = stories.flatMap((story) => {
    const isAi = labels.get(story.id);
    if (isAi === undefined) return [];
    return [
      [
        quote(story.id),
        quote(story.url),
        quote(story.title),
        // The site only shows stories that are not AI.
        String(!isAi),
      ].join(","),
    ];
  });

  return (
    ["story_id,story_url,story_title,include_on_unslop", ...rows].join("\r\n") +
    "\r\n"
  );
}
