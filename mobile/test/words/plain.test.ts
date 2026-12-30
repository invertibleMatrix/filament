import { plain } from "../../src/words/plain";

it.each([
  ["Touch **works** now. See [the test](test/a.js), and `npm test`.", "Touch works now. See the test, and npm test."],
  ["## Done\n\n- **Left:** a stick\n- Right: hold\n\n> Try it", "Done • Left: a stick • Right: hold Try it"],
  ["```js\nconst a = 1;\n```\nThat is all.", "const a = 1; That is all."],
  ["| a | b |\n| --- | --- |\n| 1 | 2 |", "| a | b | | 1 | 2 |"],
  ["Run_this_file and 2 * 3 * 4, _really_, *yes*, __init__.py", "Run_this_file and 2 * 3 * 4, really, yes, __init__.py"],
])("says %j plainly", (markdown, words) => expect(plain(markdown)).toBe(words));
