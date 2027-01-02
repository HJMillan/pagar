import type { HelpSection, HelpTopic } from "@/features/help/helpContent";

/** Lowercase and without accents, so «credito» finds «Crédito». */
function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function getTopicText({ title, keywords, blocks }: HelpTopic): string {
  const body = blocks.map((block) => {
    if (block.kind === "text") return block.text;
    return block.kind === "image" ? block.caption : block.items.join(" ");
  });
  return normalize([title, keywords ?? "", ...body].join(" ").replaceAll("**", ""));
}

/** Topics that contain every word of the query, grouped in their section. */
export function searchHelp(sections: readonly HelpSection[], query: string): HelpSection[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return sections
    .map((section) => ({
      ...section,
      topics: section.topics.filter((topic) => {
        const topicText = getTopicText(topic);
        return words.every((word) => topicText.includes(word));
      }),
    }))
    .filter((section) => section.topics.length > 0);
}
