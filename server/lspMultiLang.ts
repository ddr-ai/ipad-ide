import {
  CompletionItem,
  CompletionItemKind,
  Diagnostic,
  DiagnosticSeverity,
  Hover,
  Location,
  MarkupKind,
  Position,
  Range,
  TextEdit,
} from 'vscode-languageserver-types';

export type ExtendedLspLanguage = 'rust' | 'cpp' | 'python' | 'go' | 'php' | 'lua';

export interface MultiLangDoc {
  uri: string;
  relPath: string;
  languageId: string;
  text: string;
}

interface IndexedSymbol {
  name: string;
  kind: CompletionItemKind;
  detail: string;
  uri: string;
  range: Range;
}

interface BuiltinEntry {
  label: string;
  kind: CompletionItemKind;
  detail: string;
  doc: string;
  insertText?: string;
}

export function resolveExtendedLanguage(
  relPath: string,
  languageId: string
): ExtendedLspLanguage | null {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.rs') || languageId === 'rust') return 'rust';
  if (
    lower.endsWith('.cpp') ||
    lower.endsWith('.cc') ||
    lower.endsWith('.cxx') ||
    lower.endsWith('.c') ||
    lower.endsWith('.h') ||
    lower.endsWith('.hpp') ||
    lower.endsWith('.hh') ||
    lower.endsWith('.hxx') ||
    languageId === 'cpp' ||
    languageId === 'c'
  ) {
    return 'cpp';
  }
  if (
    lower.endsWith('.py') ||
    lower.endsWith('.pyw') ||
    lower.endsWith('.pyi') ||
    languageId === 'python'
  ) {
    return 'python';
  }
  if (lower.endsWith('.go') || languageId === 'go') return 'go';
  if (lower.endsWith('.php') || lower.endsWith('.phtml') || languageId === 'php') {
    return 'php';
  }
  if (lower.endsWith('.lua') || languageId === 'lua') return 'lua';
  return null;
}

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function offsetToPosition(text: string, offset: number): Position {
  const clamped = Math.max(0, Math.min(offset, text.length));
  const starts = computeLineStarts(text);
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (starts[mid] <= clamped) low = mid + 1;
    else high = mid - 1;
  }
  const line = Math.max(0, high);
  return { line, character: clamped - starts[line] };
}

function positionToOffset(text: string, pos: Position): number {
  const starts = computeLineStarts(text);
  const line = Math.max(0, Math.min(pos.line, starts.length - 1));
  const lineStart = starts[line];
  const nextLineStart = line + 1 < starts.length ? starts[line + 1] - 1 : text.length;
  return Math.max(lineStart, Math.min(lineStart + Math.max(0, pos.character), nextLineStart));
}

function fullRange(text: string): Range {
  return {
    start: { line: 0, character: 0 },
    end: offsetToPosition(text, text.length),
  };
}

function extractWordAtPosition(
  text: string,
  pos: Position,
  allowDollarAndColon = false
): { word: string; range: Range } | null {
  const offset = positionToOffset(text, pos);
  const isWordChar = (ch: string) =>
    allowDollarAndColon ? /[a-zA-Z0-9_:$!.]/.test(ch) : /[a-zA-Z0-9_!.]/.test(ch);
  let start = offset;
  let end = offset;
  while (start > 0 && isWordChar(text[start - 1])) start--;
  while (end < text.length && isWordChar(text[end])) end++;
  if (start === end) return null;
  return {
    word: text.slice(start, end),
    range: {
      start: offsetToPosition(text, start),
      end: offsetToPosition(text, end),
    },
  };
}

const BUILTINS: Record<ExtendedLspLanguage, BuiltinEntry[]> = {
  rust: [
    { label: 'fn', kind: CompletionItemKind.Keyword, detail: 'fn name(args) -> Ret { }', doc: 'Declare a Rust function.' },
    { label: 'let', kind: CompletionItemKind.Keyword, detail: 'let [mut] name = value;', doc: 'Bind an immutable or mutable variable.' },
    { label: 'mut', kind: CompletionItemKind.Keyword, detail: 'mutable binding/reference', doc: 'Marks a binding or reference as mutable.' },
    { label: 'struct', kind: CompletionItemKind.Keyword, detail: 'struct Name { ... }', doc: 'Define a custom product data type.' },
    { label: 'enum', kind: CompletionItemKind.Keyword, detail: 'enum Name { ... }', doc: 'Define an algebraic sum type.' },
    { label: 'impl', kind: CompletionItemKind.Keyword, detail: 'impl Type { ... }', doc: 'Implement inherent methods or traits for a type.' },
    { label: 'trait', kind: CompletionItemKind.Keyword, detail: 'trait Name { ... }', doc: 'Define shared behavior across types.' },
    { label: 'match', kind: CompletionItemKind.Keyword, detail: 'match expr { ... }', doc: 'Exhaustive pattern matching expression.' },
    { label: 'pub', kind: CompletionItemKind.Keyword, detail: 'public visibility', doc: 'Expose an item outside the current module.' },
    { label: 'async', kind: CompletionItemKind.Keyword, detail: 'async fn / block', doc: 'Create an asynchronous Future.' },
    { label: 'await', kind: CompletionItemKind.Keyword, detail: 'future.await', doc: 'Suspend until a Future resolves.' },
    { label: 'println!', kind: CompletionItemKind.Function, detail: 'macro_rules! println!', doc: 'Print formatted text to stdout with a newline.', insertText: 'println!("")' },
    { label: 'format!', kind: CompletionItemKind.Function, detail: 'macro_rules! format!', doc: 'Create a formatted String.' },
    { label: 'vec!', kind: CompletionItemKind.Function, detail: 'macro_rules! vec!', doc: 'Construct a Vec<T> from elements.' },
    { label: 'Vec', kind: CompletionItemKind.Struct, detail: 'std::vec::Vec<T>', doc: 'Contiguous growable array type.' },
    { label: 'String', kind: CompletionItemKind.Struct, detail: 'std::string::String', doc: 'UTF-8 encoded, growable heap string.' },
    { label: 'Option', kind: CompletionItemKind.Enum, detail: 'enum Option<T> { Some(T), None }', doc: 'Represents an optional value.' },
    { label: 'Result', kind: CompletionItemKind.Enum, detail: 'enum Result<T, E> { Ok(T), Err(E) }', doc: 'Represents success (Ok) or failure (Err).' },
    { label: 'HashMap', kind: CompletionItemKind.Struct, detail: 'std::collections::HashMap<K, V>', doc: 'Hash map collection.' },
    { label: 'Box', kind: CompletionItemKind.Struct, detail: 'std::boxed::Box<T>', doc: 'Heap-allocated smart pointer.' },
  ],
  cpp: [
    { label: '#include', kind: CompletionItemKind.Keyword, detail: '#include <header>', doc: 'Include a C/C++ header file.' },
    { label: 'int', kind: CompletionItemKind.Keyword, detail: 'primitive signed integer', doc: 'Standard signed integer type.' },
    { label: 'double', kind: CompletionItemKind.Keyword, detail: '64-bit floating-point', doc: 'Double-precision floating point type.' },
    { label: 'auto', kind: CompletionItemKind.Keyword, detail: 'type deduction', doc: 'Deduce variable or return type from initializer.' },
    { label: 'const', kind: CompletionItemKind.Keyword, detail: 'const qualifier', doc: 'Mark a value or method as read-only.' },
    { label: 'constexpr', kind: CompletionItemKind.Keyword, detail: 'compile-time constant', doc: 'Evaluate expression or function at compile time.' },
    { label: 'class', kind: CompletionItemKind.Keyword, detail: 'class Name { ... };', doc: 'Declare a C++ class.' },
    { label: 'struct', kind: CompletionItemKind.Keyword, detail: 'struct Name { ... };', doc: 'Declare a C/C++ struct (public members by default).' },
    { label: 'template', kind: CompletionItemKind.Keyword, detail: 'template <typename T>', doc: 'Declare a generic class or function template.' },
    { label: 'namespace', kind: CompletionItemKind.Keyword, detail: 'namespace name { ... }', doc: 'Group declarations into a named scope.' },
    { label: 'std::vector', kind: CompletionItemKind.Class, detail: 'template<class T> std::vector<T>', doc: 'Dynamic contiguous sequence container.' },
    { label: 'std::string', kind: CompletionItemKind.Class, detail: 'std::basic_string<char>', doc: 'Standard mutable string class.' },
    { label: 'std::cout', kind: CompletionItemKind.Variable, detail: 'std::ostream std::cout', doc: 'Standard output character stream.' },
    { label: 'std::endl', kind: CompletionItemKind.Function, detail: 'stream manipulator', doc: 'Insert newline and flush output stream.' },
    { label: 'std::map', kind: CompletionItemKind.Class, detail: 'std::map<Key, T>', doc: 'Ordered associative key-value container.' },
    { label: 'std::unordered_map', kind: CompletionItemKind.Class, detail: 'std::unordered_map<Key, T>', doc: 'Hash-table associative container.' },
    { label: 'std::unique_ptr', kind: CompletionItemKind.Class, detail: 'std::unique_ptr<T>', doc: 'Exclusive-ownership smart pointer.' },
    { label: 'std::shared_ptr', kind: CompletionItemKind.Class, detail: 'std::shared_ptr<T>', doc: 'Reference-counted smart pointer.' },
    { label: 'nullptr', kind: CompletionItemKind.Constant, detail: 'std::nullptr_t', doc: 'Type-safe null pointer literal.' },
  ],
  python: [
    { label: 'def', kind: CompletionItemKind.Keyword, detail: 'def name(args):', doc: 'Define a Python function.' },
    { label: 'async', kind: CompletionItemKind.Keyword, detail: 'async def / for / with', doc: 'Define a coroutine or asynchronous block.' },
    { label: 'await', kind: CompletionItemKind.Keyword, detail: 'await expr', doc: 'Await an awaitable coroutine or Future.' },
    { label: 'class', kind: CompletionItemKind.Keyword, detail: 'class Name(Base):', doc: 'Define a Python class.' },
    { label: 'import', kind: CompletionItemKind.Keyword, detail: 'import module', doc: 'Import a Python module.' },
    { label: 'from', kind: CompletionItemKind.Keyword, detail: 'from module import name', doc: 'Import specific symbols from a module.' },
    { label: 'return', kind: CompletionItemKind.Keyword, detail: 'return value', doc: 'Return a value from a function.' },
    { label: 'elif', kind: CompletionItemKind.Keyword, detail: 'elif condition:', doc: 'Conditional else-if branch.' },
    { label: 'lambda', kind: CompletionItemKind.Keyword, detail: 'lambda args: expr', doc: 'Create an anonymous inline function.' },
    { label: 'with', kind: CompletionItemKind.Keyword, detail: 'with ctx as var:', doc: 'Context manager resource block.' },
    { label: 'print', kind: CompletionItemKind.Function, detail: 'def print(*values, sep=" ", end="\\n") -> None', doc: 'Print objects to the text stream.' },
    { label: 'len', kind: CompletionItemKind.Function, detail: 'def len(obj: Sized) -> int', doc: 'Return the number of items in a container.' },
    { label: 'range', kind: CompletionItemKind.Function, detail: 'class range(start, stop[, step])', doc: 'Immutable sequence of numbers.' },
    { label: 'enumerate', kind: CompletionItemKind.Function, detail: 'enumerate(iterable, start=0)', doc: 'Yield (index, item) pairs from an iterable.' },
    { label: 'zip', kind: CompletionItemKind.Function, detail: 'zip(*iterables)', doc: 'Aggregate elements from each iterable.' },
    { label: 'isinstance', kind: CompletionItemKind.Function, detail: 'isinstance(obj, class_or_tuple) -> bool', doc: 'Check if an object is an instance of a type.' },
    { label: 'dict', kind: CompletionItemKind.Class, detail: 'class dict(**kwargs)', doc: 'Built-in hash map / dictionary type.' },
    { label: 'list', kind: CompletionItemKind.Class, detail: 'class list(iterable)', doc: 'Built-in mutable sequence type.' },
    { label: 'set', kind: CompletionItemKind.Class, detail: 'class set(iterable)', doc: 'Unordered collection of unique elements.' },
    { label: 'True', kind: CompletionItemKind.Constant, detail: 'bool', doc: 'Boolean true constant.' },
    { label: 'False', kind: CompletionItemKind.Constant, detail: 'bool', doc: 'Boolean false constant.' },
    { label: 'None', kind: CompletionItemKind.Constant, detail: 'NoneType', doc: 'Sole value of NoneType representing absence of a value.' },
  ],
  go: [
    { label: 'package', kind: CompletionItemKind.Keyword, detail: 'package main', doc: 'Declare the package name for this Go source file.' },
    { label: 'import', kind: CompletionItemKind.Keyword, detail: 'import "fmt"', doc: 'Import packages into scope.' },
    { label: 'func', kind: CompletionItemKind.Keyword, detail: 'func Name(args) Ret { }', doc: 'Declare a Go function or method.' },
    { label: 'type', kind: CompletionItemKind.Keyword, detail: 'type Name struct { }', doc: 'Declare a named type, struct, or interface.' },
    { label: 'struct', kind: CompletionItemKind.Keyword, detail: 'struct { ... }', doc: 'Composite data record type.' },
    { label: 'interface', kind: CompletionItemKind.Keyword, detail: 'interface { ... }', doc: 'Define a method set interface.' },
    { label: 'defer', kind: CompletionItemKind.Keyword, detail: 'defer fn()', doc: 'Schedule a call to run when the surrounding function returns.' },
    { label: 'go', kind: CompletionItemKind.Keyword, detail: 'go fn()', doc: 'Launch a concurrent goroutine.' },
    { label: 'chan', kind: CompletionItemKind.Keyword, detail: 'chan T', doc: 'Typed concurrency channel.' },
    { label: 'select', kind: CompletionItemKind.Keyword, detail: 'select { case ... }', doc: 'Wait on multiple channel operations.' },
    { label: 'range', kind: CompletionItemKind.Keyword, detail: 'for k, v := range collection', doc: 'Iterate over slices, maps, strings, or channels.' },
    { label: 'fmt.Println', kind: CompletionItemKind.Function, detail: 'func fmt.Println(a ...any) (n int, err error)', doc: 'Format using default formats and write to standard output.' },
    { label: 'fmt.Printf', kind: CompletionItemKind.Function, detail: 'func fmt.Printf(format string, a ...any) (n int, err error)', doc: 'Format according to a format specifier and write to stdout.' },
    { label: 'fmt.Sprintf', kind: CompletionItemKind.Function, detail: 'func fmt.Sprintf(format string, a ...any) string', doc: 'Format and return the resulting string.' },
    { label: 'make', kind: CompletionItemKind.Function, detail: 'func make(t Type, size ...IntegerType) Type', doc: 'Allocate and initialize a slice, map, or channel.' },
    { label: 'append', kind: CompletionItemKind.Function, detail: 'func append(slice []Type, elems ...Type) []Type', doc: 'Append elements to the end of a slice.' },
    { label: 'len', kind: CompletionItemKind.Function, detail: 'func len(v Type) int', doc: 'Return length of a string, slice, array, map, or channel.' },
    { label: 'errors.New', kind: CompletionItemKind.Function, detail: 'func errors.New(text string) error', doc: 'Return an error that formats as the given text.' },
    { label: 'nil', kind: CompletionItemKind.Constant, detail: 'zero value for pointers/slices/maps/interfaces', doc: 'Predeclared nil identifier.' },
  ],
  php: [
    { label: '<?php', kind: CompletionItemKind.Keyword, detail: 'PHP opening tag', doc: 'Begin a PHP code block.' },
    { label: 'function', kind: CompletionItemKind.Keyword, detail: 'function name($arg): Ret { }', doc: 'Declare a PHP function or method.' },
    { label: 'class', kind: CompletionItemKind.Keyword, detail: 'class Name { }', doc: 'Declare a PHP class.' },
    { label: 'namespace', kind: CompletionItemKind.Keyword, detail: 'namespace App\\Core;', doc: 'Declare the namespace for symbols in this file.' },
    { label: 'foreach', kind: CompletionItemKind.Keyword, detail: 'foreach ($items as $k => $v) { }', doc: 'Iterate over arrays and Traversable objects.' },
    { label: 'match', kind: CompletionItemKind.Keyword, detail: 'match ($val) { ... }', doc: 'Strict identity match expression.' },
    { label: 'echo', kind: CompletionItemKind.Function, detail: 'echo(string ...$expressions): void', doc: 'Output one or more strings.' },
    { label: 'count', kind: CompletionItemKind.Function, detail: 'count(Countable|array $value): int', doc: 'Count all elements in an array or Countable object.' },
    { label: 'json_encode', kind: CompletionItemKind.Function, detail: 'json_encode(mixed $value, int $flags = 0): string|false', doc: 'Encode a value to a JSON string.' },
    { label: 'json_decode', kind: CompletionItemKind.Function, detail: 'json_decode(string $json, ?bool $associative = null): mixed', doc: 'Decode a JSON string.' },
    { label: 'array_map', kind: CompletionItemKind.Function, detail: 'array_map(?callable $callback, array $array): array', doc: 'Apply callback to every element of arrays.' },
    { label: 'array_filter', kind: CompletionItemKind.Function, detail: 'array_filter(array $array, ?callable $callback = null): array', doc: 'Filter elements of an array using a callback.' },
    { label: 'str_contains', kind: CompletionItemKind.Function, detail: 'str_contains(string $haystack, string $needle): bool', doc: 'Determine if a string contains a given substring.' },
    { label: 'preg_match', kind: CompletionItemKind.Function, detail: 'preg_match(string $pattern, string $subject): int|false', doc: 'Perform a regular expression match.' },
    { label: 'explode', kind: CompletionItemKind.Function, detail: 'explode(string $separator, string $string): array', doc: 'Split a string by a separator.' },
    { label: 'implode', kind: CompletionItemKind.Function, detail: 'implode(string $separator, array $array): string', doc: 'Join array elements with a string.' },
    { label: 'var_dump', kind: CompletionItemKind.Function, detail: 'var_dump(mixed ...$values): void', doc: 'Dump structured information about expressions.' },
  ],
  lua: [
    { label: 'local', kind: CompletionItemKind.Keyword, detail: 'local name = value', doc: 'Declare a lexically scoped local variable or function.' },
    { label: 'function', kind: CompletionItemKind.Keyword, detail: 'function name(args) ... end', doc: 'Define a Lua function.' },
    { label: 'end', kind: CompletionItemKind.Keyword, detail: 'end', doc: 'Close a function, if, for, while, or do block.' },
    { label: 'then', kind: CompletionItemKind.Keyword, detail: 'if cond then ... end', doc: 'Begin the body of an if/elseif branch.' },
    { label: 'elseif', kind: CompletionItemKind.Keyword, detail: 'elseif cond then', doc: 'Conditional branch inside an if statement.' },
    { label: 'repeat', kind: CompletionItemKind.Keyword, detail: 'repeat ... until cond', doc: 'Post-tested loop closed with until.' },
    { label: 'until', kind: CompletionItemKind.Keyword, detail: 'until cond', doc: 'Terminate a repeat loop when condition is true.' },
    { label: 'pairs', kind: CompletionItemKind.Function, detail: 'pairs(t: table) -> iterator', doc: 'Iterate over all key-value pairs in a table.' },
    { label: 'ipairs', kind: CompletionItemKind.Function, detail: 'ipairs(t: table) -> iterator', doc: 'Iterate over sequential integer keys 1..#t in a table.' },
    { label: 'print', kind: CompletionItemKind.Function, detail: 'print(...: any)', doc: 'Print values to standard output.' },
    { label: 'require', kind: CompletionItemKind.Function, detail: 'require(modname: string) -> any', doc: 'Load and cache a Lua module.' },
    { label: 'pcall', kind: CompletionItemKind.Function, detail: 'pcall(f, ...) -> (ok: boolean, ...)', doc: 'Call a function in protected mode, catching errors.' },
    { label: 'tonumber', kind: CompletionItemKind.Function, detail: 'tonumber(e [, base]) -> number?', doc: 'Convert a string or number to a number.' },
    { label: 'tostring', kind: CompletionItemKind.Function, detail: 'tostring(v: any) -> string', doc: 'Convert any value to a string.' },
    { label: 'table.insert', kind: CompletionItemKind.Function, detail: 'table.insert(list, [pos,] value)', doc: 'Insert an element into a sequence table.' },
    { label: 'table.concat', kind: CompletionItemKind.Function, detail: 'table.concat(list [, sep [, i [, j]]]) -> string', doc: 'Concatenate string elements in a table.' },
    { label: 'string.format', kind: CompletionItemKind.Function, detail: 'string.format(fmt: string, ...) -> string', doc: 'Return a printf-style formatted string.' },
    { label: 'math.floor', kind: CompletionItemKind.Function, detail: 'math.floor(x: number) -> integer', doc: 'Return the largest integer less than or equal to x.' },
    { label: 'nil', kind: CompletionItemKind.Constant, detail: 'nil', doc: 'Represents absence of a useful value.' },
  ],
};

function scanDelimiters(
  text: string,
  lang: ExtendedLspLanguage,
  source: string
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const stack: Array<{ open: string; expected: string; offset: number }> = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closingToOpen: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  let inLineComment = false;
  let inBlockComment = false;
  let blockCommentStart = 0;
  let inString: string | null = null;
  let inTripleQuote: string | null = null;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }

    if (inBlockComment) {
      if (lang === 'lua') {
        if (ch === ']' && next === ']') {
          inBlockComment = false;
          i++;
        }
      } else if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (inTripleQuote) {
      if (text.slice(i, i + 3) === inTripleQuote) {
        inTripleQuote = null;
        i += 2;
      }
      continue;
    }

    if (inString) {
      if (ch === '\\' && inString !== '`') {
        i++;
        continue;
      }
      if (ch === inString) {
        inString = null;
      }
      continue;
    }

    // Comments
    if (lang === 'python') {
      if (ch === '#') {
        inLineComment = true;
        continue;
      }
      if ((ch === '"' || ch === "'") && text.slice(i, i + 3) === ch.repeat(3)) {
        inTripleQuote = ch.repeat(3);
        i += 2;
        continue;
      }
    } else if (lang === 'lua') {
      if (ch === '-' && next === '-') {
        if (text.slice(i + 2, i + 4) === '[[') {
          inBlockComment = true;
          blockCommentStart = i;
          i += 3;
        } else {
          inLineComment = true;
          i++;
        }
        continue;
      }
    } else {
      if (ch === '/' && next === '/') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        blockCommentStart = i;
        i++;
        continue;
      }
      if (lang === 'php' && ch === '#') {
        inLineComment = true;
        continue;
      }
    }

    // Strings
    if (ch === '"' || (ch === "'" && lang !== 'rust') || (ch === '`' && lang === 'go')) {
      inString = ch;
      continue;
    }
    // Rust char literal or lifetime heuristic: only skip quoted char literal `'a'`
    if (lang === 'rust' && ch === "'" && text[i + 1] !== undefined) {
      if (text[i + 1] === '\\' && text[i + 3] === "'") {
        i += 3;
        continue;
      }
      if (text[i + 2] === "'") {
        i += 2;
        continue;
      }
    }

    if (pairs[ch]) {
      stack.push({ open: ch, expected: pairs[ch], offset: i });
    } else if (closingToOpen[ch]) {
      const top = stack[stack.length - 1];
      if (!top) {
        diagnostics.push({
          range: {
            start: offsetToPosition(text, i),
            end: offsetToPosition(text, i + 1),
          },
          severity: DiagnosticSeverity.Error,
          source,
          message: `Unexpected closing "${ch}"`,
        });
      } else if (top.expected !== ch) {
        diagnostics.push({
          range: {
            start: offsetToPosition(text, i),
            end: offsetToPosition(text, i + 1),
          },
          severity: DiagnosticSeverity.Error,
          source,
          message: `Expected "${top.expected}" before "${ch}"`,
        });
      } else {
        stack.pop();
      }
    }
  }

  if (inBlockComment) {
    diagnostics.push({
      range: {
        start: offsetToPosition(text, blockCommentStart),
        end: offsetToPosition(text, Math.min(text.length, blockCommentStart + 2)),
      },
      severity: DiagnosticSeverity.Error,
      source,
      message: lang === 'lua' ? 'Unclosed Lua block comment "--[["' : 'Unclosed block comment "/*"',
    });
  }

  for (const item of stack) {
    diagnostics.push({
      range: {
        start: offsetToPosition(text, item.offset),
        end: offsetToPosition(text, item.offset + 1),
      },
      severity: DiagnosticSeverity.Error,
      source,
      message: `Unclosed "${item.open}"`,
    });
  }

  return diagnostics;
}

function getPythonExtraDiagnostics(text: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const lines = text.split('\n');
  let parenDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const leading = raw.match(/^[ \t]*/)?.[0] || '';
    if (leading.includes('\t') && leading.includes(' ')) {
      diagnostics.push({
        range: {
          start: { line: i, character: 0 },
          end: { line: i, character: leading.length },
        },
        severity: DiagnosticSeverity.Error,
        source: 'python-lsp',
        message: 'Inconsistent use of tabs and spaces in indentation',
      });
    }

    const strippedComment = raw.replace(/#.*$/, '').trimEnd();
    const trimmed = strippedComment.trim();
    if (!trimmed) continue;

    if (
      parenDepth === 0 &&
      /^(async\s+def|def|class|if|elif|else|for|async\s+for|while|try|except|finally|with|async\s+with)\b/.test(
        trimmed
      )
    ) {
      // Check balanced parens on this line before demanding trailing colon
      let lineParens = 0;
      for (const ch of strippedComment) {
        if (ch === '(' || ch === '[' || ch === '{') lineParens++;
        else if (ch === ')' || ch === ']' || ch === '}') lineParens--;
      }
      if (lineParens <= 0 && !trimmed.endsWith(':') && !trimmed.endsWith('\\')) {
        diagnostics.push({
          range: {
            start: { line: i, character: Math.max(0, strippedComment.length - 1) },
            end: { line: i, character: strippedComment.length },
          },
          severity: DiagnosticSeverity.Error,
          source: 'python-lsp',
          message: 'Expected ":" at end of block header',
        });
      }
    }

    for (const ch of strippedComment) {
      if (ch === '(' || ch === '[' || ch === '{') parenDepth++;
      else if (ch === ')' || ch === ']' || ch === '}') parenDepth = Math.max(0, parenDepth - 1);
    }
  }
  return diagnostics;
}

function getLuaBlockDiagnostics(text: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  // Strip comments and strings while preserving line/column positions
  const cleaned = text
    .replace(/--\[\[[\s\S]*?\]\]/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/--[^\n]*/g, (m) => ' '.repeat(m.length))
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (m) => ' '.repeat(m.length));

  const stack: Array<{ kw: string; offset: number; len: number }> = [];
  const tokenRe = /\b(function|then|do|repeat|until|end)\b/g;
  let m: RegExpExecArray | null;
  let lastLineChecked = -1;

  // Note: `if ... then` opens a block with `then`; `for/while ... do` opens with `do`;
  // avoid double counting `do` on `for`/`while` by checking only `function`, `then`, `do` when not preceded by same-line `for`/`while`? Actually in Lua `for i=1,10 do` has NO `then`, only `do`, and `if a then` has NO `do`, only `then`! The only case with `do` alone is `do ... end` or `for/while ... do ... end` — each has exactly ONE `end`!
  while ((m = tokenRe.exec(cleaned)) !== null) {
    const kw = m[1];
    if (kw === 'function' || kw === 'then' || kw === 'do' || kw === 'repeat') {
      // Avoid `else`? Not in regex. What about `elseif ... then`? `elseif` has `then` that replaces `if`, not a new `end`!
      if (kw === 'then') {
        const lineStart = cleaned.lastIndexOf('\n', m.index) + 1;
        const linePrefix = cleaned.slice(lineStart, m.index);
        if (/\belseif\b/.test(linePrefix)) {
          continue;
        }
      }
      if (lastLineChecked === m.index) continue;
      lastLineChecked = m.index;
      stack.push({ kw, offset: m.index, len: kw.length });
    } else if (kw === 'end') {
      const top = stack[stack.length - 1];
      if (!top || top.kw === 'repeat') {
        diagnostics.push({
          range: {
            start: offsetToPosition(text, m.index),
            end: offsetToPosition(text, m.index + kw.length),
          },
          severity: DiagnosticSeverity.Error,
          source: 'lua-lsp',
          message: 'Unexpected "end" with no matching block opener',
        });
      } else {
        stack.pop();
      }
    } else if (kw === 'until') {
      const top = stack[stack.length - 1];
      if (!top || top.kw !== 'repeat') {
        diagnostics.push({
          range: {
            start: offsetToPosition(text, m.index),
            end: offsetToPosition(text, m.index + kw.length),
          },
          severity: DiagnosticSeverity.Error,
          source: 'lua-lsp',
          message: 'Unexpected "until" without matching "repeat"',
        });
      } else {
        stack.pop();
      }
    }
  }

  for (const unclosed of stack) {
    diagnostics.push({
      range: {
        start: offsetToPosition(text, unclosed.offset),
        end: offsetToPosition(text, unclosed.offset + unclosed.len),
      },
      severity: DiagnosticSeverity.Error,
      source: 'lua-lsp',
      message:
        unclosed.kw === 'repeat'
          ? 'Unclosed "repeat" loop (expected "until")'
          : `Unclosed "${unclosed.kw}" block (expected "end")`,
    });
  }

  return diagnostics;
}

function getCppDirectiveDiagnostics(text: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const stack: Array<{ dir: string; line: number; len: number }> = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^#\s*(if|ifdef|ifndef)\b/.test(trimmed)) {
      stack.push({ dir: trimmed.split(/\s+/)[0], line: i, len: trimmed.length });
    } else if (/^#\s*endif\b/.test(trimmed)) {
      if (stack.length === 0) {
        diagnostics.push({
          range: { start: { line: i, character: 0 }, end: { line: i, character: lines[i].length } },
          severity: DiagnosticSeverity.Error,
          source: 'cpp-lsp',
          message: 'Unexpected #endif without matching #if/#ifdef/#ifndef',
        });
      } else {
        stack.pop();
      }
    }
  }
  for (const item of stack) {
    diagnostics.push({
      range: { start: { line: item.line, character: 0 }, end: { line: item.line, character: item.len } },
      severity: DiagnosticSeverity.Error,
      source: 'cpp-lsp',
      message: `Unclosed ${item.dir} directive (missing #endif)`,
    });
  }
  return diagnostics;
}

export function getMultiLangDiagnostics(
  doc: MultiLangDoc,
  lang: ExtendedLspLanguage
): Diagnostic[] {
  const source = `${lang}-lsp`;
  const diagnostics = scanDelimiters(doc.text, lang, source);

  if (lang === 'python') {
    diagnostics.push(...getPythonExtraDiagnostics(doc.text));
  } else if (lang === 'lua') {
    diagnostics.push(...getLuaBlockDiagnostics(doc.text));
  } else if (lang === 'cpp') {
    diagnostics.push(...getCppDirectiveDiagnostics(doc.text));
  } else if (lang === 'go') {
    if (doc.text.trim() && !/^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*package\s+[a-zA-Z_]\w*/.test(doc.text)) {
      diagnostics.push({
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
        severity: DiagnosticSeverity.Warning,
        source,
        message: 'Go source files should start with a package declaration (e.g. package main)',
      });
    }
  } else if (lang === 'php') {
    if (doc.text.trim() && !/<\?(?:php|=)/i.test(doc.text)) {
      diagnostics.push({
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
        severity: DiagnosticSeverity.Warning,
        source,
        message: 'PHP file is missing an opening "<?php" tag',
      });
    }
  }

  return diagnostics.slice(0, 80);
}

function indexSymbolsForDoc(doc: MultiLangDoc, lang: ExtendedLspLanguage): IndexedSymbol[] {
  const symbols: IndexedSymbol[] = [];
  const lines = doc.text.split('\n');

  const add = (name: string, kind: CompletionItemKind, detail: string, lineIdx: number, col: number) => {
    symbols.push({
      name,
      kind,
      detail,
      uri: doc.uri,
      range: {
        start: { line: lineIdx, character: col },
        end: { line: lineIdx, character: col + name.length },
      },
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (lang === 'rust') {
      let m = trimmed.match(/^(?:pub\s+)?(?:async\s+)?fn\s+([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Function, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      m = trimmed.match(/^(?:pub\s+)?struct\s+([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Struct, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      m = trimmed.match(/^(?:pub\s+)?enum\s+([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Enum, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      m = trimmed.match(/^(?:pub\s+)?trait\s+([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Interface, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      m = trimmed.match(/^let\s+(?:mut\s+)?([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Variable, trimmed, i, line.indexOf(m[1]));
    } else if (lang === 'cpp') {
      let m = trimmed.match(/^(?:class|struct)\s+([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Class, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      m = trimmed.match(/^namespace\s+([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Module, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      m = trimmed.match(/^#define\s+([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Constant, trimmed, i, line.indexOf(m[1]));
      m = trimmed.match(/^(?:[\w:<>*&\s]+)\s+([a-zA-Z_]\w*)\s*\([^;]*\)\s*(?:const\s*)?(?:\{|$)/);
      if (m && !['if', 'for', 'while', 'switch', 'catch'].includes(m[1])) {
        add(m[1], CompletionItemKind.Function, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      }
    } else if (lang === 'python') {
      let m = trimmed.match(/^(?:async\s+)?def\s+([a-zA-Z_]\w*)\s*\(/);
      if (m) add(m[1], CompletionItemKind.Function, trimmed.replace(/:$/, ''), i, line.indexOf(m[1]));
      m = trimmed.match(/^class\s+([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Class, trimmed.replace(/:$/, ''), i, line.indexOf(m[1]));
      m = line.match(/^([a-zA-Z_]\w*)\s*(?::[^=]+)?=\s*/);
      if (m) add(m[1], CompletionItemKind.Variable, trimmed, i, 0);
    } else if (lang === 'go') {
      let m = trimmed.match(/^func\s+(?:\([^)]+\)\s*)?([a-zA-Z_]\w*)\s*\(/);
      if (m) add(m[1], CompletionItemKind.Function, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      m = trimmed.match(/^type\s+([a-zA-Z_]\w*)\s+(struct|interface|\S+)/);
      if (m) add(m[1], m[2] === 'interface' ? CompletionItemKind.Interface : CompletionItemKind.Struct, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      m = trimmed.match(/^(?:var|const)\s+([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Variable, trimmed, i, line.indexOf(m[1]));
    } else if (lang === 'php') {
      let m = trimmed.match(/^(?:public\s+|private\s+|protected\s+|static\s+)*function\s+([a-zA-Z_]\w*)\s*\(/);
      if (m) add(m[1], CompletionItemKind.Function, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      m = trimmed.match(/^(?:class|interface|trait)\s+([a-zA-Z_]\w*)/);
      if (m) add(m[1], CompletionItemKind.Class, trimmed.replace(/\{.*$/, '').trim(), i, line.indexOf(m[1]));
      m = trimmed.match(/^(\$[a-zA-Z_]\w*)\s*=/);
      if (m) add(m[1], CompletionItemKind.Variable, trimmed, i, line.indexOf(m[1]));
    } else if (lang === 'lua') {
      let m = trimmed.match(/^(?:local\s+)?function\s+([a-zA-Z_][\w.:]*)\s*\(/);
      if (m) add(m[1], CompletionItemKind.Function, trimmed, i, line.indexOf(m[1]));
      m = trimmed.match(/^local\s+([a-zA-Z_]\w*)\s*=/);
      if (m) add(m[1], CompletionItemKind.Variable, trimmed, i, line.indexOf(m[1]));
    }
  }

  return symbols;
}

export function getMultiLangCompletions(
  _doc: MultiLangDoc,
  allDocs: MultiLangDoc[],
  lang: ExtendedLspLanguage,
  _position: Position
): CompletionItem[] {
  const seen = new Set<string>();
  const items: CompletionItem[] = [];

  for (const d of allDocs) {
    if (resolveExtendedLanguage(d.relPath, d.languageId) !== lang) continue;
    for (const sym of indexSymbolsForDoc(d, lang)) {
      if (seen.has(sym.name)) continue;
      seen.add(sym.name);
      items.push({
        label: sym.name,
        kind: sym.kind,
        detail: sym.detail,
      });
    }
  }

  for (const builtin of BUILTINS[lang]) {
    if (seen.has(builtin.label)) continue;
    seen.add(builtin.label);
    items.push({
      label: builtin.label,
      kind: builtin.kind,
      detail: builtin.detail,
      documentation: builtin.doc,
      insertText: builtin.insertText,
    });
  }

  return items.slice(0, 80);
}

export function getMultiLangHover(
  doc: MultiLangDoc,
  allDocs: MultiLangDoc[],
  lang: ExtendedLspLanguage,
  position: Position
): Hover | null {
  const wordHit = extractWordAtPosition(doc.text, position, lang === 'php');
  if (!wordHit) return null;

  for (const d of allDocs) {
    if (resolveExtendedLanguage(d.relPath, d.languageId) !== lang) continue;
    const match = indexSymbolsForDoc(d, lang).find((s) => s.name === wordHit.word);
    if (match) {
      return {
        contents: {
          kind: MarkupKind.Markdown,
          value: `\`\`\`${lang}\n${match.detail}\n\`\`\`\n\nDefined in \`${d.relPath}\``,
        },
        range: wordHit.range,
      };
    }
  }

  const builtin = BUILTINS[lang].find(
    (b) => b.label === wordHit.word || b.label === wordHit.word.replace(/!$/, '')
  );
  if (builtin) {
    return {
      contents: {
        kind: MarkupKind.Markdown,
        value: `\`\`\`${lang}\n${builtin.detail}\n\`\`\`\n\n${builtin.doc}`,
      },
      range: wordHit.range,
    };
  }

  return null;
}

export function getMultiLangDefinitions(
  doc: MultiLangDoc,
  allDocs: MultiLangDoc[],
  lang: ExtendedLspLanguage,
  position: Position
): Location[] {
  const wordHit = extractWordAtPosition(doc.text, position, lang === 'php');
  if (!wordHit) return [];

  const locations: Location[] = [];
  for (const d of allDocs) {
    if (resolveExtendedLanguage(d.relPath, d.languageId) !== lang) continue;
    for (const sym of indexSymbolsForDoc(d, lang)) {
      if (sym.name === wordHit.word) {
        locations.push({ uri: sym.uri, range: sym.range });
      }
    }
  }
  return locations;
}

export function formatMultiLangDocument(
  doc: MultiLangDoc,
  lang: ExtendedLspLanguage,
  tabSize = 2
): TextEdit[] {
  const lines = doc.text.replace(/\r\n/g, '\n').split('\n');
  let formatted = '';

  if (lang === 'python') {
    const unit = ' '.repeat(tabSize === 2 ? 4 : tabSize);
    formatted = lines
      .map((raw) => {
        const leading = raw.match(/^[ \t]*/)?.[0] || '';
        const body = raw.slice(leading.length).trimEnd();
        if (!body) return '';
        return leading.replace(/\t/g, unit) + body;
      })
      .join('\n');
  } else if (lang === 'lua') {
    const unit = ' '.repeat(tabSize);
    let indent = 0;
    const out: string[] = [];
    for (const raw of lines) {
      const trimmed = raw.trim();
      if (!trimmed) {
        out.push('');
        continue;
      }
      if (/^(end|until|elseif\b|else\b|\})/.test(trimmed)) {
        indent = Math.max(0, indent - 1);
      }
      out.push(unit.repeat(indent) + trimmed);
      const isSingleLineClose = /\bend\b\s*$/.test(trimmed) && /\b(function|then|do)\b/.test(trimmed);
      if (
        !isSingleLineClose &&
        (/^(elseif\b|else\b)/.test(trimmed) ||
          /\b(then|do)\s*(?:--.*)?$/.test(trimmed) ||
          /\bfunction\b[^()]*\([^)]*\)\s*(?:--.*)?$/.test(trimmed) ||
          /^repeat\b/.test(trimmed) ||
          /\{\s*(?:--.*)?$/.test(trimmed))
      ) {
        indent += 1;
      }
    }
    formatted = out.join('\n');
  } else {
    const unit = ' '.repeat(lang === 'rust' || lang === 'php' ? 4 : tabSize);
    let indent = 0;
    const out: string[] = [];
    for (const raw of lines) {
      const trimmed = raw.trim();
      if (!trimmed) {
        out.push('');
        continue;
      }
      if (/^[}\])]/.test(trimmed)) {
        indent = Math.max(0, indent - 1);
      }
      out.push(unit.repeat(indent) + trimmed);
      if (/[{[(]\s*(?:\/\/.*)?$/.test(trimmed)) {
        indent += 1;
      }
    }
    formatted = out.join('\n');
  }

  return [{ range: fullRange(doc.text), newText: formatted }];
}
