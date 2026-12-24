import "katex/contrib/mhchem";
import "katex/dist/katex.min.css";
import Markdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

const image = /^media:([0-9a-f-]{36})$/;
/** Addresses of the pictures in a question, so that they can be loaded before they are needed. */
export const picturesIn = (text: string) => [...text.matchAll(/\(media:([0-9a-f-]{36})\)/g)].map((m) => `/media/${m[1]}`);

/** Question text: Markdown, LaTeX between $ signs, and uploaded pictures only. No links, HTML or outside images. */
export function Content({ text }: { text: string }) {
  return (
    <div className="content">
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: "ignore" }]]}
        disallowedElements={["a", "h1", "h2", "h3", "h4", "h5", "h6", "input", "hr"]}
        unwrapDisallowed
        urlTransform={(url) => (image.test(url) ? url.replace(image, "/media/$1") : "")}
        components={{
          // Pictures come from our own signed-in route, which next/image cannot read.
          // eslint-disable-next-line @next/next/no-img-element
          img: ({ src, alt }) => (src ? <img src={src} alt={alt || "Picture for this question"} loading="lazy" /> : null),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
