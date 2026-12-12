import type { Extension as MarkdownExtension } from 'mdast-util-from-markdown';
import { codes } from 'micromark-util-symbol';
import type { Extension, State, Tokenizer } from 'micromark-util-types';
import type { Processor } from 'unified';

declare module 'micromark-util-types' {
  interface TokenTypeMap {
    agentMath: 'agentMath';
    agentMathLine: 'agentMathLine';
  }
}

// Recognize explicit TeX delimiters before Markdown consumes the escapes.
// Single dollars remain ordinary text for currency and shell examples.
const { backslash: slash, dollarSign: dollar } = codes;
const tokenize: Tokenizer = (effects, ok, nok) => {
  let marker: number;
  let close: number;
  let length = 0;
  const finish: State = code => {
    if (code !== close) return body(code);
    effects.consume(code);
    effects.exit('agentMathLine');
    effects.exit('agentMath');
    return ok;
  };
  const body: State = code => {
    if (code === null || ++length > 4096) return nok(code);
    // Micromark joins multiline text by the leaf token spanning each physical break.
    if (code === codes.carriageReturn || code === codes.lineFeed || code === codes.carriageReturnLineFeed) {
      effects.consume(code);
      effects.exit('agentMathLine');
      effects.enter('agentMathLine');
      return body;
    }
    effects.consume(code);
    return code === marker ? finish : body;
  };
  const open: State = code => {
    if (marker === dollar && code === dollar) close = dollar;
    else if (marker === slash && code === codes.leftParenthesis) close = codes.rightParenthesis;
    else if (marker === slash && code === codes.leftSquareBracket) close = codes.rightSquareBracket;
    else return nok(code);
    effects.consume(code);
    return body;
  };
  return code => {
    if (code === null) return nok(code);
    marker = code;
    effects.enter('agentMath');
    effects.enter('agentMathLine');
    effects.consume(code);
    return open;
  };
};

const mathSyntax: Extension = { text: { [slash]: { tokenize }, [dollar]: { tokenize } } };
const mathNodes: MarkdownExtension = {
  enter: {
    agentMath(token) {
      this.enter(
        {
          type: 'inlineCode',
          value: this.sliceSerialize(token),
          data: { hName: 'span', hProperties: { className: ['agent-math'] } },
        },
        token,
      );
    },
  },
  exit: {
    agentMath(token) {
      this.exit(token);
    },
  },
};

export function remarkAgentMath(this: Processor) {
  const data = this.data();
  (data.micromarkExtensions ??= []).push(mathSyntax);
  (data.fromMarkdownExtensions ??= []).push(mathNodes);
}
