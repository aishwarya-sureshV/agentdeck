import { describe, expect, it } from "vitest";
import { reflowBreaks } from "./editorReflow";

/** Draws the breaks the way the editor shows them. */
function show(text: string, width: number): string {
  let out = "";
  let at = 0;
  for (const b of reflowBreaks(text, width, 2)) {
    out += text.slice(at, b.from) + "\n" + " ".repeat(b.depth * 2);
    at = b.to;
  }
  return out + text.slice(at);
}

describe("reflowBreaks", () => {
  it("leaves lines that fit alone", () => {
    expect(reflowBreaks("const a = f(1, 2);", 40, 2)).toEqual([]);
  });

  it("opens the call one argument per row and hugs a trailing object", () => {
    expect(show("const { code } = await post('/auth/login', { username, password: PASSWORD, captchaId, portal });", 50)).toBe(
      [
        "const { code } = await post('/auth/login', {",
        "  username,",
        "  password: PASSWORD,",
        "  captchaId,",
        "  portal",
        "});",
      ].join("\n"),
    );
  });

  it("splits ternaries and arrow bodies, and ignores brackets in strings", () => {
    expect(show("const r = method === 'GET' ? await get('(a, b)') : await send(path, body);", 40)).toBe(
      ["const r = method === 'GET'", "  ? await get('(a, b)')", "  : await send(path, body);"].join("\n"),
    );
    expect(show("const post = (path, body) => fetch(API + path, { method: 'POST', body });", 50)).toBe(
      ["const post = (path, body) =>", "  fetch(API + path, { method: 'POST', body });"].join("\n"),
    );
  });
});
