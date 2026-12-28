// A long answer with everything an answer can hold, for the samples and for judging how one is drawn while it comes.
const part = (n: number, name: string) => `## ${n}. ${name}

The ship is steered in one place, \`input.ts\`, so touch can feed **the same two numbers** the keyboard does. A stick that *appears where the thumb lands* suits a small hand and a large one, and the fire button keeps to the right.
Two lines of one paragraph stay two lines, as they do on the computer.

### What changed

| File | What it does now | Lines | Checked on |
| --- | --- | ---: | --- |
| \`src/input/stick.ts\` | Reads a drag as a direction and a strength | +148 | Pixel 9, iPhone 17 |
| \`src/input/keys.ts\` | Hands its numbers to the same place | +12 −40 | Desktop |
| \`src/camera.ts\` | Pulls back until the belt fits an upright screen | +31 −6 | Both, turned twice |

1. Put a finger down on the left half. The stick is drawn there, not in a corner.
2. Drag it. Past 48 points it gives full speed, and it does not jump:
   - the strength grows with the square of the distance,
   - a drag that leaves the screen still counts until the finger is up.
3. Tap the right half while you drag. Both are read at once.

\`\`\`ts
/** A drag as the ship reads it: where to, and how hard. */
export function steer(from: Point, to: Point, reach = 48): Steer {
  const [x, y] = [to.x - from.x, to.y - from.y];
  const far = Math.hypot(x, y);
  if (far < 3) return { angle: 0, power: 0 }; // a finger at rest is never still
  return { angle: Math.atan2(y, x), power: Math.min(1, (far / reach) ** 2) };
}
\`\`\`

> The pause button sat under the right thumb, so it is at the top now. If you would rather have it back, say so: it is one line.

Run it on a phone with \`npm run dev -- --host\`, or check the numbers alone:

\`\`\`bash
npm test -- input/stick   # 14 tests, a second finger that comes and goes among them
git diff --stat main || echo "nothing to compare with"
\`\`\`

- [x] A drag, and a tap while dragging
- [x] A second finger that comes and goes
- [ ] The boss on a 5.4 inch screen — [Asteroid belt \\[touch\\]](chat:belt-touch) has the pictures

The browser's side of it is in [Pointer events](https://developer.mozilla.org/docs/Web/API/Pointer_events), and https://web.dev/articles/mobile-touch shows why \`touch-action: none\` matters. Names in other scripts hold too: مرحبا بالعالم, こんにちは, 👩🏽‍🚀🚀 — and a price of $5 or $10 is no formula.

![The stick under a thumb](https://example.com/stick-${n}.png)

---`;

export const LONG_ANSWER = ["The stick", "The fire button", "The camera", "The belt upright", "The boss", "What is left", "How it was checked"]
  .map((name, i) => part(i + 1, name)).join("\n\n");
