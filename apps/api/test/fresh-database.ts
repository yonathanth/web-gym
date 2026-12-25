import { adminQuery, templateFor } from "./test-database.js";

// Each test file starts from an empty copy, so closing a day or leaving a drawer open can't affect another file.
const url = new URL(process.env.DATABASE_URL!);
const template = templateFor(url);
const database = url.pathname.slice(1);
await adminQuery(url, `DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`, `CREATE DATABASE "${database}" TEMPLATE "${template}"`);
