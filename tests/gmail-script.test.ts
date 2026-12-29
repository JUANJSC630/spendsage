import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { gmailScript, ingestQuery } from "@/lib/gmail-script";

/** Corre el script con los servicios de Google simulados. */
function run(count: number, memory: Record<string, string> = {}) {
  const posts: { messages: { id: string }[]; last: boolean }[] = [];
  const mails: string[] = [];
  let search = "";
  const messages = Array.from({ length: count }, (_, i) => ({
    getId: () => String(i),
    getFrom: () => "a@b.co",
    getSubject: () => "s",
    getDate: () => new Date(),
    getPlainBody: () => "x",
  }));
  const context = {
    console: { log: () => {} },
    LockService: {
      getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => memory[k] ?? null,
        setProperty: (k: string, v: string) => (memory[k] = v),
      }),
    },
    GmailApp: {
      search: (query: string, start: number, size: number) => {
        search = query;
        return messages.slice(start, start + size);
      },
      getMessagesForThreads: (threads: unknown[]) => threads.map((t) => [t]),
    },
    UrlFetchApp: {
      fetch: (_url: string, o: { method: string; payload?: string }) => {
        if (o.method === "post") posts.push(JSON.parse(o.payload ?? "{}"));
        const last = posts[posts.length - 1]?.last;
        return {
          getResponseCode: () => 200,
          getContentText: () =>
            JSON.stringify(
              o.method === "get"
                ? { query: ingestQuery() }
                : { report: last ? { subject: "Informe", body: "b" } : null },
            ),
        };
      },
    },
    MailApp: { sendEmail: (...a: string[]) => mails.push(a.join("|")) },
    Session: { getEffectiveUser: () => ({ getEmail: () => "yo@x.co" }) },
  };
  runInNewContext(
    `${gmailScript("https://x.test", "t")};sincronizar()`,
    context,
  );
  return { posts, mails, search, memory };
}

it("envía todos los correos por partes y el informe una vez", () => {
  const { posts, mails, search, memory } = run(130);
  expect(posts).toHaveLength(6);
  expect(new Set(posts.flatMap((p) => p.messages.map((m) => m.id))).size).toBe(
    130,
  );
  expect(posts.map((p) => p.last)).toEqual([
    false,
    false,
    false,
    false,
    false,
    true,
  ]);
  expect(mails).toEqual(["yo@x.co|Informe|b"]);
  expect(search).toMatch(/^\{from:.+\} after:\d+$/);
  expect(Number(memory.ultima)).toBeGreaterThan(0);
});

it("sin correos nuevos también avisa que sigue vivo", () => {
  const { posts } = run(0);
  expect(posts).toEqual([{ messages: [], last: true, account: "yo@x.co" }]);
});
