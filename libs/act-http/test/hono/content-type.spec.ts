/**
 * The generated Hono action route runs the body Hono's JSON validator read:
 * for every Content-Type, the two must agree on whether the request is JSON,
 * or a body the validator checked reaches `app.do` as `{}`.
 */
import { act, state } from "@rotorsoft/act";
import { fixture } from "@rotorsoft/act/test";
import { z } from "zod";
import { type HonoOptions, hono } from "../../src/hono/index.js";

const Note = state({ Note: z.object({ note: z.string() }) })
  .init(() => ({ note: "none" }))
  .emits({ Noted: z.object({ note: z.string().optional() }) })
  .patch({ Noted: ({ data }) => ({ note: data.note ?? "none" }) })
  .on({ jot: z.object({ note: z.string().optional() }) })
  .emit((a) => ["Noted", a])
  .build();
const test = fixture(act().withState(Note));

const types = [
  "application/json",
  "APPLICATION/JSON",
  "application/vnd.acme+json",
  "application/vnd.acme.v2+json",
  "application/vnd.a_b+json",
  "application/ld+json",
  "application/problem+json",
  "application/vnd.acme+JSON",
  "application/x-json",
  "text/json",
  "application/jsonp",
  "application/json5",
  "application/+json",
  "application/vnd.acme+jsonx",
  "application/vnd acme+json",
  "text/plain",
  "json",
  "",
];
const params = [
  "",
  ";",
  "; ",
  " ;",
  " ; charset=utf-8",
  ";charset=utf-8",
  '; charset="utf-8"',
  ";;",
  "; a=b; c=d",
  "\t",
  " ",
  ";x",
  "; =",
  ";\tq=1",
];
const leads = ["", " ", "\t"];
const headers = [
  ...new Set(
    types.flatMap((type) =>
      params.flatMap((param) => leads.map((lead) => lead + type + param))
    )
  ),
];

test("the route and Hono's validator agree on every Content-Type", async ({
  app,
}) => {
  let validated: unknown;
  const options: HonoOptions = {
    actor: () => ({ id: "u", name: "u" }),
    stream: (_action, input) => {
      validated = input;
      return "note-1";
    },
  };
  const api = hono(app, options);
  const disagree: string[] = [];
  for (const type of headers) {
    validated = undefined;
    const res = await api.request("/api/actions/jot", {
      method: "POST",
      headers: { "content-type": type },
      body: JSON.stringify({ note: "x" }),
    });
    const by_validator = (validated as { note?: string }).note === "x";
    const [snap] = (await res.json()) as Array<{ state: { note: string } }>;
    const by_route = snap.state.note === "x";
    if (by_validator !== by_route) disagree.push(JSON.stringify(type));
  }
  expect(headers.length).toBeGreaterThan(700);
  expect(disagree).toEqual([]);
});
