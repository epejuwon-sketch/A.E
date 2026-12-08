import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Assistant output is rendered as Markdown. Raw HTML is skipped and links are
 * restricted to safe protocols by react-markdown's default URL transform.
 */
function stripExecutableBlocks(content: string): string {
  return content
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
}

export function MarkdownMessage({ content }: { content: string }) {
  return (
    <div className="ae-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              {children}
            </a>
          ),
        }}
      >
        {stripExecutableBlocks(content)}
      </ReactMarkdown>
    </div>
  );
}
