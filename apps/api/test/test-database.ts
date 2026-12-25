import pg from "pg";

export function templateFor(url: URL): string {
  const database = url.pathname.slice(1);
  if (!database.endsWith("_test")) throw new Error(`Refusing to reset non-test database "${database}"`);
  return database.replace(/_test$/, "_template_test");
}

export async function adminQuery(url: URL, ...statements: string[]) {
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    for (const sql of statements) await client.query(sql);
  } finally {
    await client.end();
  }
}
