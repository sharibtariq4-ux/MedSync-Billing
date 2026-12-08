// Website › shared component (components › ai)
// What it does: Shows MedBot's reply text with simple formatting.
import { Fragment, type ReactNode } from "react";

/** **bold** and `code` inside one line. Everything else stays plain text. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={index} className="font-semibold">{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <code key={index} className="rounded bg-surface px-1 py-0.5 text-[0.85em]">{part.slice(1, -1)}</code>;
    return <Fragment key={index}>{part}</Fragment>;
  });
}

type Block = { kind: "p"; text: string } | { kind: "h"; text: string } | { kind: "ul"; items: string[] } | { kind: "ol"; items: string[] };

function blocks(text: string): Block[] {
  const result: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) result.push({ kind: "p", text: paragraph.join(" ") });
    paragraph = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    if (!line) {
      flush();
    } else if (bullet || numbered) {
      flush();
      const kind = bullet ? "ul" : "ol";
      const last = result[result.length - 1];
      const item = (bullet ?? numbered)![1];
      if (last && last.kind === kind) last.items.push(item);
      else result.push({ kind, items: [item] });
    } else if (heading) {
      flush();
      result.push({ kind: "h", text: heading[1] });
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return result;
}

/**
 * Renders MedBot's reply: paragraphs, headings, bullet and numbered lists, bold and
 * inline code. Built from React elements only (no HTML injection), so model output
 * can never add links, scripts or markup to the page.
 */
export default function ReplyText({ text }: { text: string }) {
  return (
    <div className="space-y-2.5 text-sm leading-6">
      {blocks(text).map((block, index) => {
        if (block.kind === "h") return <p key={index} className="font-semibold text-ink">{inline(block.text)}</p>;
        if (block.kind === "p") return <p key={index}>{inline(block.text)}</p>;
        const List = block.kind === "ul" ? "ul" : "ol";
        return (
          <List key={index} className={`space-y-1 pl-5 ${block.kind === "ul" ? "list-disc" : "list-decimal"}`}>
            {block.items.map((item, itemIndex) => <li key={itemIndex}>{inline(item)}</li>)}
          </List>
        );
      })}
    </div>
  );
}
