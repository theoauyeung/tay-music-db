import katex from 'katex'
import 'katex/dist/katex.min.css'

/** Typeset on the server, with MathML for screen readers. No script reaches the browser. */
export function Formula({ tex, block }: { tex: string; block?: boolean }) {
  return <span dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { displayMode: block, throwOnError: true, strict: 'error' }) }} />
}
