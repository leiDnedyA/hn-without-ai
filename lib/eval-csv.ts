import type { ClassifiedStory } from "./feed";

/**
 * Whether a story belongs on the site, given the reviewer's corrections. The
 * site only shows stories marked non-AI, so an unclassified story counts as
 * excluded, and marking any story incorrect flips the outcome.
 */
export function shouldInclude(
  story: ClassifiedStory,
  incorrect: ReadonlySet<string>
): boolean {
  const shown = story.ai === false;
  return incorrect.has(story.id) ? !shown : shown;
}

function quote(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export function buildEvalCsv(
  stories: ClassifiedStory[],
  incorrect: ReadonlySet<string>
): string {
  const rows = stories.map((story) =>
    [
      quote(story.id),
      quote(story.url),
      quote(story.title),
      String(shouldInclude(story, incorrect)),
    ].join(",")
  );

  return (
    ["story_id,story_url,story_title,include_on_unslop", ...rows].join("\r\n") +
    "\r\n"
  );
}
